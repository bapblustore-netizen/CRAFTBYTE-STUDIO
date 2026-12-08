"""Run separately from test_studio.py: each process owns a temporary local server."""
import io,json,os,sys,tempfile,unittest,uuid
from pathlib import Path
from unittest.mock import patch,MagicMock
TMP=tempfile.TemporaryDirectory(prefix='craftbyte-connectors-')
os.environ['CRAFTBYTE_DATA_DIR']=str(Path(TMP.name)/'data')
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
from automation import stamp
from datetime import timedelta
from integrations import ProviderError,openai_script,FacebookAPI
from fastapi.testclient import TestClient
from PIL import Image

class ConnectorTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.client=TestClient(server.app);cls.client.__enter__();server.AUTOMATION.stop.set()
  im=io.BytesIO();Image.new('RGB',(30,40),'red').save(im,'PNG');cls.img=im.getvalue()
 @classmethod
 def tearDownClass(cls):cls.client.__exit__(None,None,None);TMP.cleanup()
 def setUp(self):
  with server.connection() as c:
   for table in ['muse_accounts','muse_jobs','publish_jobs','imports']:c.execute(f'DELETE FROM {table}')
 def project(self):
  p={'id':str(uuid.uuid4()),'studio':'product','title':'Sản phẩm','fields':{'Tên sản phẩm':'Test'},'scenes':[{'title':'Cảnh','text':'Đã kiểm chứng','duration':5}]}
  self.assertEqual(self.client.post('/api/projects',json=p).status_code,200);return p
 def account(self,email):
  r=self.client.post('/api/muse/accounts',json={'label':email,'email':email});self.assertEqual(r.status_code,200);return r.json()
 def job(self,a,**kw):
  j={'id':str(uuid.uuid4()),'project_id':self.project()['id'],'title':'T','status':'queued','account_id':a['id'],'rotate':True,'prompt':'video','refs':[],**kw};server.put('muse_jobs',j);return j
 def test_bridge_requires_pairing_and_blocks_arbitrary_origins(self):
  origin='chrome-extension://'+'a'*32
  self.assertEqual(self.client.post('/api/extension/import',headers={'origin':origin}).status_code,403)
  self.assertEqual(self.client.post('/api/extension/pairing',headers={'origin':origin}).status_code,403)
  token=self.client.post('/api/extension/pairing').json()['token']
  self.assertEqual(self.client.post('/api/extension/import',headers={'origin':'https://evil.test','X-Craftbyte-Key':token}).status_code,403)
  self.assertEqual(self.client.options('/api/extension/import',headers={'origin':origin}).headers['access-control-allow-origin'],origin)
 def test_import_idempotent_and_per_scene_images(self):
  token=self.client.post('/api/extension/pairing').json()['token'];headers={'origin':'chrome-extension://'+'a'*32,'X-Craftbyte-Key':token}
  meta={'import_id':str(uuid.uuid4()),'url':'https://shopee.vn/a-i.1.2','title':'Sản phẩm','affiliate_url':'https://shope.ee/example'}
  args={'headers':headers,'data':{'metadata':json.dumps(meta)},'files':[('images',('a.png',self.img,'image/png')),('images',('b.png',self.img,'image/png'))]}
  a=self.client.post('/api/extension/import',**args);self.assertEqual(a.status_code,200,a.text);b=self.client.post('/api/extension/import',**args)
  self.assertEqual(a.json()['id'],b.json()['id']);self.assertEqual(len(a.json()['scenes']),2);self.assertTrue(all(s['image_id'] for s in a.json()['scenes']))
  self.client.post('/api/extension/revoke');self.assertEqual(self.client.post('/api/extension/import',**args).status_code,403)
 def test_unknown_provider_no_silent_fallback(self):
  p=self.project()
  with patch.dict(os.environ,{'OPENAI_API_KEY':'','OPENAI_TEXT_MODEL':''}),patch('server.gemini') as gemini:
   self.assertEqual(self.client.post('/api/script',json={'project_id':p['id']}).status_code,400);gemini.assert_not_called()
 def test_openai_schema_and_refusal(self):
  response=MagicMock(status_code=200);response.json.return_value={'status':'completed','output':[{'content':[{'type':'output_text','text':'{"scenes":[]}'}]}]}
  with patch.dict(os.environ,{'OPENAI_API_KEY':'test','OPENAI_TEXT_MODEL':'configured-model'}),patch('integrations.httpx.post',return_value=response) as post:
   self.assertEqual(openai_script('prompt'),{'scenes':[]});self.assertFalse(post.call_args.kwargs['json']['store']);self.assertEqual(post.call_args.kwargs['json']['text']['format']['type'],'json_schema')
   response.json.return_value={'status':'completed','output':[{'content':[{'type':'refusal'}]}]}
   with self.assertRaises(ValueError):openai_script('prompt')
 def test_quota_rotates_only_definitive_rejection(self):
  a=self.account('one@example.com');b=self.account('two@example.com');j=self.job(a)
  with patch('automation.MuseAPI') as provider:
   provider.return_value.submit.side_effect=[ProviderError('quota',429,(stamp()+timedelta(hours=1)).isoformat()),{'jobid':'job-two'}]
   server.AUTOMATION.muse_step(j);self.assertEqual(j['status'],'queued');server.AUTOMATION.muse_step(j)
   self.assertEqual(j['status'],'polling');self.assertEqual(j['account'],b['id']);self.assertEqual(j['provider_job_id'],'job-two');self.assertEqual(len(j['attempts']),1)
 def test_ambiguous_submit_never_resubmits(self):
  a=self.account('one@example.com');j=self.job(a)
  with patch('automation.MuseAPI') as provider:
   provider.return_value.submit.side_effect=ProviderError('timeout',uncertain=True)
   server.AUTOMATION.muse_step(j);self.assertEqual(j['status'],'needs_review');server.AUTOMATION.tick();self.assertEqual(provider.return_value.submit.call_count,1)
 def test_download_retries_without_regeneration(self):
  a=self.account('one@example.com');j=self.job(a,status='polling',provider_job_id='remote')
  with patch('automation.MuseAPI') as provider:
   provider.return_value.poll.return_value={'status':'completed','result':{'assets':[{'type':'video','assetId':'asset'}]}}
   server.AUTOMATION.muse_step(j);self.assertEqual(j['status'],'downloading')
   provider.return_value.download.side_effect=ProviderError('temporary',503)
   server.AUTOMATION.muse_step(j);self.assertEqual(j['status'],'downloading');self.assertTrue(j['next_at']);provider.return_value.submit.assert_not_called()
   provider.return_value.download.side_effect=None;server.AUTOMATION.muse_step(j);self.assertEqual(j['status'],'done')
 def test_restart_keeps_remote_jobs_but_flags_ambiguous(self):
  a=self.account('one@example.com');one=self.job(a,status='polling',provider_job_id='saved');two=self.job(a,status='submitting')
  server.AUTOMATION.init();self.assertEqual(server.get('muse_jobs',one['id'])['provider_job_id'],'saved');self.assertEqual(server.get('muse_jobs',two['id'])['status'],'needs_review')
 def test_facebook_requires_approval_and_is_idempotent(self):
  p=Path(TMP.name)/'video.mp4';p.write_bytes(b'test')
  with patch('automation.FacebookAPI') as provider,patch.object(server.AUTOMATION,'source_path',return_value=p),patch.object(server.AUTOMATION,'validate_reel'):
   provider.return_value.page='123';body={'id':str(uuid.uuid4()),'source':'local','job_id':str(uuid.uuid4()),'caption':'Reviewed','ai_generated':True}
   first=self.client.post('/api/facebook/drafts',json=body);self.assertEqual(first.status_code,200,first.text);self.client.post('/api/facebook/drafts',json=body);self.assertEqual(len(server.all_rows('publish_jobs')),1)
   server.AUTOMATION.tick();provider.return_value.start.assert_not_called()
   path='/api/facebook/drafts/'+body['id']+'/approve'
   self.assertEqual(self.client.post(path,json={'approved':False,'at':stamp().isoformat()}).status_code,400)
   self.assertEqual(self.client.post(path,json={'approved':True,'at':stamp().isoformat()}).status_code,200)
   self.assertEqual(self.client.post(path,json={'approved':True,'at':stamp().isoformat()}).status_code,409)
 def test_facebook_ambiguous_publish_requires_review(self):
  j={'id':str(uuid.uuid4()),'status':'processing','page_id':'123','video_id':'remote','caption':'C','ai_generated':True,'at':stamp().isoformat()};server.put('publish_jobs',j)
  with patch('automation.FacebookAPI') as provider:
   provider.return_value.page='123';provider.return_value.status.return_value={'status':{'processing_phase':{'status':'complete'}}};provider.return_value.publish.side_effect=ProviderError('timeout',uncertain=True)
   server.AUTOMATION.facebook_step(j);self.assertEqual(j['status'],'needs_review');server.AUTOMATION.tick();self.assertEqual(provider.return_value.publish.call_count,1)
 def test_pipeline_never_confuses_export_with_published(self):
  from pipeline import project_pipeline
  p=self.project();j={'id':'rendered','project_id':p['id'],'status':'done','kind':'video','created':'2026','steps':{'visuals':{'status':'done','detail':'Ảnh có sẵn'}}}
  data=project_pipeline(p,[j],[],[]);self.assertEqual(data['steps'][-1]['status'],'ready');self.assertEqual(data['steps'][3]['status'],'skipped')
  publication={'job_id':'rendered','source':'local','status':'published','message':'Facebook confirmed'}
  self.assertEqual(project_pipeline(p,[j],[],[publication])['steps'][-1]['status'],'done')
 def test_facebook_completed_variant_and_draft_not_published(self):
  j={'id':str(uuid.uuid4()),'status':'processing','page_id':'123','video_id':'remote','caption':'C','ai_generated':True,'at':stamp().isoformat()};server.put('publish_jobs',j)
  with patch('automation.FacebookAPI') as provider:
   provider.return_value.page='123';provider.return_value.status.return_value={'status':{'processing_phase':{'status':'completed'},'publishing_phase':{'status':'completed','publish_status':'draft'}}};provider.return_value.publish.return_value={'success':True}
   server.AUTOMATION.facebook_step(j);self.assertEqual(j['status'],'publishing');provider.return_value.publish.assert_called_once()
   provider.return_value.status.return_value={'status':{'publishing_phase':{'status':'completed','publish_status':'published'}}};server.AUTOMATION.facebook_step(j);self.assertEqual(j['status'],'published')
 def test_facebook_upload_host_allowlist(self):
  with patch.dict(os.environ,{'FACEBOOK_PAGE_ID':'123','FACEBOOK_PAGE_ACCESS_TOKEN':'secret'}):
   with self.assertRaises(ValueError):FacebookAPI().upload('https://evil.test/upload',Path('/fake'))

if __name__=='__main__':unittest.main(verbosity=2)
