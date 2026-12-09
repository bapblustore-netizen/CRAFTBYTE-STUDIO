"""Muse web briefs and returned MP4s do not invoke the separate paid API path."""
import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient

TMP = tempfile.TemporaryDirectory(prefix='craftbyte-muse-web-')
os.environ['CRAFTBYTE_DATA_DIR'] = TMP.name
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class MuseHandoffTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        cls.client = TestClient(server.app)
        cls.clip = (server.ROOT/'examples/affiliate-demo.mp4').read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        TMP.cleanup()

    def project(self, **extra):
        result = dict(id=str(uuid.uuid4()), root_id=str(uuid.uuid4()), studio='muse',
                      title='bapblustore · Góc bếp đời thường', voice='none',
                      fields={'Tên ý tưởng': 'bapblustore · Góc bếp đời thường',
                              'Ý tưởng hình ảnh': 'Ghi chú từ phiên bản cũ phải được giữ.',
                              'Prompt Muse': 'One continuous real-motion product shot; Vietnamese audio requested.',
                              'Lời thoại': 'Xem chi tiết tại Bap Blu Store.',
                              'Bối cảnh đời thường': 'Góc bếp gia đình, ánh sáng ban ngày.',
                              'URL dự án Muse': 'https://muse.ai/',
                              'Ghi chú lần thử': 'Chưa tạo clip.',
                              'Link affiliate': 'https://s.shopee.vn/fixture'},
                      scenes=[{'title':'Cảnh cũ', 'text':'NỘI BỘ: kiểm tra chuyển động.', 'duration':8, 'image_id':''}],
                      product_data={'item_id':'2', 'shop_id':'1'})
        result.update(extra)
        return result

    def upload(self, name='muse.mp4'):
        response = self.client.post('/api/assets', files={'file': (name, self.clip, 'video/mp4')})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_brief_save_preserves_source_without_calling_any_renderer(self):
        project = self.project()
        before = server.all_rows('jobs')
        with patch.object(server.POOL, 'submit') as submit:
            response = self.client.post('/api/projects', json=project)
            self.assertEqual(response.status_code, 200, response.text)
            for key in ('fields','root_id','scenes','product_data'):
                self.assertEqual(response.json()[key], project[key])
            self.assertEqual(self.client.post('/api/jobs', json={'project_id':project['id']}).status_code, 400)
            submit.assert_not_called()
        self.assertEqual(server.all_rows('jobs'), before)

    def test_returned_mp4_has_provenance_and_safe_caption_without_modifying_bytes(self):
        asset = self.upload()
        project = self.project(video_id=asset['id'])
        response = self.client.post('/api/projects', json=project)
        self.assertEqual(response.status_code, 200, response.text)
        returned = server.get('assets', asset['id'])
        self.assertEqual(returned['project_id'], project['id'])
        self.assertEqual(returned['root_id'], project['root_id'])
        self.assertTrue(returned['ai_generated'])
        self.assertEqual(returned['caption_studio'], 'muse')
        self.assertEqual(returned['caption_body'], project['title'])
        self.assertNotIn('NỘI BỘ', returned['caption_body'])
        self.assertIn(project['fields']['Link affiliate'], returned['caption_footer'])
        self.assertEqual(server.asset_path(asset['id'], 'video').read_bytes(), self.clip)

    def test_url_boundary(self):
        for url in ('', 'https://muse.ai', 'https://muse.ai/', 'https://muse.ai/chat/example'):
            project = self.project()
            project['fields']['URL dự án Muse'] = url
            self.assertEqual(self.client.post('/api/projects', json=project).status_code, 200, url)
        for url in ('http://muse.ai/', 'https://muse.ai.evil.test/', 'https://user:pass@muse.ai/',
                    'https://muse.ai:444/', 'https://muse.ai/?token=private', 'https://muse.ai/#token',
                    'javascript:alert(1)', 'https://muse.ai/path with spaces'):
            project = self.project()
            project['fields']['URL dự án Muse'] = url
            self.assertEqual(self.client.post('/api/projects', json=project).status_code, 400, url)

    def test_returned_media_must_be_real_available_mp4(self):
        missing = str(uuid.uuid4())
        self.assertEqual(self.client.post('/api/projects', json=self.project(video_id=missing)).status_code, 400)
        webm = self.upload('muse.webm')
        self.assertEqual(self.client.post('/api/projects', json=self.project(video_id=webm['id'])).status_code, 400)
        gone = self.upload()
        server.asset_path(gone['id'], 'video').unlink()
        self.assertEqual(self.client.post('/api/projects', json=self.project(video_id=gone['id'])).status_code, 400)

    def test_publication_flag_and_mutation_boundary(self):
        self.assertTrue(server.project_ai_generated(self.project()))
        for headers in ({'host':'evil.example'}, {'origin':'https://evil.example'}):
            self.assertEqual(self.client.post('/api/projects', json=self.project(), headers=headers).status_code, 403)


if __name__ == '__main__':
    unittest.main(verbosity=2)
