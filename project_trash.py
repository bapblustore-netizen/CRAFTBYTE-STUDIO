"""Reversible deletion for the single-owner Studio. No caller supplies a file path."""
import json
import logging
import re
import shutil
import threading
import time

from fastapi import HTTPException, Request
from pydantic import BaseModel, ConfigDict
from deployment_gate import work_slot

RETENTION = 15 * 86400
INTERVAL = 60
UUID = re.compile(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}')
STORY = re.compile(r'[0-9a-f]{32}')
log = logging.getLogger(__name__)


def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS project_trash (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
        payload TEXT NOT NULL, deleted_at REAL NOT NULL, purge_at REAL NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS project_trash_expiry ON project_trash(purge_at)")


def hidden(db, key):
    return bool(db.execute("SELECT 1 FROM project_trash WHERE id=?", (key,)).fetchone())


def require_active(db, key):
    if hidden(db, key):
        raise HTTPException(409, 'Dự án nằm trong Thùng rác. Hãy khôi phục trước khi tiếp tục.')


def related(db, key):
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}

    def records(table):
        if table in tables:
            for ident, raw in db.execute(f'SELECT id,payload FROM {table}'):
                yield ident, json.loads(raw)

    groups = {t: {k:v for k,v in records(t) if v.get('project_id') == key}
              for t in ('jobs','muse_jobs','schedules','imports','campaigns')}
    jobs = {**groups['jobs'], **groups['muse_jobs']}
    if any(j.get('status') not in ('failed','done','cancelled','interrupted','needs_review')
           for j in jobs.values()):
        raise HTTPException(409,'Dự án còn tác vụ đang chạy hoặc chờ xử lý.')
    if any(c.get('status') not in ('failed','finished','partial','cancelled')
           for c in groups['campaigns'].values()):
        raise HTTPException(409,'Dự án đang chạy quy trình đăng bài.')
    if any(p.get('source') != 'asset' and p.get('job_id') in jobs and
           p.get('status') not in ('published','cancelled','failed','needs_review')
           for _,p in records('publish_jobs')):
        raise HTTPException(409,'Dự án còn bài đăng chờ duyệt hoặc chờ đăng. Hãy xử lý bài đăng trước.')
    # Library assets live independently. Their files may point directly into outputs.
    keep = {a.get('output_job') for _,a in records('assets')}
    keep.update(c.get('job_id') for _,c in records('campaigns') if c.get('project_id') != key)
    for table in ('jobs','muse_jobs'):
        keep.update(k for k,j in records(table) if j.get('project_id') != key)
    return groups, set(jobs) - keep


def remove_child(data, container, key, pattern):
    parent = data / container
    path = parent / key
    if not pattern.fullmatch(key) or parent.is_symlink() or path.is_symlink():
        raise ValueError('Unsafe project directory')
    if path.exists():
        shutil.rmtree(path)


def sweep(server, now=None):
    # The same write lock serializes restore, purge and project saves. If a file
    # cannot be removed, the tombstone stays in SQLite for the next pass.
    from story import lock
    now = time.time() if now is None else now
    with server.connection() as db:
        due = db.execute('SELECT id FROM project_trash WHERE purge_at<=?', (now,)).fetchall()
    for (key,) in due:
        try:
            with lock, server.connection() as db:
                db.execute('BEGIN IMMEDIATE')
                row = db.execute('SELECT kind FROM project_trash WHERE id=? AND purge_at<=?',
                                 (key,now)).fetchone()
                if not row:
                    continue
                if row[0] == 'story':
                    remove_child(server.DATA, 'stories', key, STORY)
                elif row[0] == 'project' and UUID.fullmatch(key):
                    groups, owned = related(db, key)
                    for job in owned:
                        remove_child(server.DATA, 'outputs', job, UUID)
                    for table, items in groups.items():
                        if table == 'campaigns':
                            # Preserve independent delivery history, discard the draft snapshot.
                            for ident, item in items.items():
                                if item.pop('input_project', None) is not None:
                                    db.execute('UPDATE campaigns SET payload=? WHERE id=?',
                                               (json.dumps(item,ensure_ascii=False),ident))
                        elif items:
                            db.executemany(f'DELETE FROM {table} WHERE id=?', [(k,) for k in items])
                else:
                    raise ValueError('Unknown trash item')
                db.execute('DELETE FROM project_trash WHERE id=?', (key,))
        except HTTPException:
            log.warning('Deferring project cleanup while a task is active')
        except Exception:
            log.exception('Project cleanup will retry')


