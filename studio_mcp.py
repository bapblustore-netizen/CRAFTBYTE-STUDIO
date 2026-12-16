"""Direct stateless MCP transport for Craftbyte's single-owner VPS.

Only /mcp is exposed by the reverse proxy. Nothing in a public request may
access project data. Provider tokens, billing and publishing stay out of MCP.
"""
import hashlib
import json
from pathlib import Path
import re
import secrets
import time
from typing import Literal
import uuid

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, create_model
from starlette.concurrency import run_in_threadpool

VERSIONS = ('2026-07-28','2025-11-25','2025-06-18','2025-03-26','2024-11-05')
ORIGINS = {'https://chatgpt.com','https://muse.ai','https://www.muse.ai','https://studio.craftbyte.asia'}
MAX_BODY = 65536
HEADERS = {'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
DATA = json.loads(Path(__file__).with_name('sales_data.json').read_text(encoding='utf8'))
ANGLES = {a[0]: a[1:] for a in DATA['angles']}
MUSIC = DATA['musicStyles']


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, allow_inf_nan=False)


class Music(Input):
    style: Literal[tuple(MUSIC)] = 'acoustic'
    lyrics: str = Field(default='',max_length=5500,description='Lời tiếng Việt, mỗi câu một dòng. Bỏ trống cho bản không lời.')
    bpm: int | None = Field(default=None,ge=65,le=150,strict=True)
    ratio: Literal['9:16','16:9','1:1'] = '16:9'
    sample: bool = Field(default=False,strict=True,description='Dùng bài mẫu Đèn bên sông 90 giây.')
    seconds: int = Field(default=30, ge=30, le=180, strict=True)


class Sales(Input):
    angle: Literal[tuple(ANGLES)]
    name: str = Field(min_length=1, max_length=150)
    price: str = Field(default='', max_length=70)
    feature: str = Field(default='', max_length=150)
    seconds: Literal[15,30,60] = 30


class Page(Input):
    cursor: int = Field(default=0, ge=0, le=1000000, strict=True)
    limit: int = Field(default=20, ge=1, le=50, strict=True)


class Projects(Page):
    studio: str = Field(default='', max_length=50)


class Item(Input):
    id: uuid.UUID


class NewMusic(Music):
    title: str = Field(min_length=1, max_length=150)
    request_id: uuid.UUID


class Grant(Input):
    scope: Literal['read','edit']


def music(a):
    from song import DEMO
    from music_video import TEMPOS
    lyrics = DEMO if a.sample else a.lyrics
    style = 'pop' if a.sample else a.style
    bpm = 96 if a.sample else a.bpm or TEMPOS[style]
    seconds = 90 if a.sample else a.seconds
    tags = MUSIC[style].rsplit(', ',1)[0]+f', {bpm} BPM'
    tags += ', Vietnamese synth vocal' if lyrics else ', instrumental advertising bed, clean ending, no vocals, space for voiceover'
    sections = [s.strip() for s in lyrics.splitlines() if s.strip().startswith('[')][:12]
    return {'fields':{'Phong cách':tags,'Lời bài hát':lyrics,'Ngôn ngữ':'Tiếng Việt' if lyrics else 'Không lời',
                      'Thời lượng (giây)':str(seconds),'bpm':str(bpm),'arrangement':style,'music_mode':'local'},
            'ratio':a.ratio,'scenes':[f'{s[:60]} · {a.ratio} · {tags.split(",")[0]} · {view}, ánh trăng trên sông, cùng tông xanh tím, không chữ'
                        for s,view in zip(sections or ['Intro','Hook','Outro'],
                                          ['toàn cảnh phố đêm','đèn cầu phản chiếu','cận cảnh gợn sóng','trăng lên sau núi']*3)],
            'studio':'https://studio.craftbyte.asia/#music','rendered':False}


def sales(a):
    label, _, hook, shot, demo, decision, cta = ANGLES[a.angle]
    name = ' '.join(a.name.split())
    fact = a.feature or 'Cùng xem kỹ phần này trên sản phẩm nhé.'
    if a.price:
        cta = 'Giá tham khảo '+a.price+'. '+cta
    scenes = [(shot,hook),('Toàn cảnh',name+'. '+demo),('Đặc điểm chính',fact),
              ('Góc nhìn thực tế',decision),('Khung kết',cta)]
    if a.seconds == 15:
        scenes[1:4] = [('Cận sản phẩm',name+'. '+fact)]
    elif a.seconds == 60:
        scenes.insert(2, ('Góc bên','Mình đổi góc máy để bạn thấy phần thường bị khuất trong ảnh.'))
        scenes[-1:-1] = [('Cân nhắc','Bạn muốn hỏi thêm điều gì về '+name+'?'),
                         ('Trước khi đặt','Đối chiếu mô tả với mẫu đang xem trước khi mua.')]
    timing = {15:[3,8,4],30:[4,8,6,6,6],60:[5,9,7,8,8,8,9,6]}[a.seconds]
    rows = [{'title':t[:90],'text':' '.join(x.split()),'duration':d,'image_id':''}
            for (t,x),d in zip(scenes,timing)]
    prompt = [f'Video dọc 9:16, {a.seconds} giây. {label}. Sản phẩm {name}.',
              shot+'. Ánh sáng tự nhiên, đúng bao bì và màu từ ảnh gốc, giọng Việt rõ, nhạc nền nhỏ. Không thêm giá hay công dụng ngoài dữ liệu.']
    prompt.extend(f"{s['duration']} giây · {s['title']} · {s['text']}" for s in rows)
    return {'label':label,'seconds':a.seconds,'scenes':rows,'prompt':'\n'.join(prompt)}


