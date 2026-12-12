"""Run as root on the Studio VPS after the app release. Only expose exact /mcp."""
import os
from pathlib import Path
import json
import shutil
import subprocess
import tempfile
import time

SITE = Path('/etc/nginx/conf.d/studio.craftbyte.asia.conf')
DOMAIN = 'studio.craftbyte.asia'
BASE = 'http://127.0.0.1:18086'
ZONE = 'limit_req_zone $binary_remote_addr zone=craftbyte_mcp:1m rate=8r/s;'
BLOCK = '''    location = /mcp {
        auth_basic off;
        limit_req zone=craftbyte_mcp burst=30 nodelay;
        limit_req_status 429;
        client_max_body_size 64k;
        proxy_pass http://127.0.0.1:18086/mcp;
        proxy_set_header Host studio.craftbyte.asia;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Authorization $http_authorization;
        proxy_set_header Cookie "";
        proxy_set_header X-Craftbyte-Admin "";
        proxy_read_timeout 25s;
        proxy_buffering off;
    }
'''


def patch(source):
    if BLOCK in source and ZONE in source:
        return source
    if 'location = /mcp' in source or 'craftbyte_mcp' in source:
        raise RuntimeError('Review existing MCP location')
    anchor = '    location / {\n        proxy_pass '+BASE+';'
    if source.count(anchor)!=1:
        raise RuntimeError('Unexpected Studio proxy configuration')
    before,after = source.split(anchor)
    tls = before.split('server {')[-1]
    if not all(v in tls for v in ('listen 443 ssl;', 'server_name '+DOMAIN+';', 'auth_basic "Craftbyte Studio";','auth_basic_user_file ')):
        raise RuntimeError('Expected HTTPS authentication missing')
    return ZONE+'\n'+before+BLOCK+anchor+after


def probe(path,method='',tls=True,expected=200):
    args=['curl','-q','--silent','--show-error','--noproxy','*','--max-time','8','-w','\n%{http_code}']
    url=BASE
    if tls:
        url='https://'+DOMAIN
        args+=['--resolve',DOMAIN+':443:127.0.0.1']
    if method:
        args+=['-H','Content-Type: application/json','-H','Accept: application/json, text/event-stream',
               '--data',json.dumps(dict(jsonrpc='2.0',id=1,method=method,params={}))]
    out=subprocess.check_output([*args,url+path],text=True)
    body,code=out.rsplit('\n',1)
    if code!=str(expected):
        raise RuntimeError(f'{path} returned {code}, expected {expected}')
    if method=='tools/list':
        listed={t['name'] for t in json.loads(body)['result']['tools']}
        if listed!={'list_sales_templates','prepare_sales_video','prepare_music'}:
            raise RuntimeError('Unexpected public tools')
    if method=='initialize' and json.loads(body)['result']['serverInfo']['name']!='craftbyte-studio-vps':
        raise RuntimeError('Unexpected MCP server')


def protect():
    for path in ['/','/api/health','/api/mcp-access','/api/mcp-bridge/projects','/mcp/']:
        probe(path,expected=401)


def swap(text):
    with tempfile.NamedTemporaryFile('w',dir=SITE.parent,delete=False) as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
        os.fchmod(f.fileno(), SITE.stat().st_mode & 0o777)
        os.fchown(f.fileno(), SITE.stat().st_uid, SITE.stat().st_gid)
    os.replace(f.name,SITE)


def reload_nginx():
    subprocess.run(['nginx','-t'],check=True)
    subprocess.run(['systemctl','reload','nginx'],check=True)
    time.sleep(1)


def main():
    if os.geteuid()!=0 or SITE.is_symlink() or not SITE.is_file():
        raise RuntimeError('Expected root and the Studio vhost')
    probe('/mcp','tools/list',False)
    protect()
    original=SITE.read_text()
    candidate=patch(original)
    changed=candidate!=original
    if changed:
        backup=Path('/root')/('studio-mcp-'+str(time.time_ns())+'.conf.bak')
        shutil.copy2(SITE,backup)
        print('Backup',backup)
    try:
        if changed:
            swap(candidate)
            reload_nginx()
        probe('/mcp','initialize')
        probe('/mcp','tools/list')
        protect()
    except BaseException:
        if changed:
            swap(original)
            reload_nginx()
            print('Studio vhost restored')
        raise
    print('MCP HTTPS READY: 3 public tools, private routes 401')


if __name__=='__main__':
    main()
