"""Speech providers and the local ElevenLabs voice catalogue."""
import asyncio
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import threading
import os
import re
from typing import Annotated
from urllib.parse import urlparse

import httpx
from pydantic import Field

VOICE_ID = r"[A-Za-z0-9_-]{1,128}"
Voice = Annotated[str, Field(pattern=rf"^(none|vi-VN-(HoaiMy|NamMinh)Neural|omnivoice:(vi|en|zh|khanh)|elevenlabs:{VOICE_ID})$")]
OMNI_LANGUAGES = {"omnivoice:en": "en", "omnivoice:zh": "zh"}
OMNI_VOICES = {"omnivoice:vi", "omnivoice:khanh", *OMNI_LANGUAGES}
BASE = "https://api.elevenlabs.io"
OMNI_HOME = Path("/opt/craftbyte-omnivoice")
OMNI_SLOT = threading.BoundedSemaphore(1)
KHANH_REVISION = "20d056b8ea5d8d578b4cbaf1f703012fa3798a84"
OMNI_RUNNER = Path(__file__).resolve().parent / "tools/omnivoice-run.py"


def khanhtts_checkpoint():
    return OMNI_HOME / "hf/hub/models--kjanh--KhanhTTS-OmniVoice/snapshots" / KHANH_REVISION


def khanhtts_ready():
    checkpoint = khanhtts_checkpoint()
    return (omnivoice_ready() and OMNI_RUNNER.is_file()
            and all((checkpoint / name).is_file()
                    for name in ("config.json", "tokenizer.json", "model.safetensors")))



def omnivoice_ready():
    return ((OMNI_HOME / "ready").is_file()
            and os.access(OMNI_HOME / "venv/bin/python", os.X_OK)
            and (OMNI_HOME / "run.py").is_file())


def render_omnivoice(text, path, voice="omnivoice:vi"):
    check_voice(voice)
    if voice == "omnivoice:khanh":
        runner = OMNI_RUNNER
        model_args = [str(khanhtts_checkpoint())]
    elif voice in OMNI_LANGUAGES:
        runner = OMNI_RUNNER
        model_args = ["--language", OMNI_LANGUAGES[voice]]
    else:
        runner = OMNI_HOME / "run.py"
        model_args = []
    if not text.strip() or len(text) > 6000:
        raise ValueError("OmniVoice hỗ trợ tối đa 6.000 ký tự mỗi lần xuất.")
    if not OMNI_SLOT.acquire(blocking=False):
        raise ValueError("OmniVoice đang xử lý giọng đọc khác. Thử lại khi tác vụ đó xong.")
    try:
        from media import ff
        with tempfile.TemporaryDirectory(prefix="craftbyte-omni-") as folder:
            wav = Path(folder) / "speech.wav"
            try:
                subprocess.run(
                    [str(OMNI_HOME / "venv/bin/python"), str(runner), str(wav), *model_args],
                    input=text, text=True, encoding="utf-8", timeout=600, check=True,
                    env={"PATH": os.defpath, "LANG": "C.UTF-8", "HF_HUB_OFFLINE": "1",
                         "HF_HUB_DISABLE_TELEMETRY": "1", "HF_HOME": str(OMNI_HOME / "hf"),
                         "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2"},
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
            except subprocess.TimeoutExpired as exc:
                raise ValueError("OmniVoice chạy quá 10 phút. Hãy chia lời đọc thành đoạn ngắn.") from exc
            except (OSError, subprocess.CalledProcessError) as exc:
                raise ValueError("OmniVoice không xuất được giọng. Kiểm tra model và tài nguyên VPS.") from exc
            ff("-i", wav, "-c:a", "libmp3lame", "-b:a", "160k", path)
    finally:
        OMNI_SLOT.release()


async def synthesize_omnivoice(text, path, voice="omnivoice:vi"):
    await asyncio.to_thread(render_omnivoice, text, path, voice)


def headers():
    key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    if not key:
        raise ValueError("Lưu khóa ElevenLabs trong Cài đặt.")
    return {"xi-api-key": key}

def check_voice(voice):
    if voice == "omnivoice:khanh":
        if not khanhtts_ready():
            raise ValueError("Checkpoint KhanhTTS chưa sẵn sàng trên VPS.")
    elif voice in OMNI_VOICES:
        if not omnivoice_ready():
            raise ValueError("OmniVoice chưa được cài và kiểm tra trên VPS.")
    elif voice.startswith("elevenlabs:"):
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
