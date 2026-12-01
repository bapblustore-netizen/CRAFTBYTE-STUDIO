"""Vietnamese speech providers and the local ElevenLabs voice catalogue."""
import importlib.util
import os
import re
from typing import Annotated
from urllib.parse import urlparse

import httpx
from pydantic import Field

VOICE_ID = r"[A-Za-z0-9_-]{1,128}"
Voice = Annotated[str, Field(pattern=rf"^(none|vi-VN-(HoaiMy|NamMinh)Neural|elevenlabs:{VOICE_ID})$")]
BASE = "https://api.elevenlabs.io"

def headers():
    key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    if not key:
        raise ValueError("Điền ELEVENLABS_API_KEY vào .env trên máy và mở lại Studio.")
    return {"xi-api-key": key}

def check_voice(voice):
    if voice.startswith("elevenlabs:"):
        headers()
    elif importlib.util.find_spec("edge_tts") is None:
        raise ValueError("Cài requirements-voice.txt để dùng giọng Edge TTS.")

def check_response(response):
    if response.is_success:
        return
    hints = {401:"Kiểm tra API key và số credit còn lại.", 402:"Kiểm tra gói và số credit.",
             403:"Kiểm tra quyền của API key và quyền dùng giọng.", 404:"Không tìm thấy giọng. Hãy nạp lại danh sách.",
             429:"Đã chạm giới hạn. Thử lại sau."}
    raise ValueError(f"ElevenLabs trả mã {response.status_code}. " + hints.get(response.status_code,"Kiểm tra dịch vụ và cấu hình."))

def fetch_catalog():
    result = {}
    params = {"page_size": 100}
    seen = set()
    try:
        with httpx.Client(headers=headers(), timeout=25) as client:
            while True:
                response = client.get(BASE+"/v2/voices", params=params)
                check_response(response)
                page = response.json()
                for row in page["voices"]:
                    voice_id = row["voice_id"]
                    if not re.fullmatch(VOICE_ID, voice_id):
                        continue
                    sample = row.get("preview_url") or ""
                    result[voice_id] = {"value": "elevenlabs:"+voice_id, "name": str(row["name"]),
                                        "preview": sample if urlparse(sample).scheme == "https" else ""}
                if not page.get("has_more"):
                    return sorted(result.values(), key=lambda v:v["name"].casefold())
                token = page.get("next_page_token")
                if not token or token in seen:
                    raise ValueError("ElevenLabs chưa trả đủ danh sách giọng. Thử nạp lại.")
                seen.add(token)
                params["next_page_token"] = token
    except httpx.HTTPError as exc:
        raise ValueError("Không kết nối được thư viện giọng ElevenLabs.") from exc

async def synthesize_eleven(text, voice, path):
    voice_id = voice.removeprefix("elevenlabs:")
    if not re.fullmatch(VOICE_ID, voice_id):
        raise ValueError("ID giọng ElevenLabs không hợp lệ.")
    try:
        async with httpx.AsyncClient(headers=headers(), timeout=120) as client:
            response = await client.post(BASE+"/v1/text-to-speech/"+voice_id,
                                         params={"output_format":"mp3_44100_128"},
                                         json={"text":text, "model_id":"eleven_flash_v2_5", "language_code":"vi"})
            check_response(response)
            if not response.content or not response.headers.get("content-type","").startswith("audio/"):
                raise ValueError("ElevenLabs chưa trả về tệp âm thanh.")
            path.write_bytes(response.content)
    except httpx.HTTPError as exc:
        raise ValueError("Không kết nối được ElevenLabs để tạo giọng.") from exc