def json_reply(data, status=200):
    return JSONResponse(data, status_code=status, headers=HEADERS)


def init(connection):
    with connection() as db:
        db.execute('CREATE TABLE IF NOT EXISTS mcp_grants (digest TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL)')


def scope_for(server, request):
    auth = request.headers.get('authorization','')
    # A browser may automatically send its Basic credential from the UI.
    # Never treat that credential or a cookie as a private MCP grant.
    if not auth or auth.lower().startswith('basic '):
        return 'public'
    match = re.fullmatch(r'Bearer (cb_[a-zA-Z0-9_-]{43})',auth,re.I)
    if not match:
        return None
    digest = hashlib.sha256(match[1].encode()).hexdigest()
    with server.connection() as db:
        row = db.execute('SELECT scope FROM mcp_grants WHERE digest=? AND expires>?',(digest,int(time.time()))).fetchone()
    return row[0] if row and row[0] in ('read','edit') else None


def new_music(server, a):
    # A retry cannot overwrite an edited project or submit another job.
    key = uuid.uuid5(uuid.NAMESPACE_URL,'craftbyte:music-draft:'+str(a.request_id))
    fields = {'Tên bài hát':a.title,**music(a)['fields']}
    project = server.Project(id=key,studio='music',title=a.title,fields=fields,ratio=a.ratio).model_dump(mode='json')
    project.update(updated=server.now(),revision_required=True)
    with server.connection() as db:
        db.execute('BEGIN IMMEDIATE')
        server.project_trash.require_active(db, str(key))
        prior = db.execute('SELECT payload FROM projects WHERE id=?',(str(key),)).fetchone()
        if prior:
            project = json.loads(prior[0])
            if project.get('studio')!='music' or project.get('fields')!=fields or project.get('ratio')!=a.ratio:
                raise HTTPException(409,'Mã yêu cầu đã được sử dụng cho một bản khác.')
        else:
            db.execute('INSERT INTO projects VALUES (?,?,?)',(str(key),json.dumps(project),project['updated']))
    return {'project_id':str(key),'url':'https://studio.craftbyte.asia/#project/'+str(key),'rendered':False}