def start(server):
    stopped = threading.Event()

    def worker():
        while not stopped.is_set():
            try:
                with work_slot() as available:
                    if available:
                        sweep(server)
            except Exception:
                log.exception('Project trash sweep failed')
            stopped.wait(INTERVAL)

    thread = threading.Thread(target=worker, daemon=True, name='project-trash')
    thread.start()
    return stopped, thread


class Change(BaseModel):
    model_config = ConfigDict(extra='forbid')
    revision: str | None = None


def authorize(request, key):
    if (request.headers.get('origin') != str(request.base_url).rstrip('/') or
            request.headers.get('content-type','').split(';')[0] != 'application/json'):
        raise HTTPException(403,'Mở Thùng rác trong Studio để thực hiện thao tác.')
    if not (UUID.fullmatch(key) or STORY.fullmatch(key)):
        raise HTTPException(404,'Không tìm thấy dự án.')


def install(server):
    from story import lock

    @server.app.get('/api/project-trash')
    def listing():
        with server.connection() as db:
            rows = db.execute('SELECT id,kind,title,deleted_at,purge_at FROM project_trash ORDER BY deleted_at DESC')
            now = time.time()
            return [dict(id=k, kind=t, title=n, deleted_at=d, purge_at=p, expired=now>=p)
                    for k,t,n,d,p in rows]

    @server.app.post('/api/projects/{key}/trash')
    def trash(key: str, body: Change, request: Request):
        authorize(request,key)
        if not lock.acquire(False):
            raise HTTPException(409,'Studio đang xuất ảnh. Thử lại sau ít giây.')
        try:
            with server.connection() as db:
                db.execute('BEGIN IMMEDIATE')
                prior = db.execute('SELECT purge_at FROM project_trash WHERE id=?',(key,)).fetchone()
                if prior:
                    return dict(id=key,purge_at=prior[0])
                if STORY.fullmatch(key):
                    kind = 'story'
                    info = server.DATA / 'stories' / key / 'info.json'
                    if not info.is_file() or info.parent.is_symlink():
                        raise HTTPException(404,'Không tìm thấy bộ ảnh.')
                    title = json.loads(info.read_text())['title']
                    raw = '{}'
                else:
                    kind = 'project'
                    row = db.execute('SELECT payload FROM projects WHERE id=?',(key,)).fetchone()
                    if not row:
                        raise HTTPException(404,'Không tìm thấy dự án.')
                    raw = row[0]
                    item = json.loads(raw)
                    title = item['title']
                    server.check_project_revision(item,body.revision)
                    related(db,key)
                    db.execute('DELETE FROM projects WHERE id=?',(key,))
                now = time.time()
                db.execute('INSERT INTO project_trash VALUES(?,?,?,?,?,?)',
                           (key,kind,title,raw,now,now+RETENTION))
                return dict(id=key,purge_at=now+RETENTION)
        finally:
            lock.release()

    @server.app.post('/api/projects/{key}/restore')
    def restore(key: str, body: Change, request: Request):
        authorize(request,key)
        with lock, server.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT kind,payload,purge_at FROM project_trash WHERE id=?',(key,)).fetchone()
            if not row:
                raise HTTPException(404,'Dự án không còn trong Thùng rác.')
            if time.time() >= row[2]:
                raise HTTPException(410,'Dự án đã hết hạn khôi phục.')
            if row[0] == 'project':
                if db.execute('SELECT 1 FROM projects WHERE id=?',(key,)).fetchone():
                    raise HTTPException(409,'Đã có dự án trùng mã.')
                db.execute('INSERT INTO projects VALUES (?,?,?)',
                           (key,row[1],json.loads(row[1]).get('updated') or server.now()))
            elif not (server.DATA / 'stories' / key / 'draft.json').is_file():
                raise HTTPException(409,'Bộ ảnh không còn trên máy chủ.')
            db.execute('DELETE FROM project_trash WHERE id=?',(key,))
            return dict(id=key)
