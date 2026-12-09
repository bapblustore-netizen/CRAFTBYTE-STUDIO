"""Publishing a finished Studio video through an explicitly chosen format."""
from fractions import Fraction
import os
from typing import Literal
import uuid

from pydantic import BaseModel, Field
import httpx

from destinations import missing, DeliveryRejected
from integrations import FacebookAPI
from media import probe


_TITLE_ONLY_CAPTION_STUDIOS = frozenset({"flow", "muse", "clip"})


def _project_caption_body(project, include_scenes=True):
    texts = [project.get("title", "").strip()]
    if include_scenes:
        texts.extend((scene.get("text") or "").strip() for scene in project.get("scenes", []))
    return "\n".join(text for text in texts if text)


def project_caption_parts(project):
    """Build default copy from a snapshot, excluding unrendered Flow/clip notes."""
    fields = project.get("fields") or {}
    affiliate = (fields.get("Link affiliate") or "").strip()
    link = affiliate or (fields.get("Link sản phẩm") or "").strip() or (fields.get("URL nguồn") or "").strip()
    body = _project_caption_body(project, project.get("studio") not in _TITLE_ONLY_CAPTION_STUDIOS)
    footer = "\n".join(text for text in [link, "Có liên kết tiếp thị." if affiliate else ""] if text)
    return body, footer


def project_caption_metadata(project):
    """Capture generated copy and its provenance from the same source snapshot."""
    body, footer = project_caption_parts(project)
    return dict(caption_body=body, caption_footer=footer, caption_origin="project",
                caption_studio=project.get("studio", ""),
                caption_title=_project_caption_body(project, include_scenes=False))


def can_refresh_project_caption(asset, source_project=None):
    """Allow writes only to absent or verifiably project-generated caption copy.

    For unmarked legacy data, the caller supplies the previous saved project or
    immutable output snapshot. Both body and footer must match that source;
    checking against a newly edited project cannot authorize replacing copy.
    """
    if "caption" in asset:
        return False
    if "caption_origin" in asset:
        return asset["caption_origin"] == "project"
    fields = {"caption_body", "caption_footer", "caption_studio", "caption_title"}
    if not fields.intersection(asset):
        return True
    if (not isinstance(source_project, dict) or not source_project.get("id")
            or asset.get("project_id") != source_project["id"]
            or not isinstance(asset.get("caption_body"), str)
            or not isinstance(asset.get("caption_footer"), str)):
        return False
    body, footer = project_caption_parts(source_project)
    return (asset["caption_footer"] == footer
            and asset["caption_body"] in {body, _project_caption_body(source_project)})


def asset_caption_defaults(asset, source_project=None):
    """Project safe asset defaults without mutating stored or user-authored copy.

    New derived assets may record caption_origin='project', caption_studio and
    caption_title from their source snapshot. Unmarked legacy assets are only
    changed when their body exactly matches the old generator for the matching
    source project. The saved affiliate footer is never recomputed from a later
    project. Explicit captions, user provenance and unknown bodies stay intact.
    """
    result = dict(asset)
    if (asset.get("kind") != "video" or "caption" in asset
            or not isinstance(asset.get("caption_body"), str)
            or not isinstance(asset.get("caption_footer"), str)):
        return result
    origin = asset.get("caption_origin")
    if origin == "project":
        if (asset.get("caption_studio") in _TITLE_ONLY_CAPTION_STUDIOS
                and isinstance(asset.get("caption_title"), str)):
            result["caption_body"] = asset["caption_title"].strip()
        return result
    if origin is not None or not isinstance(source_project, dict):
        return result
    if (source_project.get("studio") not in _TITLE_ONLY_CAPTION_STUDIOS
            or not source_project.get("id")
            or asset.get("project_id") != source_project["id"]):
        return result
    if asset["caption_body"] == _project_caption_body(source_project):
        result["caption_body"] = _project_caption_body(source_project, include_scenes=False)
    return result


def caption_limit(channel, publication=None):
    if channel == "facebook":
        return 5000 if publication == "long" else 2200
    if channel == "youtube":
        return 5000
    if channel == "zalo":
        return 300 if publication else 2000
    return None


def fit_caption(body, footer, limit=None):
    """Shorten narration, never a product URL or its affiliate disclosure."""
    body, footer = body.strip(), footer.strip()
    caption = "\n".join(part for part in (body, footer) if part)
    if limit is None or len(caption) <= limit:
        return caption
    if len(footer) > limit:
        raise DeliveryRejected(f"Liên kết và ghi chú vượt giới hạn {limit} ký tự của kênh. Rút gọn liên kết trước khi gửi.")
    available = limit - len(footer) - (1 if footer else 0)
    shortened = body[:max(0, available - 1)].rstrip() + "…" if available > 0 else ""
    return "\n".join(part for part in (shortened, footer) if part)