def install(server):
    app = server.app
    edit_script = create_model('EditScript',__base__=server.BridgeScenesRequest,project_id=(uuid.UUID,...))
    def save(a):
        body = server.BridgeScenesRequest(expected_revision=a.expected_revision,scenes=a.scenes)
        saved = server.bridge_save_scenes(a.project_id,body)
        return {'id':str(a.project_id),'revision':saved['revision']}
    # A single allowlist drives both discovery and execution.
    public = {
        'list_sales_templates': ('Liệt kê các mẫu bán hàng.',Input,
            lambda _: [{'angle':key,'label':v[0],'category':v[1]} for key,v in ANGLES.items()]),
        'prepare_sales_video': ('Soạn kịch bản và prompt video bán hàng từ thông tin cung cấp.',Sales,sales),
        'prepare_music': ('Chuẩn bị MV, BPM và gợi ý cảnh. Nhận lyrics tiếng Việt hoặc sample=true. Không chạy render.',Music,music),
    }
    read = {
        'list_projects': ('Danh sách dự án trên VPS.',Projects,lambda a:server.bridge_projects(a.cursor,a.limit,a.studio)),
        'get_project': ('Đọc dự án và revision hiện tại.',Item,lambda a:server.bridge_get_project(a.id)),
        'list_jobs': ('Danh sách tác vụ trên VPS.',Page,lambda a:server.bridge_jobs(a.cursor,a.limit)),
        'get_job': ('Đọc trạng thái tác vụ.',Item,lambda a:server.bridge_get_job(a.id)),
    }
    edit = {
        'save_project_script': ('Thay cảnh đã duyệt với expected_revision từ get_project. Giữ image_id đúng từng cảnh.',edit_script,save),
        'create_music_draft': ('Lưu bản nháp mới, không chạy fal.ai. Dùng lại request_id khi thử lại.',NewMusic,lambda a:new_music(server,a)),
    }
    import story
    story_read, story_edit = story.install(server)
    read.update(story_read)
    edit.update(story_edit)
    sets = {'public':public,'read':{**public,**read},'edit':{**public,**read,**edit}}
    specs = {n:{'name':n,'description':doc,'inputSchema':model.model_json_schema(),
                'annotations':{'readOnlyHint':n not in edit,'destructiveHint':n=='save_project_script',
                               'openWorldHint':False,'idempotentHint':n!='save_project_script'}}
             for n,(doc,model,_) in sets['edit'].items()}

    def check_admin(req):
        if (req.headers.get('x-craftbyte-admin')!='mcp' or
            req.headers.get('origin')!=str(req.base_url).rstrip('/') or
            req.headers.get('content-type','').split(';')[0]!='application/json'):
            raise HTTPException(403,'Cần mở Cài đặt trong Studio.')

    @app.post('/api/mcp-access')
    def issue(req:Request, grant:Grant):
        check_admin(req)
        now = int(time.time())
        expires = now + 30*86400
        key = 'cb_'+secrets.token_urlsafe(32)
        with server.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM mcp_grants WHERE expires<=?',(now,))
            if db.execute('SELECT COUNT(*) FROM mcp_grants').fetchone()[0]>=12:
                raise HTTPException(409,'Thu hồi các mã cũ trước khi tạo thêm.')
            db.execute('INSERT INTO mcp_grants VALUES (?,?,?)',(hashlib.sha256(key.encode()).hexdigest(),grant.scope,expires))
        return json_reply({'token':key,'expires':expires,'scope':grant.scope})

    @app.post('/api/mcp-access/revoke')
    def revoke(req:Request):
        check_admin(req)
        with server.connection() as db:
            db.execute('DELETE FROM mcp_grants')
        return json_reply({'revoked':True})

    @app.get('/mcp',include_in_schema=False)
    def landing(request:Request):
        if 'text/html' not in request.headers.get('accept',''):
            return Response(status_code=405,headers={'Allow':'POST'})
        return HTMLResponse(Path(__file__).with_name('mcp.html').read_text(encoding='utf8'),headers=HEADERS)

    @app.post('/mcp',include_in_schema=False)
    async def rpc(request:Request):
        if request.query_params:
            return json_reply({'error':'Use the Authorization header, not query parameters.'},400)
        if request.headers.get('content-type','').split(';')[0].strip().lower()!='application/json':
            return json_reply({'error':'Expected application/json'},415)
        if request.headers.get('mcp-protocol-version',VERSIONS[1]) not in VERSIONS:
            return json_reply({'error':'Unsupported MCP protocol version'},400)
        scope = await run_in_threadpool(scope_for,server,request)
        if not scope:
            return json_reply({'error':'Invalid or expired MCP token'},401)
        tools = sets[scope]
        raw = bytearray()
        async for part in request.stream():
            if len(raw)+len(part)>MAX_BODY:
                return Response(status_code=413)
            raw.extend(part)
        rid = None
        def err(code,message,status=200):
            return json_reply({'jsonrpc':'2.0','id':rid,'error':{'code':code,'message':message}},status)
        try:
            msg = json.loads(raw)
            json.dumps(msg,ensure_ascii=False,allow_nan=False).encode()
        except (ValueError,RecursionError,UnicodeError):
            return err(-32700,'Parse error',400)
        if not isinstance(msg,dict) or msg.get('jsonrpc')!='2.0' or not isinstance(msg.get('method'),str):
            return err(-32600,'Invalid Request',400)
        if 'id' not in msg:
            return Response(status_code=202)
        if type(msg['id']) not in (int,str):
            return err(-32600,'Invalid id',400)
        rid = msg['id']
        method,params = msg['method'],msg.get('params',{})
        if not isinstance(params,dict):
            return err(-32602,'Invalid params')
        def ok(result):
            return json_reply({'jsonrpc':'2.0','id':rid,'result':result})
        caps = {'tools':{}}
        if method=='server/discover':
            return ok({'capabilities':caps,'supportedVersions':VERSIONS})
        if method=='initialize':
            version = params.get('protocolVersion')
            return ok({'protocolVersion':version if version in VERSIONS else VERSIONS[1],
                       'capabilities':caps,'serverInfo':{'name':'craftbyte-studio-vps','version':'1.0.0'}})
        if method=='ping':
            return ok({})
        if method=='tools/list':
            return ok({'tools':[specs[n] for n in tools]})
        if method!='tools/call':
            return err(-32601,'Method not found')
        name = params.get('name')
        if not isinstance(name,str) or name not in tools:
            return err(-32602,'Unknown or unavailable tool')
        _,model,fn = tools[name]
        try:
            args = model.model_validate(params.get('arguments',{}))
            result = await run_in_threadpool(fn,args)
            data = json.dumps(result,ensure_ascii=False,allow_nan=False)
            if len(data.encode())>2000000:
                raise HTTPException(413,'Kết quả quá lớn. Giảm số lượng mục.')
            return ok({'content':[{'type':'text','text':data}]})
        except ValidationError:
            detail = 'Tham số không đúng định dạng. Kiểm tra tools/list.'
        except HTTPException as exc:
            detail = str(exc.detail) if exc.status_code<500 else 'Studio đang bận.'
        except Exception:
            detail = 'Studio không thể xử lý yêu cầu.'
        return ok({'isError':True,'content':[{'type':'text','text':detail}]})
