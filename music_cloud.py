"""Generate an audio track with the Studio's configured fal account."""
import os
from urllib.parse import urlsplit

import httpx


def music_input(fields):
    tags = fields.get('Phong cách', '').strip()
    lyrics = fields.get('Lời bài hát', '').strip()
    language = fields.get('Ngôn ngữ') or 'Tiếng Việt'
    languages = {'Tiếng Việt': 'Vietnamese', 'Tiếng Trung': 'Mandarin Chinese',
                 'Tiếng Hàn': 'Korean', 'Tiếng Anh': 'English', 'Không lời': ''}
    if not 1 <= len(tags) <= 500 or language not in languages:
        raise ValueError('Kiểm tra phong cách (tối đa 500 ký tự) và ngôn ngữ.')
    if language != 'Không lời' and not 1 <= len(lyrics) <= 12000:
        raise ValueError('Nhập lời bài hát, tối đa 12.000 ký tự.')
    try:
        duration = int(fields.get('Thời lượng (giây)') or 60)
    except ValueError:
        duration = 0
    if not 30 <= duration <= 180:
        raise ValueError('Chọn thời lượng từ 30 đến 180 giây.')
    vocal = languages[language]
    return {'tags': f'{tags}, {vocal} vocals' if vocal else tags,
            'lyrics': lyrics if vocal else '[inst]', 'duration': duration}


def render_music(fields, output_dir, progress):
    payload = music_input(fields)
    key = os.getenv('FAL_KEY', '').strip()
    if not key:
        raise ValueError('Thêm khóa fal.ai trong Cài đặt của Studio.')
    target = output_dir / 'song.wav'
    temp = output_dir / 'song.part'
    progress(15, 'Đang tạo bài hát trên fal.ai')
    try:
        with httpx.Client(timeout=httpx.Timeout(300, connect=15)) as client:
            result = client.post('https://fal.run/fal-ai/ace-step', json=payload,
                                 headers={'Authorization': 'Key ' + key})
            result.raise_for_status()
            url = result.json()['audio']['url']
            location = urlsplit(url)
            host = location.hostname or ''
            if (location.scheme != 'https' or location.username or location.password
                    or location.port not in (None, 443) or not
                    (host in {'storage.googleapis.com', 'fal.media'} or host.endswith('.fal.media'))):
                raise ValueError('Địa chỉ tải audio từ fal.ai không hợp lệ.')
            progress(80, 'Đang tải bản nhạc về Studio')
            with client.stream('GET', url) as audio:
                audio.raise_for_status()
                with temp.open('wb') as out:
                    for chunk in audio.iter_bytes(chunk_size=65536):
                        if out.tell() + len(chunk) > 100 * 1048576:
                            raise ValueError('Bản nhạc vượt giới hạn 100 MB.')
                        out.write(chunk)
            with temp.open('rb') as media:
                header = media.read(12)
            if header[:4] != b'RIFF' or header[8:12] != b'WAVE':
                raise ValueError('fal.ai chưa trả về bản WAV hợp lệ.')
            temp.replace(target)
    except httpx.HTTPStatusError as exc:
        raise ValueError(f'fal.ai trả mã {exc.response.status_code}. Kiểm tra khóa và hạn mức.') from exc
    except (httpx.RequestError, KeyError, TypeError) as exc:
        raise ValueError('Không nhận được bản nhạc. Kiểm tra lịch sử trên fal.ai trước khi thử lại.') from exc
    finally:
        temp.unlink(missing_ok=True)
    return target.name, 'audio'
