"""A saved Google Flow handoff never renders; a returned clip is real local media."""
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

TMP = tempfile.TemporaryDirectory(prefix="craftbyte-flow-test-")
os.environ["CRAFTBYTE_DATA_DIR"] = TMP.name
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class FlowHandoffTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # No lifespan: this test needs project/media endpoints, not background
        # campaign workers or provider configuration.
        server.init_db()
        cls.client = TestClient(server.app)
        cls.video_bytes = (Path(__file__).resolve().parents[1] / "examples/affiliate-demo.mp4").read_bytes()
        image = io.BytesIO()
        Image.new("RGB", (100, 140), "#999966").save(image, format="JPEG")
        reply = cls.client.post("/api/assets", files={"file":("product.jpg", image.getvalue(), "image/jpeg")})
        assert reply.status_code == 200, reply.text
        cls.picture = reply.json()["id"]

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        TMP.cleanup()

    def project(self, **changes):
        item = dict(id=str(uuid.uuid4()), studio="flow", root_id=str(uuid.uuid4()),
                    title="Google Flow · dự án đã chuẩn bị", image_id=self.picture,
                    fields={"Tên kịch bản":"Google Flow · dự án đã chuẩn bị",
                            "Ý tưởng":"Ghi chú cũ vẫn được giữ.",
                            "Prompt chuyển động":"Use the real product reference; preserve packaging and labels.",
                            "URL dự án Google Flow":"https://flow.google.com/project/c2ba6aa2-0ce5-462d-aa4d-810e69e1c75e",
                            "Ghi chú lần thử":"Chưa có MP4.",
                            "URL nguồn":"https://shopee.vn/product/1/2",
                            "Link sản phẩm":"https://shopee.vn/product/1/2",
                            "Link affiliate":"https://s.shopee.vn/fixture-affiliate"},
                    scenes=[{"title":"Cảnh đã duyệt", "text":"Nội dung cũ không bị thay thế.",
                             "duration":8, "image_id":self.picture}],
                    product_data={"shop_id":"1", "item_id":"2"})
        item.update(changes)
        return item

    def upload_video(self, filename="flow.mp4"):
        reply = self.client.post("/api/assets", files={"file":(filename, self.video_bytes, "video/mp4")})
        self.assertEqual(reply.status_code, 200, reply.text)
        return reply.json()

    def test_flow_save_preserves_legacy_source_and_never_queues_render(self):
        project = self.project()
        before = server.all_rows("jobs")
        with patch.object(server.POOL, "submit") as submit:
            response = self.client.post("/api/projects", json=project)
            self.assertEqual(response.status_code, 200, response.text)
            stored = response.json()
            for key in ("fields", "root_id", "scenes", "image_id", "product_data"):
                self.assertEqual(stored[key], project[key])
            self.assertEqual(server.CATALOG["flow"]["engine"], "planning")
            response = self.client.post("/api/jobs", json={"project_id":stored["id"]})
            self.assertEqual(response.status_code, 400, response.text)
            submit.assert_not_called()
        self.assertEqual(server.all_rows("jobs"), before)

    def test_flow_url_boundary(self):
        for value in ("", "https://flow.google.com/", "https://flow.google.com",
                      "https://flow.google.com/project/c2ba6aa2-0ce5-462d-aa4d-810e69e1c75e"):
            project = self.project()
            project["fields"]["URL dự án Google Flow"] = value
            self.assertEqual(self.client.post("/api/projects", json=project).status_code, 200, value)
        for value in ("http://flow.google.com/", "https://flow.google.com@evil.example/",
                      "https://flow.google.com:444/", "https://user:pass@flow.google.com/",
                      "https://flow.google.com/?token=private", "https://flow.google.com/project/not-a-uuid",
                      "https://evil.example/project/c2ba6aa2-0ce5-462d-aa4d-810e69e1c75e",
                      "javascript:alert(1)"):
            project = self.project()
            project["fields"]["URL dự án Google Flow"] = value
            response = self.client.post("/api/projects", json=project)
            self.assertEqual(response.status_code, 400, value)
            self.assertNotIn(project["id"], {item["id"] for item in server.all_rows("projects")})

    def test_returned_mp4_is_attached_without_render_or_publication(self):
        asset = self.upload_video()
        self.assertEqual(asset["kind"], "video")
        self.assertGreater(asset["duration"], 0)
        self.assertGreater(asset["width"], 0)
        self.assertGreater(asset["height"], 0)
        project = self.project(video_id=asset["id"])
        with patch.object(server.POOL, "submit") as submit:
            response = self.client.post("/api/projects", json=project)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["video_id"], asset["id"])
            self.assertEqual(response.json()["fields"]["Link affiliate"], project["fields"]["Link affiliate"])
            submit.assert_not_called()
        media = self.client.get(asset["url"])
        self.assertEqual(media.status_code, 200)
        self.assertEqual(media.content, self.video_bytes, "a Flow handoff must preserve the uploaded MP4 bytes")

    def test_invalid_or_missing_returned_video_is_not_saved(self):
        for asset_id in (self.picture, str(uuid.uuid4())):
            response = self.client.post("/api/projects", json=self.project(video_id=asset_id))
            self.assertEqual(response.status_code, 400, response.text)
        non_mp4 = self.upload_video("different.webm")
        self.assertEqual(self.client.post("/api/projects", json=self.project(video_id=non_mp4["id"])).status_code, 400)
        missing = self.upload_video()
        (server.DATA / "assets" / missing["file"]).unlink()
        self.assertEqual(self.client.post("/api/projects", json=self.project(video_id=missing["id"])).status_code, 400)

    def test_fake_video_and_cover_art_are_rejected_without_persisting(self):
        before = {item["id"] for item in server.all_rows("assets")}
        before_files = {path.name for path in (server.DATA / "assets").iterdir()}
        response = self.client.post("/api/assets", files={"file":("fake.mp4", b"not a video", "video/mp4")})
        self.assertEqual(response.status_code, 415, response.text)
        metadata = {"format":{"duration":"5","format_name":"mov,mp4"},
                    "streams":[{"codec_type":"video","width":500,"height":500,"disposition":{"attached_pic":1}}]}
        with patch("media.probe", return_value=metadata):
            response = self.client.post("/api/assets", files={"file":("cover.mp4", self.video_bytes, "video/mp4")})
            self.assertEqual(response.status_code, 415, response.text)
        self.assertEqual({item["id"] for item in server.all_rows("assets")}, before)
        self.assertEqual({path.name for path in (server.DATA / "assets").iterdir()}, before_files)

    def test_handoff_keeps_local_host_and_origin_boundary(self):
        self.assertEqual(self.client.post("/api/projects", json=self.project(), headers={"host":"evil.example"}).status_code, 403)
        self.assertEqual(self.client.post("/api/projects", json=self.project(), headers={"origin":"https://evil.example"}).status_code, 403)


if __name__ == "__main__":
    unittest.main(verbosity=2)
