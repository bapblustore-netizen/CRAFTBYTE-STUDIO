"""Install a fixed, private Story runtime as the Studio account. No sudo or install hooks."""
import base64
import hashlib
import json
import os
import platform
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path
from urllib.request import urlopen

PIN = 'ed9397ac0e5b65c9c1f586845cf77d11e664e83c'
NODE = '22.14.0'
CANVAS = '0.1.80'
ROOT = Path(__file__).resolve().parents[1]


def runtime(data):
    return data / 'explainer' / (PIN[:12] + '-1')


def get(url, target=None):
    with urlopen(url, timeout=80) as response:
        if target is None:
            return response.read(2**20)
        with target.open('wb') as fh:
            shutil.copyfileobj(response, fh)


def npm_extract(folder, name, version, wanted=None, expected=None):
    # Only exact versions from the npm registry. Never run dependency lifecycle scripts.
    base = 'https://registry.npmjs.org/' + name
    meta = json.loads(get(base + '/' + version))
    if meta['version'] != version or meta['name'] != name:
        raise ValueError('package')
    tar = folder.parent / ('pkg-' + name.split('/')[-1] + '.tgz')
    get(base + '/-/' + name.split('/')[-1] + '-' + version + '.tgz', tar)
    digest = hashlib.sha512()
    with tar.open('rb') as f:
        for chunk in iter(lambda: f.read(2**20), b''):
            digest.update(chunk)
    if 'sha512-' + base64.b64encode(digest.digest()).decode() != (expected or meta['dist']['integrity']):
        raise ValueError('digest')
    with tarfile.open(tar, 'r:gz') as stream:
        for member in stream:
            rel = Path(member.name)
            if not member.isfile() or not member.name.startswith('package/') or '..' in rel.parts:
                continue
            rel = rel.relative_to('package')
            if wanted and str(rel) != wanted:
                continue
            dest = folder / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            with stream.extractfile(member) as src, dest.open('wb') as dst:
                shutil.copyfileobj(src, dst)
            if member.mode & 0o111:
                dest.chmod(0o755)
    tar.unlink()


def setup(data, progress):
    target = runtime(data)
    if (target / 'ready.json').is_file():
        return
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        raise ValueError('Cần Linux x86_64 cho trình cài máy chủ.')
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        tmp = Path(work)
        pkg = tmp / 'engine'
        pkg.mkdir()
        env = dict(PATH='/usr/local/bin:/usr/bin:/bin', HOME=work, LANG='C.UTF-8', GIT_TERMINAL_PROMPT='0')
        progress('Đang tải Explainer Video và 132 mẫu')
        def git(*args):
            return subprocess.check_output(['git', *args], cwd=pkg, env=env, stderr=subprocess.PIPE, timeout=180)
        git('init', '-q')
        git('fetch', '--depth=1', '--no-tags', 'https://github.com/doorlessai/explainer-video.git', PIN)
        if git('rev-parse','FETCH_HEAD').decode().strip() != PIN:
            raise ValueError('commit')
        git('checkout', '-q', '--detach', PIN)
        shutil.rmtree(pkg / '.git')
        if len(list(pkg.glob('styles/*/demo/index.html'))) != 132:
            raise ValueError('catalog')
        progress('Đang cài Node và thư viện đồ họa cục bộ')
        npm_extract(pkg, 'node-linux-x64', NODE, 'bin/node')
        mods = pkg / 'node_modules'
        mods.mkdir(exist_ok=True)
        locked = json.loads((pkg / 'package-lock.json').read_text())['packages']
        for name in ['three','playwright-core']:
            spec = locked['node_modules/'+name]
            npm_extract(mods/name, name, spec['version'], expected=spec['integrity'])
        (mods/'@napi-rs').mkdir(exist_ok=True)
        for name in ['@napi-rs/canvas','@napi-rs/canvas-linux-x64-gnu']:
            npm_extract(mods/name, name, CANVAS)
        progress('Đang kiểm tra xuất ảnh trên VPS')
        test = tmp / 'probe'
        test.mkdir()
        example = {'brand':'Craftbyte', 'title':'Kiểm tra', 'style':'illustrated-civilization-story',
                   'ratio':'4:5','cards':[{'heading':'Giấc mơ Ai Cập','text':'Dấu vết văn minh','art':'stars'}]}
        run_engine(pkg, test, example)
        if not (test/'01.jpg').is_file():
            raise RuntimeError('render')
        (pkg/'ready.json').write_text(json.dumps({'pin':PIN, 'templates':132}))
        pkg.rename(target)


def run_engine(pkg, out, story):
    node = pkg / 'bin/node'
    modules = str(pkg/'node_modules')
    process = subprocess.run([str(node),str(ROOT/'tools/story_render.cjs'),str(out)],
        cwd=ROOT, env=dict(PATH='/usr/bin:/bin',HOME=str(out),LANG='C.UTF-8',NODE_PATH=modules,
                          RAYON_NUM_THREADS='2',UV_THREADPOOL_SIZE='2'),
        input=json.dumps(story).encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=65)
    if process.returncode:
        raise RuntimeError('renderer ' + process.stderr.decode(errors='replace')[-350:])
