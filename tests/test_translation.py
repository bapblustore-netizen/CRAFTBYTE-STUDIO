import io
import json
import os
import sys
import tempfile
import time
import unittest
import uuid
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
TMP = tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR'] = str(Path(TMP.name) / 'data')
import server
import translation
from media import ff, probe


class VideoTranslationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(server.app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        TMP.cleanup()

    def test_four_languages_preserve_timing_render_and_reuse_translation(self):
        fixtures = [('eng','en','Hello'), ('zho','zh','你好'), ('kor','ko','안녕하세요'), ('jpn','ja','こんにちは')]
        for tag, language, greeting in fixtures:
            with self.subTest(language=language):
                sub = Path(TMP.name) / 'line.srt'
                sub.write_text(f'1\n00:00:00,250 --> 00:00:01,750\n{greeting}\n', encoding='utf8')
                video = sub.with_suffix('.mp4')
                ff('-f','lavfi','-i','color=c=blue:s=320x180:d=2','-i',sub,
                   '-map','0:v:0','-map','1:s:0','-metadata:s:s:0','language='+tag,
                   '-c:v','libx264','-threads','2','-c:s','mov_text',video)
                asset = self.client.post('/api/assets', files={'file':('lesson.mp4',video.read_bytes(),'video/mp4')}).json()
                project = dict(id=str(uuid.uuid4()), studio='translate', title='Bài học', video_id=asset['id'],
                               fields={'language':'auto','translator':'ollama'})
                self.assertEqual(self.client.post('/api/projects',json=project).status_code,200)
                def reply(url, **options):
                    self.assertEqual(url, 'http://127.0.0.1:11434/api/chat')
                    messages = options['json']['messages']
                    self.assertIn(translation.NAMES[language],messages[0]['content'])
                    self.assertEqual(json.loads(messages[1]['content'])['lines'][0]['text'], greeting)
                    return httpx.Response(200, request=httpx.Request('POST',url), json={
                        'message':{'content':json.dumps({'lines':[{'id':1,'vi':'Xin chào!'}]})}})
                with patch.object(translation.httpx,'post',side_effect=reply) as rpc:
                    for attempt in range(2):
                        job = self.client.post('/api/jobs',json={'project_id':project['id']}).json()
                        until = time.monotonic()+20
                        while time.monotonic() < until:
                            result = server.get('jobs',job['id'])
                            if result['status'] in {'done','failed'}: break
                            time.sleep(.05)
                        self.assertEqual(result['status'],'done',result['message'])
                        with zipfile.ZipFile(io.BytesIO(self.client.get('/api/jobs/'+job['id']+'/package').content)) as z:
                            self.assertIn('00:00:00,250 --> 00:00:01,750', z.read('subtitles.srt').decode())
                            self.assertIn('Xin chào!',z.read('subtitles.srt').decode())
                            self.assertIn(greeting,z.read('source.srt').decode())
                        output = server.DATA/'outputs'/job['id']/'translated.mp4'
                        self.assertEqual(probe(output)['streams'][0]['codec_name'],'h264')
                        def frame(at):
                            return ff('-ss',at,'-i',output,'-vframes','1','-f','rawvideo','-pix_fmt','gray','pipe:1')
                        self.assertGreater(max(frame('1.0')), max(frame('0.0'))+30)
                    self.assertEqual(rpc.call_count,1)

    def test_fallback_and_explicit_language(self):
        sample = SimpleNamespace(text=' Thank you ',start=.2,end=2.0)
        fake = Mock()
        fake.WhisperModel.return_value.transcribe.return_value = (iter([sample]), SimpleNamespace(language='en'))
        with patch.dict(sys.modules, faster_whisper=fake):
            lang, rows = translation.read_dialogue(Path('voice.mp4'), {
                'format':{'duration':'1.5'},'streams':[{'codec_type':'audio','codec_name':'aac'}]}, 'en', lambda *args:None)
        self.assertEqual(lang,'en')
        self.assertEqual(rows,[{'start':.2,'end':1.5,'text':'Thank you'}])
        self.assertEqual(fake.WhisperModel.return_value.transcribe.call_args.kwargs['language'],'en')

    def test_gemini_uses_shared_key_and_preserves_segment_order(self):
        with patch.dict(os.environ, GEMINI_API_KEY='fixture', GEMINI_TEXT_MODEL='test-model'):
            self.assertEqual(translation.settings({'translator':'gemini'}), ('auto','gemini','test-model'))
            rows = [{'id':1,'text':'Hello'}, {'id':2,'text':'Thank you'}]
            result = {'lines':[{'id':2,'vi':'Cảm ơn'}, {'id':1,'vi':'Xin chào'}]}
            payload = {'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':json.dumps(result)}]}}]}
            with patch.object(httpx,'post',return_value=SimpleNamespace(status_code=200,json=lambda:payload)) as send:
                self.assertEqual(translation.translate_batch('gemini','test-model','en',rows,[]), ['Xin chào','Cảm ơn'])
                self.assertEqual(send.call_args.kwargs['headers']['x-goog-api-key'],'fixture')
                self.assertEqual(json.loads(send.call_args.kwargs['json']['contents'][0]['parts'][0]['text'])['lines'], rows)
            with patch.dict(os.environ, GEMINI_API_KEY=''):
                with self.assertRaisesRegex(ValueError,'Cài đặt'):
                    translation.settings({'translator':'gemini'})
            self.assertEqual(translation.settings({})[1], 'ollama')

    def test_openai_invalid_alignment_fails(self):
        response = Mock()
        response.json.return_value = {'choices':[{'message':{'content':'{"lines":[{"id":2,"vi":"Có"}]}'}}]}
        with patch.dict(os.environ, OPENAI_API_KEY='test'), patch.object(translation.httpx,'post',return_value=response):
            with self.assertRaisesRegex(ValueError, 'thiếu dòng'):
                translation.translate_batch('openai','test','zh',[{'id':1,'text':'是'}],[])

    def test_voice_mixes_with_original_and_respects_video_length(self):
        work = Path(TMP.name)
        src = work/'with-audio.mp4'
        ff('-f','lavfi','-i','color=s=320x180:d=3','-f','lavfi','-i','sine=frequency=330:duration=3',
           '-c:v','libx264','-threads','2','-c:a','aac',src)
        async def tone(text,voice,file):
            ff('-f','lavfi','-i','sine=frequency=880:duration=1.4',file)
        out = work/'voice-result'
        out.mkdir()
        with patch.object(translation,'speak',side_effect=tone), patch.object(translation,'read_dialogue',return_value=(
                'en',[{'start':1.0,'end':2.0,'text':'Hi'}])), patch.object(translation,'translate_batch',return_value=['Xin chào']):
            translation.render_translation({'fields':{},'voice':'vi-VN-HoaiMyNeural'},src,out,work/'voice-cache',lambda *args:None)
        media = probe(out/'translated.mp4')
        self.assertEqual({s['codec_type'] for s in media['streams']},{'video','audio'})
        self.assertAlmostEqual(float(media['format']['duration']),3.,delta=.1)

    @unittest.skipUnless(__import__('shutil').which('tesseract'), 'Tesseract chưa cài')
    def test_reads_burned_english_on_silent_video(self):
        from subtitle_ocr import read_burned_subs
        from PIL import Image, ImageDraw
        from media import font
        work = Path(TMP.name)
        img = Image.new('RGB',(640,360),'white')
        ImageDraw.Draw(img).text((120,280),'Hello world',font=font(42,True),fill='black')
        img.save(work/'card.png')
        src = work/'silent.mp4'
        ff('-loop','1','-i',work/'card.png','-t','2','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',src)
        code, rows = read_burned_subs(src,2,'en',lambda *args:None)
        self.assertEqual(code,'en')
        self.assertEqual(rows,[{'text':'Hello world','start':0.,'end':2.}])