def destination_caption(run, channel):
    limit = caption_limit(channel, run.get("publication"))
    if "caption_body" in run and "caption_footer" in run:
        return fit_caption(run["caption_body"], run["caption_footer"], limit)
    caption = run.get("caption", "").strip()
    if limit is not None and len(caption) > limit:
        raise DeliveryRejected(f"Nội dung cho {channel} vượt {limit} ký tự. Rút gọn mô tả trước khi gửi; giữ nguyên liên kết và ghi chú tiếp thị.")
    return caption


class Publication(BaseModel):
    request_id: uuid.UUID
    source: Literal["local", "muse", "asset"]
    job_id: uuid.UUID
    mode: Literal["short", "long"]
    targets: list[Literal["facebook", "youtube", "tiktok", "zalo", "zalo_creator"]] = Field(min_length=1, max_length=5)
    title: str = Field(min_length=1, max_length=100)
    caption: str = Field(default="", max_length=5000)
    ai_generated: bool = False
    visibility: Literal["private", "unlisted", "public"] = "private"


def portrait_or_square(stream):
    width, height = stream["width"], stream["height"]
    try:
        display = Fraction(str(stream.get("sample_aspect_ratio", "1:1")).replace(":", "/"))
        if display > 0:
            width *= display
    except (ValueError, ZeroDivisionError):
        pass
    angle = next((d["rotation"] for d in stream.get("side_data_list", []) if "rotation" in d),
                 stream.get("tags", {}).get("rotate", 0))
    if abs(int(float(angle))) % 180 == 90:
        width, height = height, width
    return width <= height


def publication_run(s, body):
    title = body.title.strip()
    if not title:
        raise ValueError("Nhập tiêu đề video.")
    mode, targets = body.mode, list(dict.fromkeys(body.targets))
    if mode == "long" and "zalo_creator" in targets:
        raise ValueError("Với video dài trên Zalo, chọn Zalo OA.")
    run = dict(id=str(body.request_id), job_id=str(body.job_id), source=body.source,
               publication=mode, status="distributing", title=title, caption=body.caption.strip(),
               created=s.now(), page_id=os.getenv("FACEBOOK_PAGE_ID",""),
               profile={"visibility":body.visibility, "ai_generated":body.ai_generated, "publication":mode, "targets":targets},
               results={k:{"status":"waiting"} for k in targets})
    for target in targets:
        destination_caption(run, target)
    path = s.AUTOMATION.source_path(run)
    if path.suffix.lower() != ".mp4" or not path.is_file():
        raise ValueError("Chọn một tệp MP4 đã sẵn sàng.")
    info = probe(path)
    stream = next((item for item in info["streams"] if item["codec_type"]=="video" and
                   not item.get("disposition",{}).get("attached_pic")), None)
    if not stream:
        raise ValueError("Tệp thiếu hình ảnh video.")
    duration = float(info["format"]["duration"])
    is_short = portrait_or_square(stream) and 0 < duration <= 180
    if "youtube" in targets and ((mode == "short") != is_short):
        raise ValueError("YouTube xếp video dọc hoặc vuông tối đa 3 phút vào Shorts. Chọn đúng luồng hoặc đổi tệp.")
    if mode == "short" and "facebook" in targets:
        s.AUTOMATION.validate_reel(path)
    if "zalo" in targets and path.stat().st_size > 50*1000*1000:
        raise ValueError("Zalo OA nhận video tối đa 50 MB. Giảm dung lượng hoặc bỏ chọn Zalo OA.")
    for target in targets:
        if target != "zalo_creator" and (needs := missing(target)):
            raise ValueError("Cần cấu hình " + ", ".join(needs) + " trong Cài đặt.")
    table = {"local":"jobs", "muse":"muse_jobs", "asset":"assets"}[body.source]
    original = s.get(table, str(body.job_id))
    run.update(output=original["url" if body.source=="asset" else "output"], project_id=original.get("project_id"))
    return run


def upload_facebook_video(path, run):
    api = FacebookAPI()
    if api.page != run["page_id"]:
        raise DeliveryRejected("Fanpage đã thay đổi. Hãy tạo một lượt đăng mới.")
    with path.open("rb") as stream:
        response = httpx.post(api.base.replace("://graph.", "://graph-video.") + api.page + "/videos",
                              headers=api.headers, data={"title":run["title"], "description":run["caption"], "published":"true"},
                              files={"source":(path.name,stream,"video/mp4")}, timeout=600)
    video_id = response.raise_for_status().json()["id"]
    return {"status":"uploaded","remote_id":video_id,"message":"Facebook đã nhận video dài để xử lý."}


