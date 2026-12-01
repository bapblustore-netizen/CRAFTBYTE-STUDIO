"""Read bottom-of-frame subtitles with the user's installed Tesseract language pack."""
import math
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from media import ff

PACKS = {"zh": ("chi_sim", "chi_tra"), "en": ("eng",), "ko": ("kor",), "ja": ("jpn",)}


def read_burned_subs(source, length, language, progress):
    executable = os.getenv("TESSERACT_PATH") or shutil.which("tesseract")
    if not executable:
        raise ValueError("Chế độ đọc chữ trong hình cần Tesseract OCR. Cài Tesseract và gói ngôn ngữ nguồn.")
    def call(*args):
        try:
            result = subprocess.run([executable, *args], capture_output=True, timeout=30,
                                    creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise ValueError("Không chạy được Tesseract. Kiểm tra TESSERACT_PATH và gói ngôn ngữ.") from exc
        if result.returncode:
            raise ValueError("Tesseract không đọc được ảnh. Kiểm tra gói ngôn ngữ đã cài.")
        return result.stdout.decode("utf-8", errors="replace")
    available = set(call("--list-langs").split())
    packs = [code for code in PACKS[language] if code in available]
    if not packs:
        raise ValueError("Thiếu dữ liệu Tesseract cho tiếng nguồn: " + " / ".join(PACKS[language]))
    rows = []
    # Keep disk usage bounded while sampling captions twice per second.
    with tempfile.TemporaryDirectory() as workspace:
        tmp = Path(workspace)
        for offset in range(0, math.ceil(length), 20):
            remaining = min(20, length-offset)
            ff("-ss", str(offset), "-i", source, "-t", str(remaining), "-an", "-vf",
               "fps=2:start_time=0,crop=iw:ih*0.4:0:ih-oh,scale=960:-1,format=gray",
               "-threads", "1", tmp/"frame-%04d.png")
            for i, frame in enumerate(sorted(tmp.glob("frame-*.png"))):
                start = offset + i/2
                end = min(length, start + .5)
                raw = call(str(frame), "stdout", "-l", "+".join(packs), "--psm", "6")
                frame.unlink()
                text = " ".join(raw.split())
                if not any(c.isalnum() for c in text) or end <= start:
                    continue
                if rows and rows[-1]["end"] == start and rows[-1]["text"] == text:
                    rows[-1]["end"] = end
                else:
                    rows.append({"start":start, "end":end, "text":text})
            progress(12 + int(27*(offset+remaining)/length), "Đang đọc chữ trên khung hình")
    if not rows:
        raise ValueError("OCR không thấy phụ đề trong 40% phía dưới khung hình. Chọn nhận dạng lời nói nếu video có âm thanh.")
    return language, rows
