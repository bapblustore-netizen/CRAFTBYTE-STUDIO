"""Static inventory only. Never evaluates third-party JavaScript.
Usage: python tools/inventory_frontend.py /path/to/.next/static/chunks output.json
"""
import collections,hashlib,json,re,sys
from pathlib import Path
root=Path(sys.argv[1]);dest=Path(sys.argv[2]);items=[];files=list(root.rglob('*.js'));manifests=[]
for path in files:
 raw=path.read_bytes();text=raw.decode('utf8',errors='replace');text=re.sub(r'\\x([0-9a-fA-F]{2})',lambda m:chr(int(m[1],16)),text)
 manifests.append({'file':str(path.relative_to(root)),'sha256':hashlib.sha256(raw).hexdigest()})
 for m in re.finditer(r'''["'](/api/[^"'\s`<>]*)["']''',text):
  after=text[m.end():m.end()+350];next_api=after.find('/api/');after=after[:next_api] if next_api>=0 else after
  method=re.search(r'''method\s*:\s*["'](GET|POST|PUT|PATCH|DELETE)["']''',after)
  items.append({'path_literal':m[1],'method_candidate':method[1] if method else None,'method_verified':False,'source':str(path.relative_to(root)),'offset_in_decoded_text':m.start(),'evidence':text[max(0,m.start()-80):m.end()+180]})
result={'scope':'Static literal references. Dynamic suffixes and HTTP methods require manual review; candidates are NOT verified contracts.','bundles':len(files),'references':len(items),'unique_path_literals':len(set(x['path_literal'] for x in items)),'families':dict(collections.Counter(x['path_literal'].split('/')[2] for x in items)),'bundle_hashes':manifests,'items':items}
dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps({k:result[k] for k in ['bundles','references','unique_path_literals']}))