def facebook_status(run, video_id):
    api = FacebookAPI()
    if api.page != run["page_id"]:
        raise ValueError("Chọn lại Page đã nhận video.")
    status = api.status(video_id).get("status", {})
    publishing = status.get("publishing_phase", {})
    if publishing.get("publish_status") == "published":
        return {"status":"published", "message":"Facebook xác nhận video đã được đăng trên Page."}
    if status.get("video_status") == "error" or any(status.get(phase, {}).get("status") == "error"
                                                    for phase in ("uploading_phase", "processing_phase", "publishing_phase")):
        return {"status":"review", "message":"Facebook báo lỗi. Kiểm tra video trong Meta Business Suite."}
    if status.get("video_status") == "ready":
        return {"status":"processing", "message":"Facebook đã xử lý xong video; đang chờ xác nhận đăng trên Page."}
    return {"status":"processing", "message":"Đang chờ Facebook xử lý video."}


def youtube_status(video_id):
    result = httpx.get("https://www.googleapis.com/youtube/v3/videos",
                       headers={"Authorization":"Bearer " + os.environ["YOUTUBE_ACCESS_TOKEN"]},
                       params={"part":"status,processingDetails","id":video_id},timeout=20).raise_for_status().json()
    if not result.get("items"):
        raise ValueError("Token không xem được video này.")
    video = result["items"][0]
    status = video["status"]
    processing = video.get("processingDetails",{}).get("processingStatus")
    upload = status.get("uploadStatus")
    if upload in {"rejected","failed","deleted"} or processing in {"failed","terminated"}:
        return {"status":"review", "message":"YouTube báo video bị từ chối, đã xóa hoặc xử lý lỗi. Kiểm tra YouTube Studio."}
    if processing == "succeeded" or upload == "processed":
        privacy = {"private":"riêng tư", "unlisted":"không công khai", "public":"công khai"}.get(status.get("privacyStatus"),"chưa rõ chế độ hiển thị")
        return {"status":"ready","message":"YouTube đã xử lý xong · " + privacy}
    return {"status":"processing","message":"YouTube đang xử lý video."}


ZALO_API = "https://openapi.zalo.me/v2.0/article/"


def zalo_data(response):
    payload = response.raise_for_status().json()
    if payload.get("error") != 0:
        raise ValueError("Zalo OA báo lỗi " + str(payload.get("error", "không rõ")))
    return payload["data"]


def zalo_article_status(token):
    data = zalo_data(httpx.post(ZALO_API + "verify", headers={"access_token": os.environ["ZALO_OA_TOKEN"]},
                               json={"token": token}, timeout=20))
    if data.get("id"):
        return {"status": "published", "remote_id": data["id"], "message": "Zalo OA đã xác nhận bài viết."}
    return {"status": "processing", "message": "Zalo OA đã tiếp nhận; đang chờ xác nhận bài viết."}


def upload_zalo_video(path):
    with path.open("rb") as stream:
        data = zalo_data(httpx.post(ZALO_API+"upload_video/preparevideo",
                          headers={"access_token":os.environ["ZALO_OA_TOKEN"]},
                          files={"file":(path.name,stream,"video/mp4")}, timeout=300))
    return {"status":"zalo_convert","operation":data["token"],"message":"Zalo OA đang chuyển đổi video."}


def advance_zalo(run, result, persist):
    headers = {"access_token":os.environ["ZALO_OA_TOKEN"]}
    if result["status"] == "zalo_verify":
        data = zalo_data(httpx.post(ZALO_API+"verify", headers=headers, json={"token":result["operation"]}, timeout=20))
        if data.get("id"):
            result.update(status="published", remote_id=data["id"], message="Zalo OA đã xác nhận bài video.")
        return
    data = zalo_data(httpx.get(ZALO_API+"upload_video/verify",
                     headers={**headers, "token":result["operation"]}, timeout=20))
    state = data.get("status")
    if state in (0,3):
        return
    if state != 1 or not data.get("video_id"):
        result.update(status="failed", retryable=state==4, message="Zalo OA chưa cho phép sử dụng video này.")
        return
    # Persist the transition before the single externally visible creation call.
    result.update(status="sending", message="Đang tạo bài video trên Zalo OA.")
    persist()
    payload = {"type":"video","title":run["title"][:150],"description":destination_caption(run, "zalo") or run["title"][:300],
               "avatar":os.environ["ZALO_COVER_URL"],"video_id":data["video_id"],"status":"show","comment":"show"}
    article = zalo_data(httpx.post(ZALO_API+"create",headers=headers,json=payload,timeout=30))
    result.update(status="zalo_verify", operation=article["token"], polls=0, message="Zalo OA đang tạo bài video.")
