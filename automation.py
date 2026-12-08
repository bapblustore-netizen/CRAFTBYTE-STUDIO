"""Durable local work queue: Muse generation/download and approved Page publishing."""
import asyncio
import hashlib
import io
import json
import os
import secrets
import threading
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field
from PIL import Image, ImageOps
from deployment_gate import work_slot
from integrations import MuseAPI, Muse2API, FacebookAPI, ProviderError

def muse_client(provider):
    return Muse2API() if provider == 'muse2api' else MuseAPI()

class MuseAccount(BaseModel):
    email: str = Field(min_length=3,max_length=254,pattern=r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
    label: str = Field(min_length=1,max_length=80)
class MuseJob(BaseModel):
    id: uuid.UUID
    project_id: uuid.UUID
    prompt: str = Field(min_length=5,max_length=6000)
    account_id: str = ''
    rotate: bool = False
    refs: list[str] = Field(default_factory=list,max_length=9)
class PublishDraft(BaseModel):
    id: uuid.UUID
    source: Literal['local','muse']
    job_id: uuid.UUID
    caption: str = Field(max_length=2200)
    ai_generated: bool = True
class Approval(BaseModel):
    at: datetime
    approved: bool
class BindJob(BaseModel):
    provider_job_id: str = Field(min_length=3,max_length=2048)

def stamp(): return datetime.now(timezone.utc)
def due(value):
    try: return datetime.fromisoformat(value.replace('Z','+00:00'))<=stamp()
    except (ValueError,TypeError,AttributeError): return False

class Automation:
    def __init__(self,s):
        self.s=s; self.import_lock=asyncio.Lock(); self.lock=threading.RLock(); self.stop=threading.Event(); self.thread=None
        self.token_path=s.DATA/'extension-pairing.key'
    def init(self):
        with self.s.connection() as c:
            for t in ['muse_accounts','muse_jobs','publish_jobs','imports']:
                c.execute(f'CREATE TABLE IF NOT EXISTS {t} (id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated TEXT NOT NULL)')
        if not self.token_path.exists():
            self.token_path.write_text(secrets.token_urlsafe(32)); self.token_path.chmod(0o600)
        for table,states in [('muse_jobs',{'submitting'}),('publish_jobs',{'initializing','uploading','finishing'})]:
            for j in self.s.all_rows(table):
                if j['status'] in states:
                    j.update(status='needs_review',message='Ứng dụng dừng giữa yêu cầu. Kiểm tra tác vụ từ xa trước khi chạy tiếp.')
                    self.s.put(table,j)
    def start(self):
        self.init(); self.thread=threading.Thread(target=self.loop,daemon=True,name='provider-queue');self.thread.start()
    def close(self):
        self.stop.set()
        if self.thread:self.thread.join(timeout=5)
    def loop(self):
        while not self.stop.wait(10):
            try:
                with work_slot() as available:
                    if available:
                        self.tick()
            except Exception:pass # No sensitive provider responses in logs; individual jobs record safe errors.
    def tick(self):
        self.s.CAMPAIGNS.tick()
        provider = os.getenv('MUSE_PROVIDER', 'useapi')
        with self.lock:
            for j in sorted(self.s.all_rows('muse_jobs'),key=lambda x:x.get('updated',x.get('created',''))):
                if j.get('provider', 'useapi') != provider:
                    continue
                if j['status'] in {'queued','waiting_quota','polling','downloading'} and (not j.get('next_at') or due(j['next_at'])):
                    self.muse_step(j)
                    break
            for j in self.s.all_rows('publish_jobs'):
                if j['status'] in {'scheduled','processing','publishing'} and due(j.get('at')):
                    self.facebook_step(j)
                    break
    def save(self,t,j,**changes):
        j.update(changes);j['updated']=self.s.now();self.s.put(t,j)
    def muse_step(self,j):
        table='muse_jobs'; api=None
        try:
            provider = j.get('provider', 'useapi')
            api = muse_client(provider)
            if j['status'] == 'queued' and provider == 'muse2api':
                refs = [api.upload(self.s.asset_path(id, 'image'), '') for id in j['refs']]
                self.save(table, j, status='submitting', message='Đang gửi tác vụ muse2api')
                data = api.submit('', j['prompt'], refs, j['ratio'])
                if not data.get('jobid'):
                    raise ProviderError('muse2api không trả ID tác vụ; cần đối chiếu.', uncertain=True)
                self.save(table, j, status='polling', provider_job_id=data['jobid'],
                          message='Muse đang tạo video', next_at='')
            elif j['status'] in {'queued','waiting_quota'}:
                accounts=[a for a in self.s.all_rows('muse_accounts') if a.get('enabled',True)]
                accounts.sort(key=lambda a:(a['id']!=j.get('account_id'),a['id']))
                if not j['rotate']: accounts=[a for a in accounts if a['id']==j['account_id']]
                available=[a for a in accounts if not a.get('cooldown_until') or due(a['cooldown_until'])]
                if not available:
                    self.save(table,j,status='waiting_quota',message='Chưa có tài khoản sẵn sàng. Đang chờ hạn mức hoặc cấu hình tài khoản.',next_at=(stamp()+timedelta(minutes=1)).isoformat());return
                a=available[0]; self.save(table,j,account=a['id'],message='Đang tải ảnh tham chiếu')
                refs=[api.upload(self.s.asset_path(id,'image'),a['email']) for id in j['refs']]
                self.save(table,j,status='submitting',message='Đang gửi tác vụ Muse')
                data=api.submit(a['email'],j['prompt'],refs)
                if not data.get('jobid'):raise ProviderError('Muse không trả jobid; cần đối chiếu từ xa.',uncertain=True)
                self.save(table,j,status='polling',provider_job_id=data['jobid'],message='Muse đang tạo video',next_at='')
            elif j['status']=='polling':
                data=api.poll(j['provider_job_id'])
                if data.get('status')=='completed':
                    videos=[a for a in data.get('result',{}).get('assets',[]) if a.get('type')=='video' and a.get('assetId')]
                    if not videos:raise ProviderError('Muse hoàn tất nhưng không trả video.',422)
                    self.save(table,j,status='downloading',asset_id=videos[0]['assetId'],message='Đang tự tải video về máy')
                elif data.get('status')=='failed':
                    error=data.get('error',{})
                    raise ProviderError('Muse báo tác vụ thất bại.',error.get('code',422),error.get('retryAt') if error.get('code')==429 else None)
                elif data.get('status')!='started':
                    raise ProviderError('Trạng thái Muse chưa được hỗ trợ; cần kiểm tra.',uncertain=True)
                else:self.save(table,j,next_at=(stamp()+timedelta(seconds=10)).isoformat())
            elif j['status']=='downloading':
                out=self.s.DATA/'outputs'/j['id'];out.mkdir(exist_ok=True)
                api.download(j['asset_id'],out/'muse.mp4')
                self.save(table,j,status='done',output=f'/media/outputs/{j["id"]}/muse.mp4',message='Video đã tải và kiểm tra trên máy',next_at='')
        except ProviderError as ex:
            if ex.quota_until and j.get('account'):
                a=self.s.get('muse_accounts',j['account']);a['cooldown_until']=ex.quota_until;self.s.put('muse_accounts',a)
                attempts=j.get('attempts',[])+[{'account':a['id'],'provider_job_id':j.get('provider_job_id'),'at':self.s.now(),'result':'quota'}]
                self.save(table,j,status='queued' if j['rotate'] else 'waiting_quota',attempts=attempts,provider_job_id=None,next_at='',message='Tài khoản hết hạn mức; chuyển tài khoản sẵn sàng.' if j['rotate'] else 'Chờ hạn mức tài khoản.')
            elif j['status'] in {'downloading','polling'} and (not ex.status or ex.status>=500 or ex.status==429) and not ex.uncertain:
                count=j.get('retries',0)+1
                self.save(table,j,retries=count,status=j['status'] if count<=20 else 'needs_review',next_at=(stamp()+timedelta(seconds=min(600,15*2**min(count,5)))).isoformat(),message='Tạm lỗi kết nối; sẽ tiếp tục lấy kết quả, không tạo lại video.')
            else:self.save(table,j,status='needs_review' if ex.uncertain else 'failed',message=str(ex))
        except Exception as ex:
            self.save(table,j,status='needs_review' if j['status']=='submitting' else 'failed',message=str(ex)[:180] if isinstance(ex,ValueError) else 'Chưa hoàn tất tích hợp; kiểm tra cấu hình hoặc định dạng phản hồi.')
    def source_path(self,j):
        if j['source'] == 'asset':
            path = self.s.asset_path(j['job_id'], 'video').resolve()
            if not path.is_relative_to(self.s.DATA.resolve()) or not path.is_file():
                raise ValueError('Không tìm thấy tệp video.')
            return path
        table='jobs' if j['source']=='local' else 'muse_jobs'
        source=self.s.get(table,j['job_id'])
        if source['status']!='done' or (j['source']=='local' and source.get('kind')!='video'):raise ValueError('Chọn video đã hoàn tất.')
        # File path is taken from our job record, never a remote URL supplied by the client.
        path=(self.s.DATA/source['output'].removeprefix('/media/')).resolve()
        if not path.is_relative_to((self.s.DATA/'outputs').resolve()) or not path.is_file():raise ValueError('Không tìm thấy video trên máy.')
        return path
    def validate_reel(self,path):
        from media import probe
        info=probe(path);v=next((x for x in info['streams'] if x.get('codec_type')=='video'),None)
        if not v:raise ValueError('File không có video.')
        length=float(info.get('format',{}).get('duration',0));w=v.get('width',0);h=v.get('height',0)
        num,den=v.get('avg_frame_rate','0/1').split('/');fps=float(num)/max(float(den),1)
        if not 3<=length<=90 or not (w>=540 and h>=960 and abs(w/h-9/16)<.02) or not 24<=fps<=60:
            raise ValueError('Reel cần dọc 9:16, 3–90 giây, tối thiểu 540×960, 24–60 fps. Hãy dựng lại trước.')
    def facebook_step(self,j):
        table='publish_jobs'
        try:
            api=FacebookAPI()
            if api.page!=j['page_id']:raise ValueError('Page cấu hình đã thay đổi. Tạo bản nháp và duyệt lại cho Page mới.')
            if j['status']=='scheduled':
                path=self.source_path(j);self.validate_reel(path)
                if hashlib.sha256(path.read_bytes()).hexdigest()!=j['sha256']:raise ValueError('Video đã thay đổi sau khi duyệt. Tạo bản nháp mới.')
                self.save(table,j,status='initializing',message='Khởi tạo Reel trên Page')
                result=api.start()
                self.save(table,j,status='uploading',video_id=result['video_id'],message='Đang tải Reel lên Facebook')
                api.upload(result['upload_url'],path)
                self.save(table,j,status='processing',message='Facebook đang xử lý video')
            elif j['status'] in {'processing','publishing'}:
                status=api.status(j['video_id']).get('status',{})
                if status.get('publishing_phase',{}).get('publish_status')=='published' or (j.get('publish_requested') and status.get('publishing_phase',{}).get('status') in {'complete','completed'} and not status.get('publishing_phase',{}).get('publish_status')):
                    self.save(table,j,status='published',message='Facebook xác nhận đã đăng');return
                if status.get('video_status')=='error' or any(status.get(p,{}).get('status')=='error' for p in ['uploading_phase','processing_phase','publishing_phase']):
                    raise ValueError('Facebook báo lỗi xử lý; kiểm tra Reel từ xa.')
                if j['status']=='processing' and (status.get('processing_phase',{}).get('status') in {'complete','completed'} or status.get('video_status')=='ready'):
                    self.save(table,j,status='finishing',publish_requested=True,message='Đang yêu cầu đăng Reel đã duyệt')
                    result=api.publish(j['video_id'],j['caption'],j['ai_generated'])
                    if not result.get('success'):raise ProviderError('Facebook chưa xác nhận yêu cầu đăng.',uncertain=True)
                    self.save(table,j,status='publishing',message='Chờ Facebook xác nhận đã đăng',post_id=result.get('post_id'))
        except Exception as ex:
            # Never blindly repeat an upload/start/publish after an ambiguous outcome.
            state='needs_review' if j['status'] in {'initializing','uploading','finishing'} else j['status'] if isinstance(ex,ProviderError) and (ex.status==429 or ex.status>=500 or ex.status==0) else 'failed'
            self.save(table,j,status=state,message=str(ex)[:180] if isinstance(ex,ValueError) else 'Kiểm tra tác vụ Facebook từ xa trước khi tiếp tục.')

    def routes(self,app):
        s=self.s
        @app.get('/api/integrations')
        def overview():
            provider = os.getenv('MUSE_PROVIDER', '')
            key = {'useapi': 'USEAPI_TOKEN', 'muse2api': 'MUSE2API_KEY'}.get(provider)
            return {'muse_provider': provider if key else '', 'muse_configured': bool(key and os.getenv(key, '').strip()),'facebook_configured':bool(os.getenv('FACEBOOK_PAGE_ID') and os.getenv('FACEBOOK_PAGE_ACCESS_TOKEN')),'page_id':os.getenv('FACEBOOK_PAGE_ID',''),'accounts':s.all_rows('muse_accounts'),'muse_jobs':[s.public_job(job) for job in s.all_rows('muse_jobs')],'publish_jobs':s.all_rows('publish_jobs')}
        @app.post('/api/extension/pairing')
        def pairing():return {'token':self.token_path.read_text(),'base_url':'http://127.0.0.1:8080'}
        @app.post('/api/extension/revoke')
        def revoke():self.token_path.write_text(secrets.token_urlsafe(32));return {'ok':True}
        @app.post('/api/extension/import')
        async def import_product(request:Request):
            # Multipart bytes come from extension; the server never fetches page-supplied URLs.
            form=await request.form(max_files=20,max_fields=10,max_part_size=1024*1024)
            try:
                try:
                    meta=json.loads(str(form.get('metadata','{}')))
                    if not isinstance(meta,dict):raise ValueError()
                except ValueError:raise HTTPException(400,'Metadata không hợp lệ.')
                url=str(meta.get('url',''));u=urlparse(url)
                if u.scheme!='https' or u.hostname not in {'shopee.vn','www.shopee.vn'}:raise HTTPException(400,'Chỉ nhập trang Shopee Việt Nam.')
                key=str(meta.get('import_id',''))
                try:uuid.UUID(key)
                except ValueError:raise HTTPException(400,'Thiếu mã nhập sản phẩm.')
                async with self.import_lock:
                    prior=next((x for x in s.all_rows('imports') if x['id']==key),None)
                    if prior:return s.get('projects',prior['project_id'])
                    files=form.getlist('images')
                    if not 1<=len(files)<=20:raise HTTPException(400,'Chọn từ 1 đến 20 ảnh.')
                    saved=[]
                    for f in files:
                        if not hasattr(f,'filename') or Path(f.filename or '').suffix.lower() not in {'.png','.jpg','.jpeg','.webp'}:
                            raise HTTPException(415,'Chỉ nhập ảnh JPG/PNG/WebP.')
                        saved.append(await s.upload_asset(f))
                    title=str(meta.get('title') or 'Sản phẩm Shopee')[:150]
                    scenes=[{'title':title[:90] if i==0 else f'Góc nhìn {i+1}','text':'Điền nội dung đã kiểm chứng cho ảnh sản phẩm này.','duration':5,'image_id':a['id']} for i,a in enumerate(saved)]
                    p=s.Project(id=uuid.uuid4(),studio='product',title=title,fields={'Tên sản phẩm':title,'Giá hiển thị':str(meta.get('price',''))[:100],'Link affiliate':str(meta.get('affiliate_url',''))[:2000],'URL nguồn':url[:2000]},scenes=scenes,image_id=saved[0]['id'])
                    obj=s.save_project(p);s.put('imports',{'id':key,'project_id':obj['id']});return obj
            finally:
                await form.close()
        @app.post('/api/muse/accounts')
        def add_account(body:MuseAccount):
            with self.lock:
                if any(a['email'].lower()==body.email.lower() for a in s.all_rows('muse_accounts')):raise HTTPException(409,'Tài khoản đã có trong danh sách.')
                return s.put('muse_accounts',{'id':str(uuid.uuid4()),**body.model_dump(),'enabled':True})
        @app.delete('/api/muse/accounts/{id}')
        def remove_account(id:uuid.UUID):
            with self.lock:
                if any(j.get('account')==str(id) and j['status'] not in {'done','failed','needs_review'} for j in s.all_rows('muse_jobs')):raise HTTPException(409,'Tài khoản đang có tác vụ.')
                with s.connection() as c:c.execute('DELETE FROM muse_accounts WHERE id=?',(str(id),))
                return {'ok':True}
        @app.post('/api/muse/accounts/check')
        def check_accounts():
            try:
                remote=MuseAPI().accounts()
                with self.lock:
                    for a in s.all_rows('muse_accounts'):
                        r=remote.get(a['email'],{});a.update(provider_health=r.get('health','NOT_REGISTERED'),quota=r.get('quota'),checked_at=s.now())
                        if r.get('videoLimitUntil'):a['cooldown_until']=r['videoLimitUntil']
                        a['enabled']=r.get('health')=='OK' and not r.get('videoRegionBlocked')
                        s.put('muse_accounts',a)
                return s.all_rows('muse_accounts')
            except ValueError as ex:raise HTTPException(400,str(ex))
        @app.post('/api/muse/jobs')
        def muse_job(body:MuseJob):
            with self.lock:
                old=next((j for j in s.all_rows('muse_jobs') if j['id']==str(body.id)),None)
                if old:return old
                provider = os.getenv('MUSE_PROVIDER', 'useapi')
                try:muse_client(provider)
                except ValueError as ex:raise HTTPException(400,str(ex))
                p=s.get('projects',str(body.project_id))
                for id in body.refs:s.asset_path(id,'image')
                if provider != 'muse2api':
                    if not body.account_id:raise HTTPException(400,'Chọn tài khoản ưu tiên trước.')
                    s.get('muse_accounts',body.account_id)
                if sum(j['status'] in {'queued','waiting_quota','submitting','polling','downloading'} for j in s.all_rows('muse_jobs'))>=30:raise HTTPException(429,'Hàng đợi Muse tối đa 30 tác vụ.')
                return s.put('muse_jobs',{**body.model_dump(mode='json'),'provider':provider,'ratio':p['ratio'],'status':'queued','title':p['title'],'created':s.now(),'message':'Đã xếp hàng','prompt':body.prompt+'\nIn exactly '+p['ratio']+' aspect ratio.','snapshot':p,'ai_generated':True})
        @app.post('/api/muse/jobs/{id}/recover')
        def recover_muse(id:uuid.UUID,body:BindJob):
            with self.lock:
                j=s.get('muse_jobs',str(id))
                if j['status'] not in {'needs_review','failed'}:raise HTTPException(409,'Tác vụ chưa cần phục hồi.')
                self.save('muse_jobs',j,provider_job_id=body.provider_job_id,status='polling',next_at='',retries=0,message='Đối chiếu jobid từ nhà cung cấp; không tạo video mới.')
                return j
        @app.post('/api/facebook/drafts')
        def publish_draft(body:PublishDraft):
            with self.lock:
                old=next((j for j in s.all_rows('publish_jobs') if j['id']==str(body.id)),None)
                if old:return old
                try:
                    api=FacebookAPI();j=body.model_dump(mode='json');path=self.source_path(j);self.validate_reel(path)
                except ValueError as ex:raise HTTPException(400,str(ex))
                j.update(status='draft',page_id=api.page,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),message='Chưa duyệt; chưa gửi Facebook',created=s.now())
                return s.put('publish_jobs',j)
        @app.post('/api/facebook/drafts/{id}/approve')
        def approve(id:uuid.UUID,body:Approval):
            with self.lock:
                j=s.get('publish_jobs',str(id))
                if j['status']!='draft':raise HTTPException(409,'Chỉ duyệt bản nháp chưa gửi.')
                if not body.approved or body.at.tzinfo is None:raise HTTPException(400,'Cần xác nhận và thời gian có múi giờ.')
                self.save('publish_jobs',j,status='scheduled',at=body.at.isoformat(),approved_at=s.now(),message='Đã duyệt; tự đăng khi ứng dụng đang chạy và đến giờ.')
                return j
        @app.post('/api/facebook/drafts/{id}/cancel')
        def cancel(id:uuid.UUID):
            with self.lock:
                j=s.get('publish_jobs',str(id))
                if j['status'] not in {'draft','scheduled'}:raise HTTPException(409,'Tác vụ đã gửi; kiểm tra trên Facebook.')
                self.save('publish_jobs',j,status='cancelled',message='Đã hủy trước khi gửi');return j
        @app.post('/api/facebook/drafts/{id}/check')
        def check_publish(id:uuid.UUID):
            with self.lock:
                j=s.get('publish_jobs',str(id))
                if not j.get('video_id'):raise HTTPException(409,'Không có video_id để đối chiếu. Kiểm tra trong Meta Business Suite.')
                try: status=FacebookAPI().status(j['video_id']).get('status',{})
                except ValueError as ex:raise HTTPException(400,str(ex))
                if status.get('publishing_phase',{}).get('publish_status')=='published' or (j.get('publish_requested') and status.get('publishing_phase',{}).get('status') in {'complete','completed'} and not status.get('publishing_phase',{}).get('publish_status')):self.save('publish_jobs',j,status='published',message='Facebook xác nhận đã đăng')
                return {'job':j,'remote_status':status}
