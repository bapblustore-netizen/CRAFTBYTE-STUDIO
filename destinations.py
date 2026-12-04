"""Upload one finished affiliate asset to the selected account."""
import os
from urllib.parse import urlsplit
import httpx

REQUIRED = {
    "facebook": ("FACEBOOK_PAGE_ID", "FACEBOOK_PAGE_ACCESS_TOKEN"),
    "youtube": ("YOUTUBE_ACCESS_TOKEN",),
    "drive": ("DRIVE_ACCESS_TOKEN",),
    "tiktok": ("TIKTOK_ACCESS_TOKEN",),
    "zalo": ("ZALO_OA_TOKEN", "ZALO_COVER_URL"),
}

def missing(channel):
    return [key for key in REQUIRED[channel] if not os.getenv(key)]

def upload_url(value, hosts):
    parsed = urlsplit(value)
    if parsed.scheme != "https" or parsed.hostname not in hosts or parsed.username or parsed.port not in (None,443):
        raise ValueError("Nhà cung cấp trả về địa chỉ tải lên không hợp lệ.")
    return value

class DeliveryRejected(ValueError):
    """Delivery was rejected before the destination accepted the media."""


def tiktok_status(publish_id):
    token = os.environ["TIKTOK_ACCESS_TOKEN"]
    response = httpx.post("https://open.tiktokapis.com/v2/post/publish/status/fetch/",
                          headers={"Authorization": "Bearer " + token},
                          json={"publish_id": publish_id}, timeout=15)
    payload = response.raise_for_status().json()
    if payload.get("error", {}).get("code") != "ok":
        raise ValueError("TikTok chưa trả về trạng thái.")
    data = payload["data"]
    states = {
        "PROCESSING_UPLOAD": ("processing", "TikTok đang xử lý lần tải lên. Kiểm tra lại sau."),
        "PROCESSING_DOWNLOAD": ("processing", "TikTok đang xử lý video. Kiểm tra lại sau."),
        "SEND_TO_USER_INBOX": ("inbox", "Mở thông báo trong hộp thư TikTok để chỉnh sửa và hoàn tất đăng."),
        "PUBLISH_COMPLETE": ("published", "TikTok xác nhận bạn đã đăng video."),
        "FAILED": ("failed", "TikTok xác nhận lần gửi thất bại."),
    }
    status, message = states[data["status"]]
    if status == "failed" and data.get("fail_reason"):
        message += " Mã lỗi: " + str(data["fail_reason"])[:120]
    return {"status":status, "message":message, "retryable":status == "failed"}


def deliver(channel, file, title, caption, settings, *, checkpoint=None):
    with httpx.Client(timeout=180, follow_redirects=False) as client:
        if channel == "zalo":
            payload = {"type":"normal", "title":title[:150], "author":"craftbyte Studio",
                       "cover":{"cover_type":"photo","photo_url":os.environ["ZALO_COVER_URL"],"status":"show"},
                       "description":title[:300], "body":[{"type":"text","content":caption[:2000]}],
                       "status":"show","comment":"show"}
            data = client.post("https://openapi.zalo.me/v2.0/article/create",
                               headers={"access_token":os.environ["ZALO_OA_TOKEN"]},json=payload).raise_for_status().json()
            if data.get("error") not in (None, 0):
                raise DeliveryRejected("OA từ chối tạo bài viết. Kiểm tra quyền và ảnh bìa.")
            return {"status":"accepted","message":"OA đã nhận bài viết sản phẩm","remote_id":data["data"]["token"]}
        size = file.stat().st_size
        if channel == "tiktok":
            chunk_size = min(size, 16*1024*1024)
            if not chunk_size or size > 4*1024**3:
                raise DeliveryRejected("TikTok cần MP4 có dữ liệu và dung lượng tối đa 4 GB.")
            chunks = size // chunk_size
            headers = {"Authorization":"Bearer "+os.environ["TIKTOK_ACCESS_TOKEN"]}
            init = client.post("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",headers=headers,
                               json={"source_info":{"source":"FILE_UPLOAD","video_size":size,"chunk_size":chunk_size,
                                                    "total_chunk_count":chunks}}).raise_for_status().json()
            if init.get("error",{}).get("code") not in (None,"ok"):
                raise DeliveryRejected("TikTok từ chối khởi tạo bản nháp.")
            data = init["data"]
            publish_id = data["publish_id"]
            if not isinstance(publish_id, str) or not publish_id:
                raise ValueError("TikTok chưa trả mã lần gửi.")
            if checkpoint:
                checkpoint(publish_id)
            target = upload_url(data["upload_url"], {"open-upload.tiktokapis.com","upload.us.tiktokapis.com","upload.tiktokapis.com"})
            with file.open("rb") as stream:
                for index in range(chunks):
                    start = index * chunk_size
                    length = size-start if index == chunks-1 else chunk_size
                    block = stream.read(length)
                    if len(block) != length:
                        raise ValueError("Tệp video đã thay đổi trong khi tải.")
                    client.put(target,content=block,headers={"Content-Type":"video/mp4","Content-Length":str(length),
                               "Content-Range":f"bytes {start}-{start+length-1}/{size}"}).raise_for_status()
            return {"status":"processing","remote_id":publish_id,"message":"Đã tải video lên. Kiểm tra trạng thái để biết khi nào có thông báo trong hộp thư TikTok."}
        drive = channel=="drive"
        token = os.environ["DRIVE_ACCESS_TOKEN" if drive else "YOUTUBE_ACCESS_TOKEN"]
        endpoint = "drive/v3/files" if drive else "youtube/v3/videos"
        params = {"uploadType":"resumable"}
        if drive:
            meta = {"name":title[:140]+".mp4","description":caption}
            if settings["folder"]: meta["parents"]=[settings["folder"]]
        else:
            params["part"]="snippet,status"
            meta={"snippet":{"title":title[:100],"description":caption[:5000]},
                  "status":{"privacyStatus":settings["visibility"],"containsSyntheticMedia":settings.get("ai_generated", True)}}
        auth={"Authorization":"Bearer "+token}
        init=client.post("https://www.googleapis.com/upload/"+endpoint,params=params,
                         headers={**auth,"X-Upload-Content-Type":"video/mp4","X-Upload-Content-Length":str(size)},json=meta)
        init.raise_for_status()
        target=upload_url(init.headers["Location"],{"www.googleapis.com","youtube.googleapis.com"})
        with file.open("rb") as stream:
            result=client.put(target,headers={**auth,"Content-Type":"video/mp4","Content-Length":str(size)},content=stream)
        data=result.raise_for_status().json()
        return {"status":"uploaded","remote_id":data["id"],"message":"Đã lưu MP4 vào Drive" if drive else "YouTube đã nhận video để xử lý"}
