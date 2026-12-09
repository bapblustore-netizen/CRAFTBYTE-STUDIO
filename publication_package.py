"""Build corrected default-caption downloads without rewriting rendered output."""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import zipfile

from video_publication import fit_caption, project_caption_parts


def _stored_file(directory, name, required=True):
    path = directory / name
    if path.is_symlink() or path.resolve().parent != directory.resolve():
        raise ValueError("Đường dẫn tệp thành phẩm không hợp lệ.")
    if not path.is_file():
        if required or path.exists():
            raise ValueError("Không tìm thấy tệp thành phẩm cần thiết để tạo gói đăng bài.")
        return None
    return path


def package_path(job, output_dir):
    """Return a cached safe-caption ZIP for Flow/clip; keep all originals intact.

    The caller supplies the trusted per-job output directory. Only the job's
    immutable snapshot determines caption copy; existing render deliverables
    supply the exact media, project JSON and optional subtitles.
    """
    directory = Path(output_dir)
    snapshot = job.get("snapshot")
    if not isinstance(snapshot, dict) or snapshot.get("studio") not in {"flow", "clip"}:
        return directory / "publish-package.zip"
    if job.get("status") != "done":
        raise ValueError("Tác vụ chưa hoàn tất.")
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError("Không tìm thấy thư mục thành phẩm hợp lệ.")
    job_id = str(job.get("id", ""))
    output = job.get("output", "")
    prefix = "/media/outputs/" + job_id + "/"
    name = output.removeprefix(prefix) if isinstance(output, str) and output.startswith(prefix) else ""
    if (not job_id or directory.name != job_id
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\.mp4", name)):
        raise ValueError("Đường dẫn video của tác vụ không hợp lệ.")
    files = [_stored_file(directory, name), _stored_file(directory, "project.json")]
    optional = ["subtitles.srt"] + (["source.srt"] if job.get("engine") == "translate" else [])
    files.extend(path for filename in optional if (path := _stored_file(directory, filename, required=False)))
    caption = fit_caption(*project_caption_parts(snapshot)).encode("utf8")
    identity = [(path.name, path.stat().st_size, path.stat().st_mtime_ns) for path in files]
    digest = hashlib.sha256(caption + b"\0" + json.dumps(identity).encode("utf8")).hexdigest()[:20]
    archive = directory / ("publish-package-caption-v1-" + digest + ".zip")
    if archive.is_symlink():
        raise ValueError("Đường dẫn gói đăng bài không hợp lệ.")
    if archive.is_file():
        return archive
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(prefix=".publish-package-", suffix=".tmp", dir=directory, delete=False) as stream:
            temporary = Path(stream.name)
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            for path in files:
                # MP4 is already compressed; store its bytes without recompressing the video.
                bundle.write(path, path.name, compress_type=zipfile.ZIP_STORED if path == files[0] else zipfile.ZIP_DEFLATED)
            bundle.writestr("caption.txt", caption)
        os.replace(temporary, archive)
        return archive
    except OSError as exc:
        raise ValueError("Không thể tạo gói đăng bài. Kiểm tra tệp thành phẩm và dung lượng lưu trữ.") from exc
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
