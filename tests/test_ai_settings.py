import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ai_settings
import server
import voices


class SharedSettingsTests(unittest.TestCase):
    def test_save_reuse_reload_and_public_response(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ):
            data = Path(directory)
            with patch.object(server, 'DATA', data), patch.object(server, 'DB', data/'db'):
                server.init_db()
                with TestClient(server.app, raise_server_exceptions=True) as client:
                    response = client.put('/api/settings/ai', json={'ELEVENLABS_API_KEY':'mock-voice-secret'})
                    self.assertEqual(response.status_code, 200)
                    self.assertNotIn('mock-voice-secret', response.text)
                    self.assertTrue(response.json()['elevenlabs'])
                    self.assertEqual(voices.headers()['xi-api-key'], 'mock-voice-secret')
                    client.put('/api/settings/ai', json={'OPENAI_TEXT_MODEL':'example-model'})
                    os.environ.pop('ELEVENLABS_API_KEY')
                    ai_settings.load(data)
                    self.assertEqual(voices.headers()['xi-api-key'], 'mock-voice-secret')
                    self.assertNotIn('mock-voice-secret', client.get('/api/health').text)
                    self.assertEqual(client.put('/api/settings/ai',json={'PATH':'bad'}).status_code,400)
                    self.assertEqual(client.put('/api/settings/ai',headers={'Origin':'https://other.example'},json={'OPENAI_TEXT_MODEL':'x'}).status_code,403)
                    self.assertEqual(os.environ['OPENAI_TEXT_MODEL'],'example-model')
                    if os.name == 'posix':
                        self.assertEqual((data/'ai-settings.json').stat().st_mode & 0o777, 0o600)
