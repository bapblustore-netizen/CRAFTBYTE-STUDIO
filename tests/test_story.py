import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile
from fastapi.testclient import TestClient
from PIL import Image

TMP=tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR']=TMP.name
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
import story

class Stories(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        cls.c=TestClient(server.app)

    def test_access_and_render(self):
        self.assertEqual(self.c.post('/api/story/engine/install',json={}).status_code,403)
        self.assertEqual(len(self.c.get('/api/story/styles').json()),132)
        self.assertEqual(self.c.get('/api/story/drafts/not-a-key').status_code,404)
        def grant(scope):
            return self.c.post('/api/mcp-access',headers={'Origin':'http://testserver','X-Craftbyte-Admin':'mcp'},json={'scope':scope}).json()['token']
        def call(token,name,fields):
            return self.c.post('/mcp',headers={'Authorization':'Bearer '+token} if token else {},
                json={'method':'tools/call','jsonrpc':'2.0','id':1,'params':{'name':name,'arguments':fields}}).json()
        read=grant('read')
        edit=grant('edit')
        spec={'title':'Đọc tư liệu','cards':[{'heading':'Tấm gương'}]}
        self.assertIn('error',call(None,'get_story',{}))
        self.assertIn('error',call(read,'create_story_draft',spec))
        self.assertIn('error',call(read,'render_story',{}))
        for bad in [{'cards':[]},{'style':'../file'},{'cards':[dict(heading='x',image='file:///invalid')]},{'ratio':'1:1'}]:
            self.assertEqual(self.c.post('/api/story/drafts',json={**spec,**bad}).status_code,422)
        info=self.c.post('/api/story/drafts',json=spec).json()
        self.assertEqual(json.loads(call(edit,'create_story_draft',spec)['result']['content'][0]['text']),info)
        obj={'id':info['id']}
        self.assertFalse(json.loads(call(read,'get_story',obj)['result']['content'][0]['text'])['rendered'])
        self.assertEqual(self.c.get('/api/story/drafts/'+info['id']+'/draft.json').status_code,404)
        engine=story.runtime(server.DATA)
        if not engine.exists():
            self.assertEqual(self.c.post('/api/story/render',json=obj).status_code,409)
        def fake(pkg,out,project):
            Image.new('RGB',(1080,1350)).save(out/'01.jpg')
        with patch('story.run_engine',side_effect=fake) as run, patch.object(story,'runtime',return_value=engine):
            engine.mkdir(parents=True,exist_ok=True)
            (engine/'ready.json').touch()
            data=json.loads(call(edit,'render_story',obj)['result']['content'][0]['text'])
            self.assertEqual(self.c.post('/api/story/render',json=obj).json(),data)
            self.assertEqual(run.call_count,1)
            z=ZipFile(io.BytesIO(self.c.get(data['archive']).content))
            self.assertEqual(z.testzip(),None)
            self.assertIn('01.jpg',z.namelist())
