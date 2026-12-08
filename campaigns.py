"""Persistent one-link campaigns. Rendering and delivery have separate checkpoints."""
import hashlib
import json
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field
import httpx
from destinations import REQUIRED, missing, deliver, DeliveryRejected, tiktok_status
from video_publication import (Publication, publication_run, upload_facebook_video, upload_zalo_video,
                               advance_zalo, youtube_status, facebook_status, zalo_article_status,
                               project_caption_parts, fit_caption, destination_caption)
from integrations import ProviderError
from voices import Voice, check_voice
from product_input import resolve, valid

class Profile(BaseModel):
    targets: list[Literal["facebook","youtube","tiktok","zalo","drive"]]=Field(default_factory=list,max_length=5)
    script: Literal["template","openai","saved"]="template"
    engine: Literal["local","muse"]="local"
    voice: Voice="none"
    visibility: Literal["private","unlisted","public"]="private"
    folder: str=Field(default="",max_length=200)
    muse_account: str=""
    rotate: bool=False

class ChannelAction(BaseModel):
    attempt: int = Field(default=1, ge=1)
    decision: Literal["retry", "checked_absent", "checked_received"] = "retry"

class Launch(BaseModel):
    url: str = Field(default="", max_length=2048)
    project_id: uuid.UUID | None = None
    expected_targets: list[str] | None = Field(default=None, max_length=5)
    expected_profile: Profile | None = None
    request_id: uuid.UUID

