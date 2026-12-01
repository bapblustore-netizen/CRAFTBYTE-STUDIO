import asyncio
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
TMP = tempfile.TemporaryDirectory()
os.environ['CRAFTBYTE_DATA_DIR'] = TMP.name
import server
import media
import voices


class ElevenLabsTests(unittest.TestCase):
    def test_catalog_pages_saved_across_requests_and_kept_on_error(self):
        real_client = httpx.Client
        def page(request):
            self.assertEqual(request.headers['xi-api-key'], 'mock')
            second = 'next_page_token' in request.url.params
            return httpx.Response(200,json={'voices':[{'voice_id': 'VN2' if second else 'VN1',
                'name':'B' if second else 'A', 'preview_url':'https://example.org/sample.mp3'}],
                'has_more':not second,'next_page_token':None if second else 'two'})
        with TestClient(server.app) as client, patch.dict(os.environ,ELEVENLABS_API_KEY='mock'):
            with patch.object(voices.httpx,'Client',side_effect=lambda **kw:real_client(transport=httpx.MockTransport(page),**kw)):
                data = client.post('/api/voices/elevenlabs/sync').json()
                self.assertEqual([v['value'] for v in data['voices']], ['elevenlabs:VN1','elevenlabs:VN2'])
            with patch.dict(os.environ,ELEVENLABS_API_KEY=''):
                self.assertEqual(client.post('/api/voices/elevenlabs/sync').status_code,400)
            self.assertEqual(client.get('/api/health').json()['voices'], data['voices'])
            self.assertEqual(client.put('/api/campaigns/profile',json={'voice':'elevenlabs:VN2'}).status_code,200)
            self.assertEqual(client.put('/api/campaigns/profile',json={'voice':'elevenlabs:../bad'}).status_code,422)
    def test_render_uses_selected_voice_and_returns_mp3(self):
        real_async = httpx.AsyncClient
        def audio(request):
            import json
            self.assertEqual(request.url.path, '/v1/text-to-speech/VN1')
            self.assertEqual(json.loads(request.content)['language_code'],'vi')
            self.assertEqual(json.loads(request.content)['model_id'],'eleven_flash_v2_5')
            return httpx.Response(200,headers={'Content-Type':'audio/mpeg'},content=b'ID3-test')
        with patch.dict(os.environ,ELEVENLABS_API_KEY='mock'), patch.object(voices.httpx,'AsyncClient',
                side_effect=lambda **kw:real_async(transport=httpx.MockTransport(audio),**kw)):
            dest = Path(TMP.name)/'sample.mp3'
            asyncio.run(media.speak('Xin chào','elevenlabs:VN1',dest))
            self.assertEqual(dest.read_bytes(),b'ID3-test')
