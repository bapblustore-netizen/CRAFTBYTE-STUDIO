"""Bundle the existing downloadable and browser builds into a self-contained Sites worker."""
import base64
import json
import mimetypes
from pathlib import Path
root=Path(__file__).resolve().parents[1]
dist=root/'dist'
assets={}
for path in dist.iterdir():
    if path.is_file() and path.suffix in {'.mjs','.js','.css','.html','.json','.zip','.mp4','.svg'}:
        assets['/'+path.name]=[('text/javascript' if path.suffix=='.mjs' else mimetypes.guess_type(path.name)[0]) or 'application/octet-stream',base64.b64encode(path.read_bytes()).decode()]
target=dist/'server'
target.mkdir(exist_ok=True)
(target/'index.js').write_text((root/'web/worker.mjs').read_text().replace("import {angles,salesPlan,musicPlan,musicStyles} from '../dist/sales.mjs';", (dist/'sales.mjs').read_text().replace('export ',''), 1)+ '\nconst files='+json.dumps(assets)+';\nexport default {fetch:(r,e)=>handle(r,e,files)};\n',encoding='utf-8')
