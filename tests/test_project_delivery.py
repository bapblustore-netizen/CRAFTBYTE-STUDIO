"""The extension project, render and channel retries share one durable run."""
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

tmp = tempfile.TemporaryDirectory()
os.environ["CRAFTBYTE_DATA_DIR"] = tmp.name
import server
import destinations


class ProjectDeliveryTest(unittest.TestCase):
    def test_import_render_reconcile_and_retry(self):
        with TestClient(server.app) as client, patch.dict(os.environ, YOUTUBE_ACCESS_TOKEN="fixture"):
            server.AUTOMATION.stop.set()
            saved = client.put("/api/settings/ai", json={"TIKTOK_ACCESS_TOKEN":"test-fixture-only"})
            self.assertEqual(saved.status_code, 200)
            self.assertNotIn("test-fixture-only", saved.text)
            images = []
            for colour in ("red", "blue"):
                buf = io.BytesIO()
                Image.new("RGB", (80, 80), colour).save(buf, format="PNG")
                images.append(("images", (colour + ".png", buf.getvalue(), "image/png")))
            affiliate = "https://s.shopee.vn/ref-test"
            meta = {"import_id":str(uuid.uuid4()), "url":"https://shopee.vn/product/1/2",
                    "title":"Sản phẩm thử", "affiliate_url":affiliate, "price":"50.000 đ"}
            key = client.post("/api/extension/pairing").json()["token"]
            response = client.post("/api/extension/import", headers={"X-Craftbyte-Key":key},
                                   data={"metadata":json.dumps(meta)}, files=images)
            self.assertEqual(response.status_code, 200, response.text)
            project = response.json()
            project["scenes"].reverse()
            project["scenes"][0]["text"] = "Lời do người dùng chỉnh sửa."
            for scene in project["scenes"]:
                scene["duration"] = 2
            client.post("/api/projects", json=project).raise_for_status()
            channels = ["tiktok", "youtube"]
            client.put("/api/campaigns/profile", json={"targets":channels}).raise_for_status()
            req = {"project_id":project["id"], "request_id":str(uuid.uuid4()), "expected_targets":channels}
            self.assertEqual(client.post("/api/campaigns", json={**req,"expected_targets":[]}).status_code,409)
            run = client.post("/api/campaigns", json=req).json()
            self.assertEqual(run["project_id"], project["id"])
            self.assertNotIn("input_project", run)
            self.assertEqual(client.post("/api/campaigns", json={**req,"request_id":str(uuid.uuid4())}).json()["id"], run["id"])
            with patch("campaigns.resolve", side_effect=AssertionError("project must not be scraped")):
                server.CAMPAIGNS.tick()
                server.CAMPAIGNS.pool.submit(lambda:None).result(timeout=20)
            server.POOL.submit(lambda:None).result(timeout=45)
            job, = server.all_rows("jobs")
            self.assertEqual(job["project_id"], project["id"])
            self.assertEqual([s["image_id"] for s in job["snapshot"]["scenes"]], [s["image_id"] for s in project["scenes"]])
            self.assertEqual(job["snapshot"]["scenes"][0]["text"], project["scenes"][0]["text"])
            self.assertEqual(job["snapshot"]["fields"]["Link affiliate"], affiliate)
            self.assertEqual(len(server.all_rows("projects")), 1)
            server.CAMPAIGNS.tick()
            # Lose the reply to TikTok's upload AFTER the publish ID was recorded.
            original = destinations.deliver
            uploads = []
            youtube_attempts = []
            def transport(request):
                if request.url.path.endswith("/init/"):
                    return httpx.Response(200, json={"error":{"code":"ok"}, "data":{
                        "publish_id":"tiktok-test-id", "upload_url":"https://open-upload.tiktokapis.com/video/"}})
                uploads.append(request.url.path)
                raise httpx.ReadTimeout("fixture", request=request)
            http_client = httpx.Client(transport=httpx.MockTransport(transport))
            def send(channel, path, *args, **kwargs):
                if channel == "youtube":
                    youtube_attempts.append(path)
                    if len(youtube_attempts) == 1:
                        raise destinations.DeliveryRejected("Token hết hạn")
                    return {"status":"uploaded","message":"YouTube đã tiếp nhận"}
                with patch("destinations.httpx.Client", return_value=http_client):
                    return original(channel, path, *args, **kwargs)
            endpoint = "/api/campaigns/" + run["id"] + "/channels/"
            with patch("campaigns.deliver", side_effect=send):
                for _ in range(3):
                    server.CAMPAIGNS.tick()
                result = client.get("/api/campaigns", params={"project_id":project["id"]}).json()["runs"][0]
                self.assertEqual(result["status"],"partial")
                self.assertEqual(result["results"]["tiktok"]["remote_id"],"tiktok-test-id")
                self.assertEqual(result["results"]["tiktok"]["status"],"review")
                self.assertEqual(client.post(endpoint+"tiktok/retry", json={"decision":"checked_absent"}).status_code,409)
                def lookup(url, **kwargs):
                    self.assertEqual(kwargs["json"], {"publish_id":"tiktok-test-id"})
                    return httpx.Response(200, request=httpx.Request("POST",url),
                                          json={"error":{"code":"ok"}, "data":{"status":"SEND_TO_USER_INBOX"}})
                with patch("destinations.httpx.post", side_effect=lookup):
                    result = client.post(endpoint+"tiktok/check").json()
                    self.assertEqual(result["results"]["tiktok"]["status"],"inbox")
                client.post(endpoint+"youtube/retry", json={"attempt":1}).raise_for_status()
                for _ in range(2):
                    server.CAMPAIGNS.tick()
                self.assertEqual(client.post(endpoint+"youtube/retry", json={"attempt":1}).status_code,409)
                self.assertEqual(uploads, ["/video/"])
                self.assertEqual(youtube_attempts, [youtube_attempts[0]] * 2)
                self.assertEqual(len(server.all_rows("jobs")), 1)
                self.assertEqual(server.get("campaigns",run["id"])["status"], "partial",
                                 "TikTok inbox and YouTube upload still require final confirmation")

    def test_tiktok_rejection_retries_only_tiktok(self):
        # This fixture represents an existing MP4 and a previous successful Drive upload.
        server.init_db()
        server.CAMPAIGNS.init()
        run_id, job_id = str(uuid.uuid4()), str(uuid.uuid4())
        out = server.DATA / "outputs" / job_id / "video.mp4"
        out.parent.mkdir(parents=True)
        out.write_bytes(b"rendered fixture")
        output = "/media/outputs/" + job_id + "/video.mp4"
        server.put("jobs", {"id":job_id, "status":"done", "kind":"video", "output":output})
        run = {"id":run_id, "status":"partial", "source":"local", "job_id":job_id, "output":output,
               "profile":{}, "title":"Sản phẩm", "caption":"Mẫu",
               "results":{"drive":{"status":"uploaded","remote_id":"drive-ok"},
                          "tiktok":{"status":"review","remote_id":"old-attempt"}}}
        server.put("campaigns", run)
        url = "/api/campaigns/" + run_id + "/channels/tiktok/"
        client = TestClient(server.app)
        with patch.dict(os.environ, TIKTOK_ACCESS_TOKEN="test-only"):
            failure = httpx.Response(200, request=httpx.Request("POST","https://example.test"),
                                     json={"error":{"code":"ok"},"data":{"status":"FAILED","fail_reason":"internal"}})
            with patch("destinations.httpx.post", return_value=failure):
                self.assertEqual(client.post(url+"check").json()["results"]["tiktok"]["status"], "failed")
            client.post(url+"retry", json={"attempt":1}).raise_for_status()
            with patch("campaigns.deliver", return_value={"status":"processing","remote_id":"new-attempt"}) as send:
                server.CAMPAIGNS.tick()
                server.CAMPAIGNS.tick()
                self.assertEqual(send.call_count, 1)
                self.assertEqual(send.call_args.args[:2], ("tiktok", out))
            result = server.get("campaigns",run_id)["results"]
            self.assertEqual(result["drive"], run["results"]["drive"])
            self.assertEqual(result["tiktok"]["attempt"], 2)
            self.assertEqual(result["tiktok"]["remote_id"], "new-attempt")
            self.assertEqual(client.post(url+"retry", json={"attempt":1}).status_code, 409)
        client.close()
