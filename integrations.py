"""Documented provider adapters. Secrets remain in the server environment."""
import base64
import io
import json
import os
import re
from pathlib import Path
from urllib.parse import quote, urlparse
import httpx
from PIL import Image, ImageOps, UnidentifiedImageError

class ProviderError(ValueError):
    def __init__(self, message, status=0, quota_until=None, uncertain=False):
        super().__init__(message)
        self.status, self.quota_until, self.uncertain = status, quota_until, uncertain

def configured(name):
    return bool(os.getenv(name, '').strip())

def gemini(parts, image=False, *, instruction=None, model=None):
    key = os.getenv('GEMINI_API_KEY')
    model = model or os.getenv('GEMINI_IMAGE_MODEL' if image else 'GEMINI_TEXT_MODEL', '')
    if not key or not re.fullmatch(r'[a-zA-Z0-9._-]+',model):
        raise ValueError('Cần API key và tên model hợp lệ trong .env.')
    body = {'contents':[{'role':'user','parts':parts}], 'generationConfig':({'responseModalities':['TEXT','IMAGE']} if image else {'responseMimeType':'application/json'})}
    if instruction:
        body['systemInstruction'] = {'parts':[{'text':instruction}]}
    try:
        r = httpx.post(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', headers={'x-goog-api-key':key}, json=body, timeout=120)
    except httpx.HTTPError as ex:
        raise ValueError('Không kết nối được Gemini. Kiểm tra mạng.') from ex
    if r.status_code != 200:
        # Never log response bodies, request headers or keys.
        raise ValueError(f'Gemini trả mã {r.status_code}. Kiểm tra model, quyền API, hạn mức và thanh toán.')
    candidates = r.json().get('candidates', [])
    if not candidates or candidates[0].get('finishReason') not in [None,'STOP']:
        raise ValueError('Gemini không hoàn tất nội dung. Hãy thử mô tả khác hoặc kiểm tra model.')
    return candidates[0].get('content',{}).get('parts',[])

def openai_script(prompt):
    key, model = os.getenv('OPENAI_API_KEY'), os.getenv('OPENAI_TEXT_MODEL')
    if not key or not model:
        raise ValueError('Lưu khóa và model OpenAI trong Cài đặt.')
    schema = {'type':'object','properties':{'scenes':{'type':'array','minItems':1,'maxItems':20,'items':{
        'type':'object','properties':{'title':{'type':'string'},'text':{'type':'string'},'duration':{'type':'number'}},
        'required':['title','text','duration'],'additionalProperties':False}}},'required':['scenes'],'additionalProperties':False}
    try:
        r = httpx.post('https://api.openai.com/v1/responses', headers={'Authorization':'Bearer '+key},
            json={'model':model,'input':prompt,'store':False,'text':{'format':{'type':'json_schema','name':'affiliate_script','strict':True,'schema':schema}}},timeout=120)
    except httpx.HTTPError as ex:
        raise ValueError('Không kết nối được OpenAI; không tự gọi nhà cung cấp khác.') from ex
    if r.status_code != 200:
        raise ValueError(f'OpenAI trả mã {r.status_code}. Kiểm tra model, quyền, hạn mức và thanh toán API.')
    data=r.json()
    if data.get('status') != 'completed':
        raise ValueError('OpenAI chưa hoàn tất kịch bản.')
    content=[part for item in data.get('output',[]) for part in item.get('content',[])]
    if any(p.get('type')=='refusal' for p in content):
        raise ValueError('OpenAI từ chối yêu cầu này. Hãy sửa brief.')
    return json.loads(''.join(p.get('text','') for p in content if p.get('type')=='output_text'))

class MuseAPI:
    """Opt-in third-party useapi.net API, NOT an official Meta endpoint."""
    base='https://api.useapi.net/v1/muse/'
    trust_env = True
    def __init__(self):
        if os.getenv('MUSE_PROVIDER')!='useapi' or not configured('USEAPI_TOKEN'):
            raise ValueError('Chưa bật Muse adapter. Xem hướng dẫn useapi bên thứ ba trong .env.example.')
        self.headers={'Authorization':'Bearer '+os.environ['USEAPI_TOKEN']}
    def request(self, method, path, **kwargs):
        try:
            r=httpx.request(method,self.base+path,headers=self.headers,timeout=120,follow_redirects=False,**kwargs)
        except httpx.HTTPError as ex:
            raise ProviderError('Mất kết nối Muse adapter.',uncertain=method=='POST') from ex
        try: data=r.json()
        except ValueError:
            raise ProviderError('Muse adapter trả dữ liệu không hợp lệ.',uncertain=method=='POST')
        if not isinstance(data, dict):
            raise ProviderError('Muse adapter trả dữ liệu không hợp lệ.',uncertain=method=='POST')
        if not r.is_success:
            error=data.get('error',{})
            retry=error.get('retryAt') if isinstance(error,dict) else data.get('retryAt')
            # retryAt is documented as a definitive per-account video quota rejection.
            raise ProviderError(f'Muse adapter trả mã {r.status_code}.',r.status_code,retry if r.status_code==429 else None,method=='POST' and r.status_code>=500)
        return data
    def accounts(self): return self.request('GET','accounts')
    def upload(self,path,email):
        # Linked AI outputs may be PNG even though ordinary uploads are JPEG.
        # Keep the bytes consistent with this adapter's JPEG content type.
        try:
            with Image.open(path) as image:
                if image.format == 'JPEG':
                    data = Path(path).read_bytes()
                else:
                    buffer = io.BytesIO()
                    ImageOps.exif_transpose(image).convert('RGB').save(buffer, format='JPEG', quality=92)
                    data = buffer.getvalue()
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as ex:
            raise ProviderError('Ảnh tham chiếu không hợp lệ.') from ex
        return self._upload(data,email)
    def _upload(self,data,email):
        headers={**self.headers,'Content-Type':'image/jpeg'}
        try:
            r=httpx.post(self.base+'assets',params={'email':email},headers=headers,content=data,timeout=120,follow_redirects=False)
            if r.status_code not in (200,201): raise ProviderError(f'Tải ảnh Muse thất bại ({r.status_code}).')
            return r.json()['assetId']
        except (httpx.HTTPError,KeyError,ValueError) as ex:
            raise ProviderError('Chưa tải được ảnh tham chiếu lên Muse.') from ex
    def submit(self,email,prompt,refs):
        return self.request('POST','jobs/video',json={'email':email,'prompt':prompt,'async':True,**{f'image_{i+1}':v for i,v in enumerate(refs)}})
    def poll(self,id): return self.request('GET','jobs/'+quote(id,safe=''))
    def download(self,id,path):
        self.download_path('assets/'+quote(id,safe=''),path)
    def download_path(self,remote_path,path):
        partial=path.with_suffix('.part')
        try:
            with httpx.stream('GET',self.base+remote_path,headers=self.headers,timeout=120,follow_redirects=False,trust_env=self.trust_env) as r:
                if r.status_code!=200: raise ProviderError(f'Tải video thất bại ({r.status_code}).')
                n=0
                with partial.open('wb') as f:
                    for chunk in r.iter_bytes():
                        n+=len(chunk)
                        if n>500*1048576: raise ProviderError('Video vượt giới hạn tải 500 MB.')
                        f.write(chunk)
            from media import probe
            info=probe(partial)
            if not any(s.get('codec_type')=='video' for s in info.get('streams',[])): raise ProviderError('Kết quả không chứa video hợp lệ.')
            partial.replace(path)
        except httpx.HTTPError as ex:
            raise ProviderError('Mạng gián đoạn trong lúc tải video.') from ex
        finally: partial.unlink(missing_ok=True)

class Muse2API(MuseAPI):
    """Video adapter for a self-hosted muse2api on the same machine."""
    base = 'http://127.0.0.1:18610/v1/'
    trust_env = False

    def __init__(self):
        if os.getenv('MUSE_PROVIDER') != 'muse2api' or not configured('MUSE2API_KEY'):
            raise ValueError('Chọn muse2api và lưu khóa trong Cài đặt → Muse.')
        self.headers = {'Authorization': 'Bearer ' + os.environ['MUSE2API_KEY'].strip()}

    def upload(self, path, email):
        ref = Path(path)
        mime = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
                '.webp': 'image/webp'}.get(ref.suffix.lower())
        if mime is None or ref.stat().st_size > 40 * 1048576:
            raise ProviderError('Ảnh tham chiếu phải là JPG, PNG hoặc WebP tối đa 40 MB.', 422)
        return 'data:' + mime + ';base64,' + base64.b64encode(ref.read_bytes()).decode('ascii')

    def submit(self, email, prompt, refs, ratio='9:16'):
        data = self.request('POST', 'videos', trust_env=False, json={
            'prompt': prompt, 'aspect_ratio': ratio, 'images': [{'url': ref} for ref in refs],
        })
        return {'jobid': data.get('id') or data.get('task_id')}

    def poll(self, id):
        data = self.request('GET', 'videos/' + quote(id, safe=''), trust_env=False)
        status = data.get('status')
        if status in {'queued', 'running', 'processing', 'pending'}:
            return {'status': 'started'}
        if status in {'completed', 'succeeded', 'success', 'done'}:
            result = data.get('result') or {}
            media_url = result.get('url') or data.get('url') or ''
            media_path = media_url.split('?', 1)[0].split('#', 1)[0]
            match = re.search(r'/v1/media/([A-Za-z0-9_-]+\.[A-Za-z0-9]+)$', media_path)
            if not match:
                raise ProviderError('muse2api không trả đường dẫn video hợp lệ.', 422)
            return {'status': 'completed', 'result': {'assets': [
                {'type': 'video', 'assetId': match[1]},
            ]}}
        if status in {'failed', 'error', 'cancelled', 'canceled'}:
            return {'status': 'failed', 'error': {'code': 422}}
        return {'status': status}

    def download(self, id, path):
        if not re.fullmatch(r'[A-Za-z0-9_-]+\.[A-Za-z0-9]+', id):
            raise ProviderError('Tên tệp video muse2api không hợp lệ.', 422)
        self.download_path('media/' + id, path)

