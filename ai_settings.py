"""Shared provider settings for the single-worker Studio backend."""
import json
import os
import re
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

SECRETS = {'FAL_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'ELEVENLABS_API_KEY', 'USEAPI_TOKEN', 'MUSE2API_KEY', 'TIKTOK_ACCESS_TOKEN', 'YOUTUBE_ACCESS_TOKEN', 'ZALO_OA_TOKEN', 'FACEBOOK_PAGE_ACCESS_TOKEN'}
CHANNEL_FIELDS = {'FACEBOOK_PAGE_ID', 'ZALO_COVER_URL'}
MODELS = {'OPENAI_TEXT_MODEL', 'GEMINI_TEXT_MODEL', 'GEMINI_IMAGE_MODEL', 'OLLAMA_MODEL', 'WHISPER_MODEL'}
LOCK = threading.RLock()


def public_settings():
    with LOCK:
        return {
            'saved': {key: bool(os.getenv(key, '').strip()) for key in SECRETS},
            'models': {key: os.getenv(key, '') for key in MODELS},
            'channels': {key: os.getenv(key, '') for key in CHANNEL_FIELDS},
            'muse_provider': os.getenv('MUSE_PROVIDER', ''),
        }


def validate(values):
    if not isinstance(values, dict) or not values:
        raise ValueError('Hãy nhập ít nhất một giá trị.')
    for key, value in values.items():
        if key not in SECRETS | MODELS | CHANNEL_FIELDS | {'MUSE_PROVIDER'} or not isinstance(value, str):
            raise ValueError('Trường cấu hình không hợp lệ.')
        if not re.fullmatch(r'[!-~]{1,4096}', value):
            raise ValueError('Giá trị không hợp lệ hoặc chứa khoảng trắng.')
        if key == 'FACEBOOK_PAGE_ID' and not value.isdigit():
            raise ValueError('Page ID chỉ gồm chữ số.')
        if key == 'ZALO_COVER_URL':
            url = urlsplit(value)
            if url.scheme != 'https' or not url.hostname or url.username or url.password:
                raise ValueError('Nhập URL HTTPS công khai cho ảnh bìa Zalo OA.')
        if key in MODELS and not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,149}', value):
            raise ValueError('Tên model không hợp lệ.')
        if key == 'MUSE_PROVIDER' and value not in {'useapi', 'muse2api'}:
            raise ValueError('Chọn muse2api hoặc useapi.')


def read_saved(directory):
    path = directory / 'ai-settings.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def load(directory):
    with LOCK:
        values = read_saved(directory)
        if values:
            validate(values)
            os.environ.update(values)


def save(directory, changes):
    validate(changes)
    with LOCK:
        values = {**read_saved(directory), **changes}
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=directory, delete=False) as temp:
            path = Path(temp.name)
            try:
                json.dump(values, temp)
                temp.flush()
                os.fsync(temp.fileno())
            except BaseException:
                temp.close()
                path.unlink(missing_ok=True)
                raise
        try:
            path.replace(directory / 'ai-settings.json')
            os.environ.update(changes)
        finally:
            path.unlink(missing_ok=True)
