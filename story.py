"""Private Story Studio. Snapshots are immutable and never enter the posting queue."""
import base64
import hashlib
import io
import json
import logging
from pathlib import Path
import re
import tempfile
import threading
import project_trash
import time
from typing import Literal
from zipfile import ZipFile, ZIP_STORED
from fastapi import HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, ValidationError
from PIL import Image
from tools.explainer_setup import PIN, runtime, run_engine, setup
from deployment_gate import work_slot

STYLES = json.loads((Path(__file__).parent / 'dist/story/styles.json').read_text())
KEYS = {s['id'] for s in STYLES}
MAX = 10*1024*1024
# Ignore stale cached images after typography changes. Draft IDs stay stable.
PRINT_DIR = 'print-v2'
lock = threading.RLock()
install_lock = threading.Lock()
status = {'installing':False, 'detail':''}
log = logging.getLogger(__name__)


class Model(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, strict=True)


class Plate(Model):
    heading: str = Field(min_length=1,max_length=95)
    text: str = Field(default='',max_length=210)
    label: str = Field(default='',max_length=48)
    note: str = Field(default='',max_length=90)
    alt: str = Field(default='',max_length=400)
    art: Literal['stars','dawn','mirror'] = 'stars'
    image: str = Field(default='',max_length=1700000,description='Ảnh JPEG data URL từ Studio, bỏ trống để dùng đồ họa.')

    @field_validator('image')
    @classmethod
    def jpeg(cls,value):
        if not value:
            return ''
        try:
            if not value.startswith('data:image/jpeg;base64,'):
                raise ValueError()
            b = base64.b64decode(value.split(',',1)[1],validate=True)
            with Image.open(io.BytesIO(b),formats=['JPEG']) as im:
                if im.width*im.height>5400000:
                    raise ValueError()
                im.load()
        except Exception:
            raise ValueError('Ảnh JPEG không hợp lệ hoặc quá lớn.') from None
        return value


class Draft(Model):
    title: str = Field(min_length=1,max_length=86)
    brand: str = Field(default='Dấu vết văn minh', min_length=1,max_length=48)
    style: str = 'illustrated-civilization-story'
    ratio: Literal['4:5','9:16'] = '4:5'
    cards: list[Plate] = Field(min_length=1,max_length=10)
    notes: str = Field(default='',max_length=18000)

    @field_validator('style')
    @classmethod
    def known(cls,value):
        if value not in KEYS:
            raise ValueError('Mẫu chưa được hỗ trợ')
        return value


class Query(Model):
    query: str = Field(default='',max_length=64)


class Item(Model):
    id: str = Field(pattern=r'^[0-9a-f]{32}$')


def styles(q):
    return [s for s in STYLES if q.query.lower() in (s['id']+' '+s['name']+' '+s['category']).lower()]


def setup_worker(data):
    try:
        with work_slot() as available:
            if not available:
                raise ValueError('Studio đang cập nhật')
            setup(data,lambda msg:status.update(detail=msg))
            status.update(detail='Đã kiểm tra xuất ảnh trên VPS')
    except Exception as exc:
        log.exception('Story setup failed')
        status.update(detail='Cài đặt chưa xong. '+status['detail']+' · '+type(exc).__name__+' '+str(exc)[:150])
    finally:
        status['installing']=False
        install_lock.release()


