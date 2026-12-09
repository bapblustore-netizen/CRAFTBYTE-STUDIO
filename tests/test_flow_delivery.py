"""Flow import, audio audit and publication use the same safe media defaults."""
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch
import zipfile

from fastapi.testclient import TestClient

TMP = tempfile.TemporaryDirectory(prefix='craftbyte-flow-delivery-')
os.environ['CRAFTBYTE_DATA_DIR'] = TMP.name
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class FlowDeliveryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        cls.client = TestClient(server.app)
        cls.video = (server.ROOT / 'examples/affiliate-demo.mp4').read_bytes()

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        TMP.cleanup()

    def asset(self):
        reply = self.client.post('/api/assets', files={'file': ('flow.mp4', self.video, 'video/mp4')})
        self.assertEqual(reply.status_code, 200, reply.text)
        return reply.json()

    def project(self, asset, studio='flow'):
        return dict(id=str(uuid.uuid4()), studio=studio, title='Bap Blu Store · hộp nhà bếp',
                    fields={'Link affiliate': 'https://s.shopee.vn/fixture',
                            'Bắt đầu (giây)': '0', 'Kết thúc (giây)': '1'},
                    video_id=asset['id'], voice='none',
                    scenes=[dict(title='Ghi chú', text='NỘI BỘ: thử lại góc máy.', duration=8)])

    def save(self, project):
        reply = self.client.post('/api/projects', json=project)
        self.assertEqual(reply.status_code, 200, reply.text)
        return reply.json()

    def test_import_provenance_and_explicit_copy_survive_resave(self):
        asset = self.asset()
        project = self.save(self.project(asset))
        derived = server.get('assets', asset['id'])
        self.assertEqual(derived['caption_origin'], 'project')
        self.assertEqual(derived['caption_body'], project['title'])
        self.assertEqual(derived['caption_title'], project['title'])
        self.assertIn('https://s.shopee.vn/fixture', derived['caption_footer'])
        self.assertNotIn('NỘI BỘ', derived['caption_body'])
        derived.update(caption='Nội dung đã biên tập.', caption_origin='user')
        server.put('assets', derived)
        project['title'] = 'Tên dự án đã đổi'
        self.save(project)
        self.assertEqual(server.get('assets', asset['id'])['caption'], derived['caption'])
        self.assertEqual(server.get('assets', asset['id'])['caption_body'], derived['caption_body'])
        self.assertEqual(server.get('assets', asset['id'])['caption_origin'], 'user')

    def test_legacy_asset_response_uses_job_snapshot_without_storage_changes(self):
        asset = self.asset()
        snapshot = self.save(self.project(asset, 'clip'))
        job_id = str(uuid.uuid4())
        server.put('jobs', dict(id=job_id, status='done', project_id=snapshot['id'], snapshot=snapshot))
        legacy = {**asset, 'output_job': job_id, 'project_id': snapshot['id'],
                  'caption_body': snapshot['title']+'\n'+snapshot['scenes'][0]['text'],
                  'caption_footer': 'https://s.shopee.vn/original\nCó liên kết tiếp thị.'}
        server.put('assets', legacy)
        changed = {**snapshot, 'title': 'Tên khác', 'scenes': [{'text': 'Nội dung khác'}]}
        server.put('projects', changed)
        received = next(a for a in self.client.get('/api/assets').json() if a['id'] == asset['id'])
        self.assertEqual(received['caption_body'], snapshot['title'])
        self.assertEqual(received['caption_footer'], legacy['caption_footer'])
        self.assertEqual(server.get('assets', asset['id']), legacy)

    def test_legacy_raw_flow_caption_refreshes_from_prior_project(self):
        asset = self.asset()
        project = self.save(self.project(asset))
        legacy = server.get('assets', asset['id'])
        for key in ('caption_origin', 'caption_studio', 'caption_title'):
            legacy.pop(key)
        legacy['caption_body'] = project['title']+'\n'+project['scenes'][0]['text']
        server.put('assets', legacy)
        project['title'] = 'Tên mới đã lưu'
        self.save(project)
        refreshed = server.get('assets', asset['id'])
        self.assertEqual(refreshed['caption_body'], project['title'])
        self.assertEqual(refreshed['caption_origin'], 'project')

    def test_audio_route_is_explicit_bounded_and_keeps_source(self):
        asset = self.asset()
        endpoint = '/api/assets/'+asset['id']+'/audio-check'
        with patch('audio_check.check_audio', return_value={'asset_id': asset['id'], 'status': 'signal'}) as audit:
            self.assertIn(self.client.get(endpoint).status_code, (404, 405))
            audit.assert_not_called()
            response = self.client.post(endpoint)
            self.assertEqual(response.status_code, 200, response.text)
            audit.assert_called_once_with(server.asset_path(asset['id'], 'video').resolve(), asset_id=asset['id'])
            self.assertEqual(self.client.post(endpoint, headers={'Origin': 'https://evil.example'}).status_code, 403)
            self.assertEqual(self.client.post(endpoint, headers={'Host': 'evil.example'}).status_code, 403)
            with server.AUDIO_CHECK_SLOT:
                self.assertEqual(self.client.post(endpoint).status_code, 429)
            self.assertEqual(audit.call_count, 1)
        self.assertEqual(server.asset_path(asset['id'], 'video').read_bytes(), self.video)
        self.assertEqual(server.get('assets', asset['id']), asset)
        with patch('audio_check.check_audio', side_effect=RuntimeError('fixture')):
            with self.assertRaises(RuntimeError):
                server.check_asset_audio(uuid.UUID(asset['id']))
        self.assertTrue(server.AUDIO_CHECK_SLOT.acquire(blocking=False))
        server.AUDIO_CHECK_SLOT.release()

    def test_audio_route_rejects_missing_wrong_kind_and_escaped_files(self):
        asset = self.asset()
        endpoint = '/api/assets/'+asset['id']+'/audio-check'
        original = server.asset_path(asset['id'], 'video')
        wrong = {**asset, 'kind': 'image'}
        server.put('assets', wrong)
        self.assertEqual(self.client.post(endpoint).status_code, 415)
        server.put('assets', asset)
        with patch.object(server, 'asset_path', return_value=Path('/etc/passwd')):
            self.assertEqual(self.client.post(endpoint).status_code, 404)
        original.unlink()
        self.assertEqual(self.client.post(endpoint).status_code, 404)
        self.assertEqual(self.client.post('/api/assets/'+str(uuid.uuid4())+'/audio-check').status_code, 404)

    def output(self):
        asset = self.asset()
        snapshot = self.save(self.project(asset, 'clip'))
        job_id = str(uuid.uuid4())
        directory = server.DATA/'outputs'/job_id
        directory.mkdir()
        (directory/'clip.mp4').write_bytes(self.video)
        (directory/'project.json').write_text(json.dumps({'project': snapshot}), encoding='utf8')
        (directory/'caption.txt').write_text('LEGACY INTERNAL NOTES', encoding='utf8')
        with zipfile.ZipFile(directory/'publish-package.zip', 'w') as archive:
            archive.writestr('caption.txt', 'LEGACY INTERNAL NOTES')
        job = dict(id=job_id, status='done', kind='video', title=snapshot['title'],
                   project_id=snapshot['id'], snapshot=snapshot,
                   output='/media/outputs/'+job_id+'/clip.mp4')
        server.put('jobs', job)
        return job, directory

    def test_package_endpoint_corrects_legacy_copy_without_rerender(self):
        job, directory = self.output()
        original = (directory/'publish-package.zip').read_bytes()
        with patch.object(server.POOL, 'submit') as submit:
            reply = self.client.get('/api/jobs/'+job['id']+'/package')
            self.assertEqual(reply.status_code, 200, reply.text[:500])
            submit.assert_not_called()
        with zipfile.ZipFile(io.BytesIO(reply.content)) as archive:
            caption = archive.read('caption.txt').decode()
            self.assertIn(job['title'], caption)
            self.assertIn('https://s.shopee.vn/fixture', caption)
            self.assertIn('Có liên kết tiếp thị.', caption)
            self.assertNotIn('NỘI BỘ', caption)
            self.assertNotIn('LEGACY', caption)
            self.assertEqual(archive.read('clip.mp4'), self.video)
        self.assertEqual((directory/'publish-package.zip').read_bytes(), original)
        self.assertEqual((directory/'caption.txt').read_text(), 'LEGACY INTERNAL NOTES')

    def test_repeated_output_link_preserves_authored_caption(self):
        job, _ = self.output()
        endpoint = '/api/linked-assets/jobs/'+job['id']
        reply = self.client.post(endpoint)
        self.assertEqual(reply.status_code, 200, reply.text)
        asset = reply.json()
        self.assertEqual(asset['caption_origin'], 'project')
        self.assertEqual(asset['caption_body'], job['title'])
        asset.update(caption='Nội dung riêng.', caption_origin='user')
        server.put('assets', asset)
        linked = self.client.post(endpoint).json()
        self.assertEqual(linked['id'], asset['id'])
        self.assertEqual(linked['caption'], 'Nội dung riêng.')
        self.assertEqual(linked['caption_origin'], 'user')

    def test_resaving_draft_preserves_job_asset_snapshot_caption_and_lineage(self):
        job, _ = self.output()
        asset = self.client.post('/api/linked-assets/jobs/'+job['id']).json()
        project = {**job['snapshot'], 'studio':'muse', 'video_id':asset['id'],
                   'title':'Bản nháp Muse đã đổi', 'root_id':str(uuid.uuid4()),
                   'fields':{'Link affiliate':'https://s.shopee.vn/later'}}
        project = self.save(project)
        stored = server.get('assets', asset['id'])
        for key in ('caption_body','caption_footer','caption_title','caption_studio','root_id','project_id','output_job'):
            self.assertEqual(stored[key], asset[key], key)
        self.assertEqual(project['title'], 'Bản nháp Muse đã đổi')
        self.assertEqual(project['fields']['Link affiliate'], 'https://s.shopee.vn/later')


if __name__ == '__main__':
    unittest.main(verbosity=2)
