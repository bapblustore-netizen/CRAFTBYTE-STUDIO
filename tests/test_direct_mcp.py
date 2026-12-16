import os, sys, json, tempfile, unittest, uuid
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

TMP=tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR']=TMP.name
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
from tools.mcp import patch as nginx_patch


class TestDirectMCP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        cls.client=TestClient(server.app)

    def rpc(self,method='tools/list',params=None,token=None,**headers):
        if token:
            headers['Authorization']='Bearer '+token
        return self.client.post('/mcp',json={'jsonrpc':'2.0','method':method,'id':0,'params':params or {}},headers=headers)

    def call(self,tool,token=None,**kwargs):
        return self.rpc('tools/call',{'name':tool,'arguments':kwargs},token).json()

    def grant(self,scope):
        return self.client.post('/api/mcp-access',json={'scope':scope},
            headers={'Origin':'http://testserver','X-Craftbyte-Admin':'mcp'}).json()['token']

    def test_templates(self):
        self.assertEqual(self.rpc('initialize').json()['result']['serverInfo']['name'],'craftbyte-studio-vps')
        self.assertEqual(self.rpc('server/discover').json()['id'],0)
        self.assertEqual(self.client.post('/mcp',json={'jsonrpc':'2.0','method':'notifications/initialized'}).status_code,202)
        self.assertEqual(self.client.get('/mcp').status_code,405)
        self.assertEqual(self.client.get('/mcp',headers={'Accept':'text/html'}).status_code,200)
        with patch.object(server,'connection',side_effect=AssertionError('No private storage')):
            self.assertEqual(len(self.rpc().json()['result']['tools']),3)
            self.assertIn('error',self.call('list_projects'))
            self.assertIn('error',self.call('create_music_draft'))
            self.assertIn('error',self.call('save_project_script'))
            self.assertIn('error',self.call('publish'))
            data=lambda tool,**kw: json.loads(self.call(tool,**kw)['result']['content'][0]['text'])
            opts=data('list_sales_templates')
            self.assertEqual(len(opts),18)
            for opt in opts:
                for seconds in [15,30,60]:
                    plan=data('prepare_sales_video',angle=opt['angle'],name='Loa',seconds=seconds)
                    self.assertEqual(sum(s['duration'] for s in plan['scenes']),seconds)
            self.assertEqual(data('prepare_music')['fields']['Ngôn ngữ'],'Không lời')
            self.assertTrue(self.call('prepare_music',seconds=1)['result']['isError'])

    def test_boundary(self):
        self.assertEqual(self.rpc(Origin='https://muse.ai').status_code,200)
        self.assertEqual(self.rpc(Origin='https://chatgpt.com').status_code,200)
        self.assertEqual(self.rpc(Origin='https://bad.example').status_code,403)
        self.assertEqual(self.rpc(Host='bad.example').status_code,403)
        self.assertEqual(self.rpc(token='bad').status_code,401)
        self.assertEqual(len(self.rpc(Authorization='Basic ignored').json()['result']['tools']),3)
        self.assertEqual(self.client.post('/api/mcp-access',json={'scope':'edit'}).status_code,403)
        self.assertEqual(self.client.post('/mcp?token=bad',json={}).status_code,400)
        self.assertEqual(self.client.post('/mcp',json={'data':'a'*66000}).status_code,413)
        self.assertEqual(self.client.post('/api/projects',json={},headers={'Origin':'https://muse.ai'}).status_code,403)

    def test_scoped_access(self):
        read=self.grant('read')
        edit=self.grant('edit')
        self.assertEqual(len(self.rpc(token=read).json()['result']['tools']),9)
        self.assertEqual(len(self.rpc(token=edit).json()['result']['tools']),13)
        self.assertIn('error',self.call('create_music_draft',read))
        data=lambda tool,key,**kw: json.loads(self.call(tool,key,**kw)['result']['content'][0]['text'])
        with patch('music_cloud.render_music',side_effect=AssertionError('No provider')):
            args={'title':'Nhạc thử','request_id':str(uuid.uuid4())}
            music=data('create_music_draft',edit,**args)
            self.assertEqual(music,data('create_music_draft',edit,**args))
            self.assertFalse(music['rendered'])
            self.assertEqual(data('get_project',read,id=music['project_id'])['project']['studio'],'music')
            self.assertTrue(self.call('create_music_draft',edit,**dict(args,title='Đổi'))['result']['isError'])
        pid=str(uuid.uuid4())
        saved=server.save_project(server.Project(id=pid,title='Test',studio='product'))
        changes={'project_id':pid,'expected_revision':saved['revision'],'scenes':[{'title':'A','text':'Lời mẫu','duration':4,'image_id':''}]}
        self.assertIn('error',self.call('save_project_script',read,**changes))
        self.assertIn('revision',data('save_project_script',edit,**changes))
        self.assertTrue(self.call('save_project_script',edit,**changes)['result']['isError'])
        with patch('studio_mcp.time.time',return_value=9999999999):
            self.assertEqual(self.rpc(token=edit).status_code,401)
        self.assertEqual(self.client.post('/api/mcp-access/revoke',json={},headers={'Origin':'http://testserver','X-Craftbyte-Admin':'mcp'}).status_code,200)
        self.assertEqual(self.rpc(token=read).status_code,401)

    def test_proxy_config(self):
        conf='server {\n    listen 443 ssl;\n    server_name studio.craftbyte.asia;\n    auth_basic "Craftbyte Studio";\n    auth_basic_user_file test;\n    location / {\n        proxy_pass http://127.0.0.1:18086;\n    }\n}'
        new=nginx_patch(conf)
        self.assertEqual(new,nginx_patch(new))
        self.assertIn('location = /mcp {',new)
        self.assertEqual(new.count('auth_basic off;'),1)
        with self.assertRaises(RuntimeError):
            nginx_patch(conf.replace('listen 443','listen 80'))
