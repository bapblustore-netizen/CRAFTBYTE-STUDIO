import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
import zipfile
from fastapi.testclient import TestClient

TMP=tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR']=TMP.name
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import server
from music_video import inputs, render
from song import score, DEMO
from media import ff, probe


class MusicVideo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        cls.client=TestClient(server.app)

    def test_public_draft(self):
        result=self.client.post('/mcp',json={'jsonrpc':'2.0','id':1,'method':'tools/call',
             'params':{'name':'prepare_music','arguments':{'sample':True}}}).json()
        data=json.loads(result['result']['content'][0]['text'])
        self.assertEqual(data['fields']['Lời bài hát'],DEMO)
        self.assertEqual(data['fields']['music_mode'],'local')
        self.assertEqual(len(data['scenes']),4)
        self.assertFalse(data['rendered'])

    def test_voice(self):
        self.assertEqual(len(score(DEMO,90,96)[1]),16)
        for bad in [{'Lời bài hát':''},{'bpm':'0'},{'music_mode':'other'},
                    {'Ngôn ngữ':'Tiếng Anh'},{'Lời bài hát':'Em '*50}]:
            with self.assertRaises(ValueError):
                inputs({'fields':{'music_mode':'local',**bad}},None)

    def test_ollama_offline(self):
        with patch('server.httpx.post',side_effect=server.httpx.ConnectError('offline')) as call:
            r=self.client.post('/api/music/lyrics',json={'idea':'Mưa','seconds':60,'style':'Pop'})
            self.assertEqual(r.status_code,503)
            self.assertEqual(call.call_count,1)
            self.assertTrue(call.call_args.args[0].startswith('http://127.0.0.1:11434/'))

    def test_song_no_provider(self):
        p=server.Project(id=uuid.uuid4(),studio='music',title='Nhịp phố',fields={
            'music_mode':'local','Lời bài hát':'Gió đưa mây qua thềm','Thời lượng (giây)':'30'}).model_dump(mode='json')
        with patch('music_cloud.render_music',side_effect=AssertionError('provider')), patch('server.POOL.submit') as call:
            job=server.enqueue_project(p)
            call.assert_called_once()
            server.process_job(job['id'])
        j=server.get('jobs',job['id'])
        self.assertEqual(j['status'],'done',j['message'])
        folder=server.DATA/'outputs'/job['id']
        self.assertEqual(j['kind'],'video')
        self.assertTrue(j['music_audio'].endswith('/song.mp3'))
        with zipfile.ZipFile(folder/'publish-package.zip') as z:
            self.assertTrue({'music.mp4','song.mp3','subtitles.srt'}<=set(z.namelist()))
        info=probe(folder/'music.mp4')
        self.assertEqual({s['codec_name'] for s in info['streams']},{'h264','aac'})
        self.assertAlmostEqual(float(info['format']['duration']),30,delta=.1)

    def test_import_recording(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp)
            Image.new('RGB',(120,240),'red').save(d/'cover.jpg')
            ff('-f','lavfi','-i','sine=frequency=330:duration=6',d/'audio.wav')
            p=dict(title='Bản thu',fields={'music_mode':'track'},ratio='16:9',audio_id='audio.wav',image_id='cover.jpg')
            render(p,d,lambda k,t:d/k,lambda *a:None)
            self.assertFalse((d/'subtitles.srt').exists())
            self.assertAlmostEqual(float(probe(d/'music.mp4')['format']['duration']),6,delta=.1)