def install(server):
    app=server.app
    root=server.DATA/'stories'
    engine=runtime(server.DATA)
    def engine_info():
        return {**status,'ready':(engine/'ready.json').is_file(),'version':PIN[:12],'count':len(STYLES)}

    @app.get('/api/story/engine')
    def engine_status():
        return engine_info()

    @app.post('/api/story/engine/install')
    def installer(request: Request):
        if (request.headers.get('x-craftbyte-admin')!='story' or
            request.headers.get('origin')!=str(request.base_url).rstrip('/') or
            request.headers.get('content-type','').split(';')[0]!='application/json'):
            raise HTTPException(403,'Cần mở Story Studio trên máy chủ.')
        if not engine_info()['ready'] and install_lock.acquire(False):
            status.update(installing=True,detail='Đang chuẩn bị')
            threading.Thread(target=setup_worker,args=(server.DATA,),daemon=True).start()
        return engine_info()

    def folder(key):
        if not re.fullmatch('[0-9a-f]{32}',key) or not (root/key/'draft.json').is_file():
            raise HTTPException(404,'Không tìm thấy bản nháp')
        with server.connection() as db:
            if project_trash.hidden(db,key):
                raise HTTPException(404,'Không tìm thấy bản nháp')
        return root/key

    def summary(key):
        info=json.loads((folder(key)/'info.json').read_text())
        return {**info,'rendered':(root/key/PRINT_DIR/'photos.zip').is_file(),
                'url':'https://studio.craftbyte.asia/#story/'+key}

    def save(draft):
        with lock:
            return save_draft(draft)

    def save_draft(draft):
        raw=draft.model_dump_json().encode()
        if len(raw)>MAX:
            raise HTTPException(413,'Tổng dung lượng tối đa 10 MB')
        key=hashlib.sha256(raw).hexdigest()[:32]
        with server.connection() as db:
            project_trash.require_active(db,key)
        root.mkdir(exist_ok=True)
        if not (root/key).is_dir():
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                stage=Path(tmp)/'v'
                stage.mkdir()
                (stage/'draft.json').write_bytes(raw)
                (stage/'info.json').write_text(json.dumps(dict(id=key,title=draft.title,ratio=draft.ratio,
                        count=len(draft.cards),created=server.now())))
                try:
                    stage.rename(root/key)
                except OSError:
                    if not (root/key/'draft.json').is_file():
                        raise
        return summary(key)

    def load(key):
        return json.loads((folder(key)/'draft.json').read_bytes())

    def exported(key):
        result=summary(key)
        if result['rendered']:
            result['archive']='/api/story/drafts/'+key+'/photos.zip'
            result['images']=['/api/story/drafts/'+key+('/%02d.jpg'%i) for i in range(1,result['count']+1)]
        return result

    def render(item):
        key=item.id
        dest=folder(key)
        if (dest/PRINT_DIR).is_dir():
            return exported(key)
        if not engine_info()['ready']:
            raise HTTPException(409,'Mở Story Studio để cài bộ xuất ảnh trên VPS.')
        if not lock.acquire(False):
            raise HTTPException(429,'Đang xuất một bộ ảnh. Hãy thử lại sau.')
        try:
            if (dest/PRINT_DIR).is_dir():
                return exported(key)
            project=load(key)
            with tempfile.TemporaryDirectory(dir=dest) as tmp:
                stage=Path(tmp)/'pics'
                stage.mkdir()
                try:
                    run_engine(engine,stage,project)
                except Exception:
                    log.exception('Could not render Story')
                    raise HTTPException(422,'Kiểm tra độ dài chữ và ảnh. Chưa xuất được bộ này.') from None
                with ZipFile(stage/'photos.zip','w',ZIP_STORED) as z:
                    for i in range(1,len(project['cards'])+1):
                        p=stage/('%02d.jpg'%i)
                        with Image.open(p) as im:
                            if im.size!=(1080,1350 if project['ratio']=='4:5' else 1920):
                                raise HTTPException(422,'Sai kích thước ảnh')
                            im.verify()
                        z.write(p,p.name)
                    z.writestr('noi-dung.txt',project['notes'])
                    z.writestr('mo-ta-anh.txt','\n'.join(f"{i}. {c['alt'] or c['heading']}" for i,c in enumerate(project['cards'],1)))
                stage.rename(dest/PRINT_DIR)
            return exported(key)
        finally:
            lock.release()

    @app.get('/api/story/styles')
    def library():
        return STYLES

    @app.get('/api/story/drafts')
    def drafts():
        with lock, server.connection() as db:
            hidden = {r[0] for r in db.execute("SELECT id FROM project_trash WHERE kind='story'")}
            items = sorted(root.glob('*/info.json'),key=lambda p:p.stat().st_mtime,reverse=True)
            return [summary(p.parent.name) for p in items if p.parent.name not in hidden]

    @app.post('/api/story/drafts')
    async def save_http(request: Request):
        if request.headers.get('content-type','').split(';')[0]!='application/json':
            raise HTTPException(415,'Cần JSON.')
        raw=bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw)>MAX:
                raise HTTPException(413,'Tổng dung lượng tối đa 10 MB')
        from starlette.concurrency import run_in_threadpool
        try:
            draft=await run_in_threadpool(Draft.model_validate_json,bytes(raw))
        except ValidationError:
            raise HTTPException(422,'Kiểm tra nội dung, hình ảnh và độ dài của từng thẻ.') from None
        return await run_in_threadpool(save,draft)

    @app.get('/api/story/drafts/{key}')
    def one(key:str):
        return {**exported(key),'draft':load(key)}

    @app.post('/api/story/render')
    def submit(item:Item):
        return render(item)

    @app.get('/api/story/drafts/{key}/{filename}')
    def result(key:str,filename:str):
        if not re.fullmatch(r'(?:photos\.zip|(?:0[1-9]|10)\.jpg)',filename):
            raise HTTPException(404)
        path=folder(key)/PRINT_DIR/filename
        if not path.is_file():
            raise HTTPException(404)
        return FileResponse(path,headers={'Cache-Control':'private, no-store'},filename=filename if filename.endswith('.zip') else None)

    def read_draft(item):
        obj=load(item.id)
        for c in obj['cards']:
            c['has_image']=bool(c.pop('image'))
        return {**exported(item.id),'draft':obj}

    return ({
        'list_story_styles':('Tra cứu 132 bảng màu Explainer. Tìm theo tên, mã hoặc nhóm.',Query,styles),
        'get_story':('Đọc nội dung, ảnh đã xuất và đường dẫn bản nháp riêng.',Item,read_draft),
    },{
        'create_story_draft':('Tạo bản nháp ảnh tĩnh. Không đăng bài. Dùng lại cùng nội dung khi thử lại.',Draft,save),
        'render_story':('Xuất một bộ JPEG và ZIP từ bản nháp Story Studio đã lưu. Không đăng bài.',Item,render),
    })
