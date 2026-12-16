"""Package a portable source download. Does not include user data or secrets."""
from pathlib import Path
import shutil
import zipfile
ROOT=Path(__file__).resolve().parent
OUTPUT=ROOT/'dist/craftbyte-studio-source.zip'
# Whitelist the distributable source, rather than relying on a secret scan.
files=['README.md','server.py','project_trash.py','story.py','studio_mcp.py','sales_data.json','mcp.html','music_cloud.py','music_video.py','song.py','ai_settings.py','deployment_gate.py','media.py','audio_check.py','translation.py','voices.py','subtitle_ocr.py','setup-translation.bat','requirements-translation.txt','integrations.py','automation.py','campaigns.py','video_publication.py','publication_package.py','destinations.py','product_input.py','pipeline.py','catalog_builder.py','build.py','start.bat','start.sh','requirements.txt','requirements-voice.txt','.env.example','package.json','.gitignore']
for directory in ['dist/story','docs','tests','examples','tools','extension','web']:
 for path in (ROOT/directory).rglob('*'):
  if path.is_file() and '__pycache__' not in path.parts and path.suffix not in {'.pyc','.zip'}:
   files.append(str(path.relative_to(ROOT)))
for name in ['index.html','web.html','web.css','web-studio.js','style.css','app.js','game.js','linked.js','flow.js','muse-workflow.js','guide.js','ai-settings.js','mcp.js','connections.js','campaigns.js','video-publication.js','translation.js','voices.js','catalog.json','craftbyte-emblem.png','favicon.svg']:
 files.append('dist/'+name)
with zipfile.ZipFile(ROOT/'dist/craftbyte-shopee-extension.zip','w',zipfile.ZIP_DEFLATED) as z:
 for path in (ROOT/'extension').glob('*'):
  if path.is_file():z.write(path,path.name)
shutil.copyfile(ROOT/'examples/affiliate-demo.mp4',ROOT/'dist/affiliate-demo.mp4')
files.extend(['dist/craftbyte-shopee-extension.zip','dist/affiliate-demo.mp4'])
with zipfile.ZipFile(OUTPUT,'w',zipfile.ZIP_DEFLATED) as z:
 for name in files:
  z.write(ROOT/name,'craftbyte-studio/'+name)
with zipfile.ZipFile(OUTPUT) as z:
 assert z.testzip() is None
 assert not any('/storage/' in x or x.endswith('/.env') for x in z.namelist())
shutil.copyfile(ROOT/'examples/affiliate-demo.mp4',ROOT/'dist/affiliate-demo.mp4')
print(f'Packaged {len(files)} files; {OUTPUT.stat().st_size} bytes')
