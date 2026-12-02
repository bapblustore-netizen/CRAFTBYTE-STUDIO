"""Persistent one-link campaigns. Rendering and delivery have separate checkpoints."""
import hashlib
import json
import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field
import httpx
from destinations import REQUIRED, missing, deliver
from voices import Voice, check_voice
from product_input import resolve, valid

class Profile(BaseModel):
    targets: list[Literal["facebook","youtube","tiktok","zalo","drive"]]=Field(default_factory=list,max_length=5)
    script: Literal["template","openai"]="template"
    engine: Literal["local","muse"]="local"
    voice: Voice="none"
    visibility: Literal["private","unlisted","public"]="private"
    folder: str=Field(default="",max_length=200)
    muse_account: str=""
    rotate: bool=False

class Launch(BaseModel):
    url: str=Field(min_length=10,max_length=2048)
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
        def overview():
            return {"profile":self.profile(),"missing":{k:missing(k) for k in REQUIRED},
                    "runs":self.s.all_rows("campaigns")[:50]}
        @app.put("/api/campaigns/profile")
        def save(body:Profile):
            return self.s.put("campaign_profiles",{"id":"default",**body.model_dump()})
        @app.post("/api/campaigns")
        def launch(body:Launch):
            link=body.url.strip()
            try: supported=valid(link)
            except ValueError:supported=False
            if not supported:raise HTTPException(400,"Nhập link sản phẩm Shopee Việt Nam.")
            with self.lock:
                runs=self.s.all_rows("campaigns")
                for item in runs:
                    if item["id"]==str(body.request_id) or (item["url"]==link and item["status"] in {"queued","preparing","rendering","distributing"}):
                        return item
                profile=self.profile()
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
                self.s.put("campaigns",run)
                return run

    def prepare(self,run):
        self.update(run,status="preparing")
        try:
            source=resolve(self.s,run["url"])
            title=source["title"]
            fields={**source["fields"],"Link affiliate":source["fields"].get("Link affiliate") or run["url"]}
            profile=run["profile"]
            images=[x["image_id"] for x in source["scenes"] if x.get("image_id")] or [source.get("image_id","")]
            if profile["script"]=="openai":
                from integrations import openai_script
                prompt="Viết 3–6 cảnh affiliate tiếng Việt, chỉ dùng dữ liệu sau, không bịa thông số hoặc trải nghiệm. Mỗi cảnh có title, text, duration (2–15 giây). Dữ liệu: "+json.dumps(fields,ensure_ascii=False)
                scenes=openai_script(prompt)["scenes"]
            else:
                details=[title,fields.get("Điểm nổi bật") or fields.get("Giá hiển thị") or "Xem các góc chụp sản phẩm.", "Xem chi tiết sản phẩm tại liên kết trong bài."]
                scenes=[{"title":title[:90],"text":details[min(i,len(details)-1)][:350],"duration":5} for i in range(max(3,len(images)))]
            if not scenes:raise ValueError("Kịch bản trống.")
            for i,scene in enumerate(scenes):scene["image_id"]=images[i%len(images)]
            project=self.s.save_project(self.s.Project(id=uuid.uuid4(),studio="product",title=title,fields=fields,scenes=scenes,
                                                       image_id=images[0],voice=profile["voice"]))
            if profile["engine"]=="local":
                job=self.s.create_job(self.s.JobRequest(project_id=project["id"]))
            else:
                job={"id":run["id"],"project_id":project["id"],"title":title,"status":"queued","created":self.s.now(),
                     "prompt":"Tạo video affiliate dọc 9:16 từ ảnh sản phẩm. "+" ".join(s["text"] for s in scenes),
                     "refs":list(dict.fromkeys(filter(None,images)))[:9],"account_id":profile["muse_account"],"rotate":profile["rotate"],
                     "provider":profile.get("muse_provider", "useapi"),"ratio":"9:16"}
                self.s.put("muse_jobs",job)
            self.update(run,status="rendering",project_id=project["id"],job_id=job["id"],source=profile["engine"],
                        title=title,caption=title+"\n"+"\n".join(s["text"] for s in scenes)+"\n"+fields["Link affiliate"]+"\nCó liên kết tiếp thị.")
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
                    result.update(status=post["status"],message=post["message"],remote_id=post.get("video_id"))
                    self.s.put("campaigns",run)
            elif result["status"]=="waiting":
                result["status"]="sending"
                self.s.put("campaigns",run)
                try:
                    path=self.s.AUTOMATION.source_path(run)
                    if channel=="facebook":
                        self.s.AUTOMATION.validate_reel(path)
                        with path.open("rb") as stream:
                            checksum=hashlib.file_digest(stream,"sha256").hexdigest()
                        self.s.put("publish_jobs",dict(id=run["id"],source=run["source"],job_id=run["job_id"],caption=run["caption"][:2200],
                                   ai_generated=True,page_id=run["page_id"],sha256=checksum,
                                   at=self.s.now(),status="scheduled",message="Đã duyệt qua nút chạy quy trình."))
                        result.update(status="facebook_queue",message="Chờ Page xác nhận")
                    else:
                        result.update(deliver(channel,path,run["title"],run["caption"],run["profile"]))
                except Exception as ex:
                    result.update(status="review",message=safe_error(ex))
                self.s.put("campaigns",run)
                return
        states={r["status"] for r in run["results"].values()}
        if not states.intersection({"waiting","sending","facebook_queue"}):
            self.update(run,status="partial" if states.intersection({"review","failed","cancelled","needs_review"}) else "finished")

def safe_error(ex):
    if isinstance(ex,HTTPException):return str(ex.detail)[:240]
    if isinstance(ex,httpx.HTTPStatusError):return f"HTTP {ex.response.status_code}. Kiểm tra dữ liệu và quyền tại dịch vụ."
    if isinstance(ex,ValueError) and not hasattr(ex,"errors"):return str(ex)[:240]
    return "Không hoàn tất yêu cầu. Kiểm tra kết nối và dữ liệu nguồn."
