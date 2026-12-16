import os
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

TEMP = tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR'] = TEMP.name
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
import project_trash as trash


def uid():
    return str(uuid.uuid4())


class Trash(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        server.AUTOMATION.init()
        server.CAMPAIGNS.init()
        cls.c = TestClient(server.app, headers={'Origin':'http://testserver'})

    def setUp(self):
        self.p = self.c.post('/api/projects',json=dict(id=uid(),studio='product',title='Kiểm tra')).json()
        self.key = self.p['id']
        self.url = '/api/projects/'+self.key

    def move(self):
        r = self.c.post(self.url+'/trash',json={'revision':self.p['revision']})
        self.assertEqual(r.status_code,200,r.text)
        return r.json()['purge_at']

    def job(self, status='done', table='jobs'):
        k = uid()
        dest = server.DATA/'outputs'/k
        dest.mkdir()
        (dest/'test.jpg').write_bytes(b'example')
        server.put(table,dict(id=k,status=status,project_id=self.key,snapshot=self.p))
        return dest

    def test_restore_and_retention(self):
        self.assertEqual(self.c.post(self.url+'/trash',json={},headers={'Origin':'https://other.invalid'}).status_code,403)
        self.assertEqual(self.c.post(self.url+'/trash',json={'revision':'0'*64}).status_code,409)
        job = self.job()
        deadline = self.move()
        self.assertEqual(self.move(),deadline)
        self.assertEqual(self.c.post('/api/projects',json=self.p).status_code,409)
        self.assertEqual(self.c.get('/api/mcp-bridge/projects/'+self.key).status_code,404)
        self.assertNotIn(self.key,[p['id'] for p in self.c.get('/api/projects').json()])
        item = next(x for x in self.c.get('/api/project-trash').json() if x['id']==self.key)
        self.assertEqual(deadline-item['deleted_at'],15*86400)
        self.assertNotIn('payload',item)
        trash.sweep(server,deadline-.01)
        with patch('project_trash.time.time',return_value=deadline-.01):
            self.assertEqual(self.c.post(self.url+'/restore',json={}).status_code,200)
        trash.sweep(server,deadline+1)
        self.assertTrue(job.is_dir())
        self.assertIn(self.p,self.c.get('/api/projects').json())

    def test_purge_keeps_assets_and_unrelated_data(self):
        owned = self.job()
        shared = self.job(table='muse_jobs')
        server.put('assets',dict(id=uid(),output_job=shared.name,file='test.jpg'))
        other = self.c.post('/api/projects',json=dict(id=uid(),studio='product',title='Khác')).json()
        server.put('schedules',dict(id=uid(),project_id=self.key))
        server.put('imports',dict(id=uid(),project_id=self.key))
        deadline = self.move()
        server.init_db()
        with patch('project_trash.time.time',return_value=deadline):
            self.assertEqual(self.c.post(self.url+'/restore',json={}).status_code,410)
        with patch('project_trash.shutil.rmtree',side_effect=OSError), self.assertLogs('project_trash','ERROR'):
            trash.sweep(server,deadline)
        with server.connection() as db:
            self.assertTrue(trash.hidden(db,self.key))
        trash.sweep(server,deadline)
        self.assertFalse(owned.exists())
        self.assertTrue((shared/'test.jpg').is_file())
        self.assertIn(other,self.c.get('/api/projects').json())
        with server.connection() as db:
            self.assertFalse(trash.hidden(db,self.key))
            for table in ('jobs','muse_jobs','schedules','imports'):
                self.assertFalse(db.execute(f"SELECT 1 FROM {table} WHERE json_extract(payload,'$.project_id')=?",(self.key,)).fetchone())
        self.assertEqual(self.c.post('/api/projects',json=self.p).status_code,409)

    def test_busy(self):
        job = self.job('running')
        self.assertEqual(self.c.post(self.url+'/trash',json={}).status_code,409)
        server.put('jobs',dict(id=job.name,status='done',project_id=self.key))
        server.put('publish_jobs',dict(id=uid(),source='local',job_id=job.name,status='scheduled'))
        self.assertEqual(self.c.post(self.url+'/trash',json={}).status_code,409)
        self.assertTrue(job.exists())

    def test_story(self):
        content = {'title':'Chuyện cổ','cards':[{'heading':'Giải mộng'}]}
        k = self.c.post('/api/story/drafts',json=content).json()['id']
        url = '/api/projects/'+k
        path = server.DATA/'stories'/k
        from story import PRINT_DIR
        archive = path/PRINT_DIR/'photos.zip'
        archive.parent.mkdir()
        archive.write_bytes(b'example')
        self.assertEqual(self.c.post(url+'/trash',json={}).status_code,200)
        self.assertEqual(self.c.get('/api/story/drafts/'+k+'/photos.zip').status_code,404)
        self.assertEqual(self.c.post('/api/story/drafts',json=content).status_code,409)
        self.assertEqual(self.c.get('/api/story/drafts').json(),[])
        self.assertEqual(self.c.post(url+'/restore',json={}).status_code,200)
        self.assertEqual(self.c.get('/api/story/drafts/'+k).json()['draft']['title'],content['title'])
        deadline = self.c.post(url+'/trash',json={}).json()['purge_at']
        trash.sweep(server,deadline)
        self.assertFalse(path.exists())

    def test_worker_reloads_overdue_after_restart(self):
        self.move()
        with server.connection() as db:
            db.execute('UPDATE project_trash SET purge_at=0 WHERE id=?',(self.key,))
        stop,worker = trash.start(server)
        try:
            for _ in range(100):
                with server.connection() as db:
                    if not trash.hidden(db,self.key):
                        return
                time.sleep(.01)
            self.fail('Overdue project was not purged')
        finally:
            stop.set()
            worker.join(2)