class Campaigns:
    def __init__(self,s):
        self.s=s
        self.lock=threading.Lock()
        self.pool=ThreadPoolExecutor(max_workers=1)
    def init(self):
        with self.s.connection() as c:
            for table in ("campaigns","campaign_profiles"):
                c.execute(f"CREATE TABLE IF NOT EXISTS {table} (id TEXT PRIMARY KEY,payload TEXT NOT NULL,updated TEXT NOT NULL)")
        for run in self.s.all_rows("campaigns"):
            if run["status"]=="preparing":
                self.update(run,status="failed",message="Ứng dụng dừng trong khi chuẩn bị. Kiểm tra dự án rồi chạy lại.")
            for target in run["results"].values():
                if target["status"]=="sending":
                    target.update(status="review",message="Ứng dụng dừng khi gửi. Kiểm tra tại kênh trước khi gửi lại.")
                    self.s.put("campaigns",run)
    def update(self,run,**changes):
        run.update(changes)
        self.s.put("campaigns",run)
    def profile(self):
        rows=self.s.all_rows("campaign_profiles")
        return Profile.model_validate(rows[0] if rows else {}).model_dump()
    def routes(self,app):
        @app.get("/api/campaigns")
        def overview(project_id: uuid.UUID | None = None, publication: Literal["short", "long"] | None = None):
            runs = self.s.all_rows("campaigns")
            if project_id:
                runs = [run for run in runs if run.get("project_id") == str(project_id)]
            if publication or not project_id:
                runs = [run for run in runs if run.get("publication") == publication]
            return {"profile":self.profile(),"missing":{k:missing(k) for k in REQUIRED},
                    "runs":[self.public(run) for run in runs[:50]]}
        @app.post("/api/video-publications")
        def publish_video(body: Publication):
            fingerprint = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
            with self.lock:
                existing = next((r for r in self.s.all_rows("campaigns") if r["id"] == str(body.request_id)), None)
                if existing:
                    if existing.get("request_hash") != fingerprint:
                        raise HTTPException(409, "Mã lần gửi đã được dùng cho nội dung khác.")
                    return self.public(existing)
                try:
                    run = publication_run(self.s, body)
                except ValueError as exc:
                    raise HTTPException(400, str(exc)) from exc
                run["request_hash"] = fingerprint
                self.s.put("campaigns", run)
                return self.public(run)

        @app.put("/api/campaigns/profile")
        def save(body:Profile):
            return self.s.put("campaign_profiles",{"id":"default",**body.model_dump()})
        @app.post("/api/campaigns")
        def launch(body:Launch):
            source = None
            link = body.url.strip()
            if body.project_id:
                source = self.s.get("projects", str(body.project_id))
                if source["studio"] != "product" or link:
                    raise HTTPException(400, "Chọn một dự án sản phẩm Shopee.")
                link = source["fields"].get("URL nguồn") or source["fields"].get("Link sản phẩm") or source["fields"].get("Link affiliate") or ""
            try: supported=valid(link)
            except ValueError:supported=False
            if not supported:raise HTTPException(400,"Nhập link sản phẩm Shopee Việt Nam.")
            with self.lock:
                runs=self.s.all_rows("campaigns")
                for item in runs:
                    if item.get("publication"):
                        if item["id"] == str(body.request_id):
                            raise HTTPException(409, "Mã lần gửi đã được sử dụng.")
                        continue
                    same_input = item.get("project_id") == str(body.project_id) if source else item["url"] == link
                    if item["id"] == str(body.request_id) or (same_input and item["status"] in {"queued","preparing","rendering","distributing"}):
                        return self.public(item)
                profile=self.profile()
                if body.expected_targets is not None and body.expected_targets != profile["targets"]:
                    raise HTTPException(409, "Kênh nhận vừa thay đổi. Kiểm tra lại danh sách trước khi chạy.")
                if body.expected_profile is not None and body.expected_profile.model_dump() != profile:
                    raise HTTPException(409, "Cấu hình quy trình vừa thay đổi. Tải lại và kiểm tra kịch bản, video và kênh nhận trước khi chạy.")
                for channel in profile["targets"]:
                    if needs:=missing(channel):raise HTTPException(400,channel+" cần "+", ".join(needs))
                if profile["script"]=="openai" and not self.s.health()["openai_text"]:
                    raise HTTPException(400,"Cấu hình OpenAI trước khi chạy.")
                if profile["engine"] == "local" and profile["voice"] != "none":
                    try:
                        check_voice(profile["voice"])
                    except ValueError as exc:
                        raise HTTPException(400, str(exc)) from exc
                if profile["engine"]=="muse":
                    from automation import muse_client
                    provider = os.getenv("MUSE_PROVIDER", "useapi")
                    try:muse_client(provider)
                    except ValueError as ex:raise HTTPException(400,str(ex))
                    if provider != "muse2api":
                        if not profile["muse_account"]:raise HTTPException(400,"Chọn và lưu tài khoản Muse ưu tiên.")
                        if not self.s.get("muse_accounts",profile["muse_account"]).get("enabled",True):raise HTTPException(400,"Tài khoản Muse chưa sẵn sàng.")
                    profile = {**profile, "muse_provider": provider}
                run={"id":str(body.request_id),"url":link,"profile":profile,"status":"queued",
                     "page_id":os.getenv("FACEBOOK_PAGE_ID",""),"created":self.s.now(),
                     "results":{k:{"status":"waiting"} for k in profile["targets"]}}
                if source:
                    run.update(project_id=source["id"], title=source["title"], input_project=source)
                self.s.put("campaigns",run)
                return self.public(run)

        @app.post("/api/campaigns/{run_id}/channels/{channel}/retry")
        def retry(run_id: uuid.UUID, channel: str, body: ChannelAction):
            with self.lock:
                run = self.s.get("campaigns", str(run_id))
                result = self.settled_result(run, channel)
                if body.attempt != result.get("attempt", 1):
                    raise HTTPException(409, "Lần gửi đã thay đổi. Hãy cập nhật kết quả.")
                state = result["status"]
                uncertain = state in {"review", "needs_review"} or (state == "failed" and not result.get("retryable"))
                if channel == "zalo_creator" and state == "manual" and body.decision == "checked_received":
                    result.update(status="confirmed", message="Bạn đã xác nhận đăng trên Zalo Video.")
                    self.finish(run)
                    return self.public(run)
                if uncertain:
                    if body.decision == "retry":
                        raise HTTPException(409, "Kiểm tra kênh trước khi gửi lại.")
                    if channel == "tiktok" and result.get("remote_id"):
                        raise HTTPException(409, "Kiểm tra trạng thái TikTok bằng mã lần gửi.")
                elif not (state in {"failed", "cancelled"} and body.decision == "retry"):
                    raise HTTPException(409, "Kênh này chưa cần gửi lại.")
                if body.decision == "checked_received":
                    result.update(status="confirmed", message="Bạn đã đối chiếu và xác nhận kênh đã nhận.")
                    self.finish(run)
                else:
                    if needs := missing(channel):
                        raise HTTPException(400, "Cần cấu hình " + ", ".join(needs))
                    if channel == "facebook":
                        post = next((p for p in self.s.all_rows("publish_jobs") if p["id"] == run["id"]), None)
                        if post and post["status"] not in {"cancelled", "failed", "needs_review"}:
                            raise HTTPException(409, "Đối chiếu lượt đăng hiện có trong Đăng Facebook Page.")
                    try:
                        self.s.AUTOMATION.source_path(run)
                    except ValueError as ex:
                        raise HTTPException(409, str(ex)) from ex
                    run["results"][channel] = {"status":"waiting", "attempt":body.attempt + 1}
                    self.update(run, status="distributing")
                return self.public(run)

        @app.post("/api/campaigns/{run_id}/channels/{channel}/check")
        def check_delivery(run_id: uuid.UUID, channel: Literal["youtube", "tiktok", "zalo", "facebook"]):
            with self.lock:
                run = self.s.get("campaigns", str(run_id))
                result = self.settled_result(run, channel)
                if channel == "zalo" and result["status"] == "zalo_paused":
                    result.update(status=result.pop("resume_stage"), polls=0, next_check=0,
                                  message="Đang kiểm tra lại với Zalo OA.")
                    self.update(run, status="distributing")
                    return self.public(run)
                allowed = {"youtube":{"uploaded","processing","review"}, "tiktok":{"review","needs_review","processing","inbox"}}
                if channel == "facebook" and run.get("publication") == "long":
                    allowed[channel] = {"uploaded","processing","review","ready"}
                if channel == "zalo" and not run.get("publication"):
                    allowed[channel] = {"accepted", "processing", "review"}
                if not result.get("remote_id") or result["status"] not in allowed.get(channel, set()):
                    raise HTTPException(409, "Chưa có lần gửi cần kiểm tra.")
                try:
                    if channel == "facebook":
                        result.update(facebook_status(run, result["remote_id"]))
                    elif channel == "zalo":
                        result.update(zalo_article_status(result["remote_id"]))
                    else:
                        status = youtube_status if channel == "youtube" else tiktok_status
                        result.update(status(result["remote_id"]))
                except (ValueError, httpx.HTTPError, KeyError, ProviderError) as exc:
                    raise HTTPException(400, "Chưa đọc được trạng thái. Kiểm tra token và quyền của kênh.") from exc
                self.finish(run)
                return self.public(run)

    @staticmethod
    def public(run):
        item = {k:v for k,v in run.items() if k not in {"input_project","request_hash"}}
        item["results"] = {ch:{k:v for k,v in result.items() if k not in {"operation","resume_stage","next_check","polls"}}
                           for ch,result in run["results"].items()}
        return item

    @staticmethod
    def settled_result(run, channel):
        if channel not in run["results"]:
            raise HTTPException(404, "Kênh này chưa được chọn.")
        if run["status"] not in {"partial", "finished"} or not run.get("output"):
            raise HTTPException(409, "Chờ lượt phân phối hoàn tất.")
        return run["results"][channel]

    def prepare(self,run):
        self.update(run,status="preparing")
        try:
            source=run.get("input_project") or resolve(self.s,run["url"])
            title=source["title"]
            # An ordinary product URL does not establish an affiliate relationship.
            fields=dict(source["fields"])
            profile=run["profile"]
            images=[x["image_id"] for x in source["scenes"] if x.get("image_id")] or [source.get("image_id","")]
            if profile["script"] == "saved":
                scenes = [dict(scene) for scene in source.get("scenes", [])]
                if not scenes or any(not (scene.get("text") or "").strip() or scene.get("text", "").strip() == "Điền nội dung đã kiểm chứng cho ảnh sản phẩm này." for scene in scenes):
                    raise ValueError("Dự án chưa có kịch bản đã lưu. Mở dự án, soạn nội dung cảnh và lưu trước khi chạy.")
                # URL input is checked by resolve. A selected project's immutable
                # snapshot bypasses resolve, so validate its actual image files too.
                if run.get("input_project"):
                    for image_id in dict.fromkeys([source.get("image_id", ""), *(scene.get("image_id", "") for scene in scenes)]):
                        if not image_id:
                            continue
                        try:
                            exists = self.s.asset_path(image_id, "image").is_file()
                        except (ValueError, HTTPException, OSError, KeyError):
                            exists = False
                        if not exists:
                            raise ValueError("Ảnh trong kịch bản đã lưu không còn sẵn sàng. Mở dự án, chọn lại ảnh và lưu trước khi chạy.")
            else:
                details = [title, fields.get("Điểm nổi bật") or fields.get("Giá hiển thị") or "Xem các góc chụp sản phẩm.",
                           "Xem chi tiết sản phẩm tại liên kết trong bài."]
                source_scenes = source["scenes"] if source.get("id") else []
                count = len(source_scenes) or max(3, len(images))
                generated = []
                if profile["script"] == "openai":
                    from integrations import openai_script
                    prompt = f"Viết đúng {count} cảnh giới thiệu sản phẩm bằng tiếng Việt theo thứ tự ảnh. Chỉ dùng dữ liệu đã cung cấp, không bịa thông số hoặc trải nghiệm; không tự suy đoán quan hệ tiếp thị liên kết hoặc hoa hồng. Mỗi cảnh có title, text, duration (2–15 giây). " + json.dumps(fields,ensure_ascii=False)
                    generated = openai_script(prompt)["scenes"]
                    if not generated:
                        raise ValueError("Kịch bản trống.")
                    if not source_scenes:
                        count = len(generated)
                scenes = []
                for i in range(count):
                    original = source_scenes[i] if source_scenes else {}
                    scene = {"title":title[:90], "text":details[min(i,2)][:350], "duration":5}
                    if i < len(generated):
                        scene.update(generated[i])
                    if original:
                        scene.update(title=original["title"], duration=original["duration"])
                        if original["text"].strip() and original["text"] != "Điền nội dung đã kiểm chứng cho ảnh sản phẩm này.":
                            scene["text"] = original["text"]
                    scene["image_id"] = original.get("image_id") if original else images[i % len(images)]
                    scenes.append(scene)
            values = {**source, "id":source.get("id") or uuid.uuid4(), "studio":"product", "fields":fields,
                      "scenes":scenes, "voice":profile["voice"] if not source.get("audio_id") else "none"}
            project_model = self.s.Project.model_validate(values)
            project = project_model.model_dump(mode="json") if source.get("id") else self.s.save_project(project_model)
            caption_body, caption_footer = project_caption_parts(project)
            if not caption_footer:
                caption_footer = run["url"].strip()
            if profile["engine"]=="local":
                job=self.s.enqueue_project(project)
            else:
                refs = list(dict.fromkeys(filter(None, images)))
                if len(refs) > 9:
                    raise ValueError("Muse hỗ trợ tối đa 9 ảnh tham chiếu. Chọn FFmpeg để dùng toàn bộ ảnh.")
                job={"id":run["id"],"project_id":project["id"],"title":title,"status":"queued","created":self.s.now(),
                     "snapshot":project,"caption_body":caption_body,"caption_footer":caption_footer,"ai_generated":True,
                     "prompt":"Tạo video giới thiệu sản phẩm dọc 9:16 từ ảnh sản phẩm. "+" ".join(s["text"] for s in scenes),
                     "refs":refs,"account_id":profile["muse_account"],"rotate":profile["rotate"],
                     "provider":profile.get("muse_provider", "useapi"),"ratio":project["ratio"]}
                self.s.put("muse_jobs",job)
            self.update(run,status="rendering",project_id=project["id"],job_id=job["id"],source=profile["engine"],
                        title=title,caption_body=caption_body,caption_footer=caption_footer,
                        caption=fit_caption(caption_body,caption_footer))
        except Exception as ex:
            self.update(run,status="failed",message=safe_error(ex))
    def tick(self):
        for run in reversed(self.s.all_rows("campaigns")):
            if run["status"]=="queued":
                self.update(run,status="preparing")
                self.pool.submit(self.prepare,run)
            elif run["status"]=="rendering":
                job=self.s.get("jobs" if run["source"]=="local" else "muse_jobs",run["job_id"])
                if job["status"]=="done":
                    self.update(run,status="distributing",output=job["output"])
                elif job["status"] in {"failed","needs_review","interrupted"}:
                    self.update(run,status="failed",message=job.get("message","Lỗi tạo video"))
            elif run["status"]=="distributing":
                self.advance(run)
    def advance(self,run):
        for channel,result in run["results"].items():
            if result["status"]=="facebook_queue":
                post=self.s.get("publish_jobs",run["id"])
                if post["status"] in {"published","failed","needs_review","cancelled"}:
                    state = post["status"]
                    if state == "failed" and post.get("video_id"):
                        state = "review"
                    result.update(status=state, message=post["message"], remote_id=post.get("video_id"),
                                  retryable=state == "failed")
                    self.s.put("campaigns",run)
            elif result["status"] in {"zalo_convert","zalo_verify"}:
                if time.time() < result.get("next_check", 0):
                    continue
                stage = result["status"]
                result["polls"] = result.get("polls", 0) + 1
                result["next_check"] = time.time() + 30
                try:
                    advance_zalo(run, result, lambda: self.s.put("campaigns", run))
                except (httpx.HTTPError, ValueError, KeyError):
                    if result["status"] == "sending":
                        result.update(status="review", message="Chưa rõ Zalo OA đã tạo bài chưa. Kiểm tra trên OA trước khi gửi lại.")
                    else:
                        result["message"] = "Đang chờ phản hồi của Zalo OA."
                if result["status"] == stage and result["polls"] >= 120:
                    result.update(status="zalo_paused", resume_stage=stage, message="Zalo OA chưa xác nhận. Bấm kiểm tra để tiếp tục.")
                self.s.put("campaigns", run)
            elif result["status"]=="waiting":
                result["status"]="sending"
                self.s.put("campaigns",run)
                try:
                    if channel == "zalo_creator":
                        result.update(status="manual", message="Tải MP4 và mở Zalo Video Creator Center để hoàn tất đăng.")
                        self.s.put("campaigns", run)
                        continue
                    if needs := missing(channel):
                        raise DeliveryRejected("Cần cấu hình " + ", ".join(needs))
                    caption = destination_caption(run, channel)
                    path=self.s.AUTOMATION.source_path(run)
                    if channel=="facebook" and run.get("publication")=="long":
                        result.update(upload_facebook_video(path, {**run, "caption":caption}))
                    elif channel=="zalo" and run.get("publication"):
                        result.update(upload_zalo_video(path))
                    elif channel=="facebook":
                        self.s.AUTOMATION.validate_reel(path)
                        with path.open("rb") as stream:
                            checksum=hashlib.file_digest(stream,"sha256").hexdigest()
                        self.s.put("publish_jobs",dict(id=run["id"],source=run["source"],job_id=run["job_id"],caption=caption,
                                   ai_generated=run["profile"].get("ai_generated", True),page_id=run["page_id"],sha256=checksum,
                                   at=self.s.now(),status="scheduled",message="Đã duyệt qua nút chạy quy trình."))
                        result.update(status="facebook_queue",message="Chờ Page xác nhận")
                    else:
                        args = (channel,path,run["title"],caption,run["profile"])
                        if channel == "tiktok":
                            def checkpoint(publish_id):
                                result["remote_id"] = publish_id
                                self.s.put("campaigns", run)
                            result.update(deliver(*args, checkpoint=checkpoint))
                        else:
                            result.update(deliver(*args))
                except Exception as ex:
                    rejected = isinstance(ex, DeliveryRejected) or (
                        isinstance(ex, httpx.HTTPStatusError) and ex.response.status_code in {401,403,413,429})
                    retryable = rejected and not result.get("remote_id")
                    result.update(status="failed" if retryable else "review", retryable=retryable, message=safe_error(ex))
                self.s.put("campaigns",run)
                return
        self.finish(run)

    def finish(self, run):
        states={r["status"] for r in run["results"].values()}
        if not states.intersection({"waiting","sending","facebook_queue","zalo_convert","zalo_verify"}):
            def complete(channel, result):
                state = result["status"]
                return state in {"published", "confirmed"} or (channel == "drive" and state == "uploaded") or (channel == "youtube" and state == "ready")
            self.update(run,status="finished" if all(complete(channel, result) for channel, result in run["results"].items()) else "partial")

def safe_error(ex):
    if isinstance(ex,HTTPException):return str(ex.detail)[:240]
    if isinstance(ex,httpx.HTTPStatusError):return f"HTTP {ex.response.status_code}. Kiểm tra dữ liệu và quyền tại dịch vụ."
    if isinstance(ex,ValueError) and not hasattr(ex,"errors"):return str(ex)[:240]
    return "Không hoàn tất yêu cầu. Kiểm tra kết nối và dữ liệu nguồn."
