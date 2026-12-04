"""Bundle the existing downloadable and browser builds into a self-contained Sites worker."""
import base64
import json
import mimetypes
from pathlib import Path
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
assets={}
for path in dist.iterdir():
    if path.is_file() and path.suffix in {'.js','.css','.html','.json','.zip','.mp4','.svg','.png'}:
        assets['/'+path.name]=[mimetypes.guess_type(path.name)[0] or 'application/octet-stream',base64.b64encode(path.read_bytes()).decode()]
target=dist/'server'
target.mkdir(exist_ok=True)
(target/'index.js').write_text((root/'web/worker.mjs').read_text()+ '\nconst files='+json.dumps(assets)+';\nexport default {fetch:(r,e)=>handle(r,e,files)};\n',encoding='utf-8')
