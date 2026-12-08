"""Exercise real media handoffs without contacting any paid provider."""
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

TMP = tempfile.TemporaryDirectory(prefix="studio-handoff-")
os.environ["CRAFTBYTE_DATA_DIR"] = str(Path(TMP.name) / "data")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server
from integrations import MuseAPI


class HandoffIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(server.app)
        cls.client.__enter__()
        server.AUTOMATION.stop.set()
        cls.video_file = Path(TMP.name) / "flow-result.mp4"
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "color=c=green:s=160x240:d=1",
            "-an", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p",
            str(cls.video_file),
        ], check=True)
        response = cls.client.post("/api/assets", files={
            "file": ("flow-result.mp4", cls.video_file.read_bytes(), "video/mp4")
        })
        response.raise_for_status()
        cls.video = response.json()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        TMP.cleanup()

    def project(self, studio="flow", **changes):
        value = {
            "id": str(uuid.uuid4()), "studio": studio, "title": "Sản phẩm thử",
            "fields": {}, "scenes": [{"title": "Cảnh thử", "text": "Nội dung đã duyệt.", "duration": 8}],
        }
        value.update(changes)
        return value

    def test_flow_saves_real_video_and_remains_a_planning_step(self):
        project = self.project(video_id=self.video["id"], fields={
            "URL dự án Google Flow": "https://flow.google.com/project/" + str(uuid.uuid4()),
            "Link affiliate": "https://s.shopee.vn/test-link",
            "Link sản phẩm": "https://shopee.vn/product/10/20",
            "Ý tưởng": "Bản nháp cũ vẫn còn.",
        })
        saved = self.client.post("/api/projects", json=project)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["fields"], project["fields"])
        self.assertEqual(saved.json()["video_id"], self.video["id"])
        self.assertAlmostEqual(self.video["duration"], 1, delta=.1)
        self.assertEqual((self.video["width"], self.video["height"]), (160, 240))
        self.assertIn("created", self.video)
        self.assertFalse(self.video["has_audio"])
        attached = server.get('assets', self.video['id'])
        self.assertTrue(attached['ai_generated'])
        self.assertFalse(attached['has_audio'])
        with patch.object(server.POOL, "submit") as submit:
            response = self.client.post("/api/jobs", json={"project_id": project["id"]})
        self.assertEqual(response.status_code, 400)
        submit.assert_not_called()

    def test_flow_rejects_wrong_destination_and_false_completed_video(self):
        for url in [
            "javascript:alert(1)", "https://flow.google.com.evil.example/project/abc",
            "https://name:password@flow.google.com/", "http://flow.google.com/",
            "https://flow.google.com:8443/",
        ]:
            response = self.client.post("/api/projects", json=self.project(fields={
                "URL dự án Google Flow": url
            }))
            self.assertEqual(response.status_code, 400, url)
        missing = self.client.post("/api/projects", json=self.project(video_id=str(uuid.uuid4())))
        self.assertEqual(missing.status_code, 400)
        fake_id = str(uuid.uuid4())
        fake_file = server.DATA / "assets" / (fake_id + ".mp4")
        fake_file.write_bytes(b"this is not a video")
        server.put("assets", {"id": fake_id, "kind": "video", "file": fake_file.name})
        fake = self.client.post("/api/projects", json=self.project(video_id=fake_id))
        self.assertEqual(fake.status_code, 400)

    def test_invalid_upload_is_reported_and_leaves_no_asset(self):
        before = {p.name for p in (server.DATA / "assets").iterdir()}
        ids = {a["id"] for a in server.all_rows("assets")}
        response = self.client.post("/api/assets", files={
            "file": ("not-a-video.mp4", b"not media", "video/mp4")
        })
        self.assertEqual(response.status_code, 415)
        self.assertEqual(before, {p.name for p in (server.DATA / "assets").iterdir()})
        self.assertEqual(ids, {a["id"] for a in server.all_rows("assets")})

    def test_cover_art_is_not_accepted_as_a_video_stream(self):
        fake_probe = {"format": {"duration": "2"}, "streams": [
            {"codec_type": "video", "width": 200, "height": 200,
             "disposition": {"attached_pic": 1}}
        ]}
        with patch("media.probe", return_value=fake_probe):
            with self.assertRaises(ValueError):
                server.media_metadata(self.video_file, "video")

    def test_linked_output_retains_snapshot_caption_and_project_identity(self):
        root_id, job_id = str(uuid.uuid4()), str(uuid.uuid4())
        project = self.project("clip", root_id=root_id, fields={
            "Link sản phẩm": "https://shopee.vn/product/10/20",
            "Link affiliate": "https://s.shopee.vn/original",
        })
        saved = self.client.post("/api/projects", json=project).json()
        output_dir = server.DATA / "outputs" / job_id
        output_dir.mkdir()
        output = output_dir / "clip.mp4"
        output.write_bytes(self.video_file.read_bytes())
        job = {"id": job_id, "project_id": project["id"], "title": project["title"],
               "status": "done", "kind": "video", "created": server.now(), "snapshot": saved,
               "output": "/media/outputs/" + job_id + "/clip.mp4"}
        server.put("jobs", job)
        saved["fields"]["Link affiliate"] = "https://s.shopee.vn/later-edit"
        self.client.post("/api/projects", json=saved).raise_for_status()
        response = self.client.post("/api/linked-assets/jobs/" + job_id)
        self.assertEqual(response.status_code, 200, response.text)
        asset = response.json()
        self.assertEqual(asset["project_id"], project["id"])
        self.assertEqual(asset["root_id"], root_id)
        self.assertIn("https://s.shopee.vn/original", asset["caption_footer"])
        self.assertNotIn("later-edit", asset["caption_footer"])
        self.assertIn("Có liên kết tiếp thị.", asset["caption_footer"])
        self.assertAlmostEqual(asset["duration"], 1, delta=.1)
        again = self.client.post("/api/linked-assets/jobs/" + job_id).json()
        self.assertEqual(again["id"], asset["id"])
        listed = next(j for j in self.client.get("/api/jobs").json() if j["id"] == job_id)
        self.assertNotIn("snapshot", listed)
        self.assertEqual(listed["caption_footer"], asset["caption_footer"])

    def test_audio_track_is_detected_in_real_mp4(self):
        voiced = Path(TMP.name) / 'with-audio.mp4'
        subprocess.run([
            'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y',
            '-i', str(self.video_file), '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
            '-c:v', 'copy', '-c:a', 'aac', '-shortest', str(voiced),
        ], check=True)
        response = self.client.post('/api/assets', files={
            'file': ('with-audio.mp4', voiced.read_bytes(), 'video/mp4')
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertTrue(response.json()['has_audio'])

    def test_png_ai_output_has_correct_mime_for_both_adapters(self):
        source_job = str(uuid.uuid4())
        output_dir = server.DATA / "outputs" / source_job
        output_dir.mkdir()
        path = output_dir / "image.png"
        Image.new("RGB", (32, 32), "green").save(path)
        asset_id = str(uuid.uuid4())
        server.put("assets", {"id": asset_id, "kind": "image", "output_job": source_job,
                              "file": "image.png"})
        project = self.project("images", image_id=asset_id)
        saved = self.client.post("/api/projects", json=project).json()
        job_id = str(uuid.uuid4())
        server.put("jobs", {"id": job_id, "project_id": saved["id"], "title": saved["title"],
                            "engine": "image", "status": "queued", "created": server.now(),
                            "snapshot": saved})
        result = [{"inlineData": {"mimeType": "image/png",
                   "data": base64.b64encode(path.read_bytes()).decode()}}]
        with patch.object(server, "gemini", return_value=result) as provider:
            server.process_job(job_id)
        self.assertEqual(server.get("jobs", job_id)["status"], "done")
        reference = provider.call_args.args[0][1]["inlineData"]
        self.assertEqual(reference["mimeType"], "image/png")
        self.assertTrue(base64.b64decode(reference["data"]).startswith(b"\x89PNG"))
        with patch.dict(os.environ, {"MUSE_PROVIDER": "useapi", "USEAPI_TOKEN": "fixture-only"}):
            adapter = MuseAPI()
        with patch.object(adapter, "_upload", return_value="fixture-asset") as upload:
            self.assertEqual(adapter.upload(path, "fixture@example.test"), "fixture-asset")
        with Image.open(io.BytesIO(upload.call_args.args[0])) as image:
            self.assertEqual(image.format, "JPEG")
            self.assertEqual(image.size, (32, 32))


if __name__ == "__main__":
    unittest.main(verbosity=2)
