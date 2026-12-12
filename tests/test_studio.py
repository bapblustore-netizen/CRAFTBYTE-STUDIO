import io,json,os,subprocess,sys,tempfile,time,unittest,uuid,zipfile
from pathlib import Path
from unittest.mock import patch
TMP=tempfile.TemporaryDirectory(prefix='craftbyte-test-')
os.environ['CRAFTBYTE_DATA_DIR']=str(Path(TMP.name)/'data')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from PIL import Image
import server
from media import probe
class IntegrationTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.client=TestClient(server.app);cls.client.__enter__();cls.tmp=Path(TMP.name)
  subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','sine=frequency=440:duration=3','-c:a','pcm_s16le',str(cls.tmp/'audio.wav')],check=True)
  subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=blue:s=320x240:d=3','-i',str(cls.tmp/'audio.wav'),'-c:v','libx264','-threads','2','-c:a','aac','-shortest',str(cls.tmp/'source.mp4')],check=True)
  cls.audio=cls.upload('audio.wav','audio/wav');cls.video=cls.upload('source.mp4','video/mp4')
  Image.new('RGB',(500,500),'#776633').save(cls.tmp/'product.png');cls.picture=cls.upload('product.png','image/png')
 @classmethod
 def tearDownClass(cls):
  cls.client.__exit__(None,None,None);TMP.cleanup()
 @classmethod
 def upload(cls,name,mime):
  r=cls.client.post('/api/assets',files={'file':(name,(cls.tmp/name).read_bytes(),mime)});assert r.status_code==200,r.text
  return r.json()['id']
 def p(self,studio='product',**extra):
  p=dict(id=str(uuid.uuid4()),studio=studio,title='Kiểm thử tiếng Việt',fields={},ratio='9:16',accent='#f4c85f',brand='craftbyte',scenes=[dict(title='Một ý tưởng',text='Thành phẩm có chữ tiếng Việt.',duration=2)])
  p.update(extra);return p
 def save(self,p):
  r=self.client.post('/api/projects',json=p);self.assertEqual(r.status_code,200,r.text);return r.json()
 def run_job(self,p):
  self.save(p);r=self.client.post('/api/jobs',json={'project_id':p['id']});self.assertEqual(r.status_code,200,r.text);id=r.json()['id'];until=time.monotonic()+60
  while time.monotonic()<until:
   job=server.get('jobs',id)
   if job['status'] not in ['queued','running']:break
   time.sleep(.1)
  self.assertEqual(job['status'],'done',job.get('message'));path=server.DATA/'outputs'/id/Path(job['output']).name;self.assertTrue(path.is_file());return job,path
 def test_music_job_reuses_generated_audio(self):
  import httpx
  from music_cloud import music_input
  fields={'Phong cách':'pop','Ngôn ngữ':'Tiếng Việt','Lời bài hát':'Mưa qua phố','Thời lượng (giây)':'30'}
  project=self.p('music', fields=fields)
  self.assertEqual(music_input({**fields,'Ngôn ngữ':'Không lời'})['lyrics'],'[inst]')
  with self.assertRaises(ValueError):
   music_input({**fields,'Thời lượng (giây)':'181'})
  with patch.dict(os.environ,{'FAL_KEY':''}):
   with self.assertRaisesRegex(ValueError,'fal.ai'):
    server.validate_job(project)
  def provider(request):
   if request.method=='POST':
    self.assertEqual(request.url.host,'fal.run')
    self.assertEqual(request.headers['Authorization'],'Key fixture')
    self.assertEqual(json.loads(request.content)['lyrics'],fields['Lời bài hát'])
    return httpx.Response(200,json={'audio':{'url':'https://fal.media/test.wav'}})
   self.assertNotIn('Authorization',request.headers)
   return httpx.Response(200,content=(self.tmp/'audio.wav').read_bytes())
  client=httpx.Client(transport=httpx.MockTransport(provider))
  with patch.dict(os.environ,{'FAL_KEY':'fixture'}), patch('music_cloud.httpx.Client',return_value=client):
   job,path=self.run_job(project)
  self.assertEqual(job['kind'],'audio')
  asset=self.client.post('/api/linked-assets/jobs/'+job['id']).json()
  self.assertTrue(asset['ai_generated'])
  self.assertEqual(server.asset_path(asset['id'],'audio'),path)
 def test_linked_video_used_as_next_input(self):
  original=self.p()
  job,output=self.run_job(original)
  endpoint='/api/linked-assets/jobs/'+job['id']
  asset=self.client.post(endpoint).json()
  self.assertEqual(self.client.post(endpoint).json()['id'],asset['id'])
  self.assertEqual(server.asset_path(asset['id'],'video'),output)
  child=self.p('clip',root_id=original['id'],video_id=asset['id'],fields={'Bắt đầu (giây)':'0','Kết thúc (giây)':'1'})
  result,_=self.run_job(child)
  self.assertEqual(result['snapshot']['root_id'],original['id'])
  self.assertEqual(server.get('projects',original['id'])['studio'],'product')
 def test_01_all_studio_drafts_persist(self):
  for s in server.CATALOG:
   p=self.p(s);saved=self.save(p);self.assertEqual(saved['studio'],s);self.assertEqual(server.get('projects',p['id'])['title'],p['title'])
 def test_02_validation_rejects_bad_input(self):
  for changes in [{'studio':'unknown'},{'ratio':'9:15'},{'id':'../../anything'},{'accent':'red;command'},{'scenes':[{'text':'x','duration':1000}]}]:self.assertEqual(self.client.post('/api/projects',json=self.p(**changes)).status_code,422)
 def test_03_host_origin_and_storage_boundaries(self):
  self.assertEqual(self.client.get('/api/health',headers={'host':'evil.test'}).status_code,403)
  self.assertEqual(self.client.post('/api/projects',json=self.p(),headers={'origin':'https://evil.test'}).status_code,403)
  self.assertNotEqual(self.client.get('/media/assets/../studio.sqlite3').status_code,200)
 def test_04_fake_image_rejected(self):
  self.assertEqual(self.client.post('/api/assets',files={'file':('bad.png',b'hello','image/png')}).status_code,415)
 def test_04_jfif_image_normalized(self):
  image=io.BytesIO();Image.new('RGB',(64,48),'#776633').save(image,format='JPEG')
  response=self.client.post('/api/assets',files={'file':('product.jfif',image.getvalue(),'image/jpeg')})
  self.assertEqual(response.status_code,200,response.text)
  asset=response.json();path=server.DATA/'assets'/asset['file']
  self.assertEqual(asset['kind'],'image');self.assertEqual(asset['name'],'product.jfif')
  self.assertEqual(path.suffix,'.jpg');self.assertEqual(asset['url'],'/media/assets/'+path.name)
  self.assertFalse(path.with_suffix('.jfif').exists());self.assertEqual(server.get('assets',asset['id']),asset)
  with Image.open(path) as normalized:
   self.assertEqual(normalized.format,'JPEG');self.assertEqual(normalized.size,(64,48));normalized.verify()
  self.assertEqual(self.client.get(asset['url']).headers['content-type'],'image/jpeg')
 def test_04_fake_jfif_rejected_without_persistence(self):
  asset_ids={asset['id'] for asset in server.all_rows('assets')}
  filenames={path.name for path in (server.DATA/'assets').iterdir()}
  response=self.client.post('/api/assets',files={'file':('bad.jfif',b'not a JPEG image','image/jpeg')})
  self.assertEqual(response.status_code,415,response.text)
  self.assertEqual(response.json()['detail'],'File ảnh không hợp lệ.')
  self.assertEqual({asset['id'] for asset in server.all_rows('assets')},asset_ids)
  self.assertEqual({path.name for path in (server.DATA/'assets').iterdir()},filenames)
 def test_05_slideshow_real_mp4_and_package(self):
  j,path=self.run_job(self.p(image_id=self.picture,audio_id=self.audio,fields={'Giá hiển thị':'199.000 đ','Link affiliate':'https://example.com/item'}));info=probe(path);v=next(s for s in info['streams'] if s['codec_type']=='video')
  self.assertEqual((v['width'],v['height']),(720,1280));self.assertEqual(v['codec_name'],'h264');self.assertAlmostEqual(float(info['format']['duration']),2,delta=.2);self.assertTrue(any(s['codec_type']=='audio' for s in info['streams']))
  r=self.client.get(f"/api/jobs/{j['id']}/package");self.assertEqual(r.status_code,200)
  with zipfile.ZipFile(io.BytesIO(r.content)) as z:
   self.assertEqual(set(z.namelist()),{'video.mp4','project.json','caption.txt','subtitles.srt'});self.assertIn('Có liên kết tiếp thị.',z.read('caption.txt').decode());self.assertIn('https://example.com/item',z.read('caption.txt').decode());self.assertIn('00:00:02,000',z.read('subtitles.srt').decode())
 def test_16_per_scene_images_and_stage_events(self):
  Image.new('RGB',(200,300),'red').save(self.tmp/'red.png');Image.new('RGB',(200,300),'blue').save(self.tmp/'blue.png')
  red=self.upload('red.png','image/png');blue=self.upload('blue.png','image/png')
  p=self.p(scenes=[{'title':'Một','text':'Cảnh màu đỏ','duration':2,'image_id':red},{'title':'Hai','text':'Cảnh màu xanh','duration':2,'image_id':blue}])
  j,path=self.run_job(p)
  for at,color in [('0.5','red'),('2.5','blue')]:
   raw=subprocess.run(['ffmpeg','-v','error','-ss',at,'-i',str(path),'-frames:v','1','-vf','crop=20:20:0:0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],capture_output=True,check=True).stdout
   r=sum(raw[0::3])/400;b=sum(raw[2::3])/400
   self.assertGreater(r if color=='red' else b,b if color=='red' else r)
  self.assertEqual(j['steps']['voice']['status'],'skipped');self.assertEqual(j['steps']['visuals']['status'],'done');self.assertEqual(j['steps']['compose']['status'],'done')
  response=self.client.get('/api/projects/'+p['id']+'/pipeline');self.assertEqual(response.status_code,200);self.assertEqual(len(response.json()['steps']),7);self.assertEqual(response.json()['steps'][-1]['status'],'ready')
 def test_06_podcast_waveform(self):
  j,path=self.run_job(self.p('podcast',ratio='16:9',audio_id=self.audio,fields={'Nội dung mô tả':'Podcast kiểm thử'}));info=probe(path);v=next(s for s in info['streams'] if s['codec_type']=='video');self.assertEqual((v['width'],v['height']),(1280,720));self.assertAlmostEqual(float(info['format']['duration']),3,delta=.2)
 def test_07_audio_processing(self):
  j,path=self.run_job(self.p('audio-lab',audio_id=self.audio,fields={'Phụ đề SRT':'1\n00:00:00,000 --> 00:00:02,000\nXin chào\n'}));self.assertEqual(j['kind'],'audio');self.assertEqual(probe(path)['streams'][0]['sample_rate'],'48000')
 def test_08_trim(self):
  j,path=self.run_job(self.p('clip',video_id=self.video,fields={'Bắt đầu (giây)':'0.5','Kết thúc (giây)':'1.5'}));self.assertAlmostEqual(float(probe(path)['format']['duration']),1,delta=.2)
 def test_09_dubbing(self):
  j,path=self.run_job(self.p('dubbing',video_id=self.video,audio_id=self.audio));self.assertAlmostEqual(float(probe(path)['format']['duration']),3,delta=.2);self.assertTrue(any(s['codec_type']=='audio' for s in probe(path)['streams']))
 def test_10_missing_input_and_unimplemented_engine_blocked(self):
  for studio in ['podcast','lipsync']:
   p=self.p(studio);self.save(p);self.assertEqual(self.client.post('/api/jobs',json={'project_id':p['id']}).status_code,400)
 def test_11_schedule_timezone_and_persistence(self):
  item=dict(id=str(uuid.uuid4()),title='Đăng video',at='2026-12-01T10:00:00+07:00',platform='YouTube',project_id='');self.assertEqual(self.client.post('/api/schedules',json=item).status_code,200);self.assertTrue(any(x['id']==item['id'] for x in self.client.get('/api/schedules').json()));item['at']='2026-12-01T10:00:00';self.assertEqual(self.client.post('/api/schedules',json=item).status_code,422)
 def test_12_duplicate_queue_and_immutable_snapshot(self):
  p=self.p();self.save(p)
  with patch.object(server.POOL,'submit'):
   r=self.client.post('/api/jobs',json={'project_id':p['id']});self.assertEqual(r.status_code,200);self.assertEqual(self.client.post('/api/jobs',json={'project_id':p['id']}).status_code,409)
  p['title']='Đã sửa sau khi xếp hàng';self.save(p);j=server.get('jobs',r.json()['id']);self.assertEqual(j['snapshot']['title'],'Kiểm thử tiếng Việt');j['status']='failed';server.put('jobs',j)
 def test_13_restart_marks_interrupted(self):
  j=dict(id=str(uuid.uuid4()),status='running',message='x');server.put('jobs',j);server.init_db();self.assertEqual(server.get('jobs',j['id'])['status'],'interrupted')
 def test_14_script_validation(self):
  p=self.p();self.save(p)
  with patch.object(server,'gemini',return_value=[{'text':json.dumps({'scenes':[{'title':'A','text':'B','duration':5}]})}]):self.assertEqual(self.client.post('/api/script',json={'project_id':p['id'],'provider':'gemini'}).status_code,200)
  with patch.object(server,'gemini',return_value=[{'text':'not json'}]):self.assertEqual(self.client.post('/api/script',json={'project_id':p['id'],'provider':'gemini'}).status_code,400)
 def test_15_empty_scenes_blocked(self):
  p=self.p(scenes=[]);self.save(p);self.assertEqual(self.client.post('/api/jobs',json={'project_id':p['id']}).status_code,400)
if __name__=='__main__':unittest.main(verbosity=2)