class FacebookAPI:
    def __init__(self):
        self.page=os.getenv('FACEBOOK_PAGE_ID','')
        version=os.getenv('FACEBOOK_GRAPH_VERSION','v27.0')
        import re
        if not self.page.isdigit() or not configured('FACEBOOK_PAGE_ACCESS_TOKEN') or not re.fullmatch(r'v\d+\.\d+',version):
            raise ValueError('Cần Page ID, Page access token và phiên bản Graph hợp lệ trong .env.')
        self.base=f'https://graph.facebook.com/{version}/'
        self.headers={'Authorization':'Bearer '+os.environ['FACEBOOK_PAGE_ACCESS_TOKEN']}
    def request(self,method,path,**kwargs):
        try: r=httpx.request(method,self.base+path,headers=self.headers,timeout=120,**kwargs)
        except httpx.HTTPError as ex: raise ProviderError('Mất kết nối Facebook.',uncertain=method=='POST') from ex
        if r.status_code>=400: raise ProviderError(f'Facebook trả mã {r.status_code}; kiểm tra quyền Page/token.',r.status_code,uncertain=method=='POST' and r.status_code>=500)
        try: return r.json()
        except ValueError as ex: raise ProviderError('Phản hồi Facebook không hợp lệ.',uncertain=method=='POST') from ex
    def start(self): return self.request('POST',self.page+'/video_reels',data={'upload_phase':'start'})
    def upload(self,url,path):
        u=urlparse(url)
        if u.scheme!='https' or u.hostname!='rupload.facebook.com' or u.port not in (None,443) or u.username or u.password:
            raise ValueError('Facebook trả địa chỉ upload ngoài máy chủ cho phép.')
        headers={'Authorization':'OAuth '+os.environ['FACEBOOK_PAGE_ACCESS_TOKEN'],'offset':'0','file_size':str(path.stat().st_size),'Content-Type':'application/octet-stream'}
        try:
            with path.open('rb') as f: r=httpx.post(url,headers=headers,content=f,timeout=240,follow_redirects=False)
            if r.status_code!=200 or not r.json().get('success'): raise ProviderError('Facebook chưa xác nhận upload.')
        except httpx.HTTPError as ex: raise ProviderError('Upload Facebook bị gián đoạn.',uncertain=True) from ex
    def status(self,id): return self.request('GET',quote(id,safe=''),params={'fields':'status'})
    def publish(self,id,caption,ai_generated):
        return self.request('POST',self.page+'/video_reels',data={'upload_phase':'finish','video_id':id,'video_state':'PUBLISHED','description':caption,'is_ai_generated':str(ai_generated).lower()})
