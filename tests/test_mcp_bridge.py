"""The VPS bridge shares real projects, rejects stale writes and only trims locally."""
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

TMP = tempfile.TemporaryDirectory(prefix="craftbyte-mcp-bridge-")
os.environ["CRAFTBYTE_DATA_DIR"] = str(Path(TMP.name) / "data")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class MCPBridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server.init_db()
        server.AUTOMATION.init()
        server.CAMPAIGNS.init()
        cls.client = TestClient(server.app)
        picture = io.BytesIO()
        Image.new("RGB", (64, 64), "green").save(picture, format="PNG")
        cls.picture = cls.client.post("/api/assets", files={"file": ("reference.png", picture.getvalue(), "image/png")}).json()
        clip = Path(TMP.name) / "reference.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                        "-f", "lavfi", "-i", "color=c=green:s=160x240:d=2",
                        "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
                        "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(clip)], check=True)
        cls.video = cls.client.post("/api/assets", files={"file": ("reference.mp4", clip.read_bytes(), "video/mp4")}).json()

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        TMP.cleanup()

    def setUp(self):
        with server.connection() as c:
            c.execute("DELETE FROM jobs")

    def project(self, studio="clip", **changes):
        value = dict(id=str(uuid.uuid4()), root_id=str(uuid.uuid4()), studio=studio, title="Clip đã duyệt",
                     voice="none", fields={"Bắt đầu (giây)": "0", "Kết thúc (giây)": "1",
                                           "Link affiliate": "https://s.shopee.vn/test-affiliate", "Ghi chú": "Giữ nguyên"},
                     scenes=[dict(title="Cảnh gốc", text="Lời đã soạn", duration=6.5, image_id=self.picture["id"])],
                     image_id=self.picture["id"], video_id=self.video["id"])
        value.update(changes)
        response = self.client.post("/api/projects", json=value)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def read(self, project):
        reply = self.client.get("/api/mcp-bridge/projects/" + project["id"])
        self.assertEqual(reply.status_code, 200, reply.text)
        return reply.json()

    def intent(self, project, **changes):
        result = dict(project_id=project["id"], expected_revision=self.read(project)["revision"], request_id=str(uuid.uuid4()))
        result.update(changes)
        return result

    def test_reads_the_same_project_assets_and_pipeline(self):
        project = self.project()
        record = self.read(project)
        self.assertEqual(record["project"], server.get("projects", project["id"]))
        self.assertRegex(record["revision"], r"^[0-9a-f]{64}$")
        page = self.client.get("/api/mcp-bridge/projects?studio=clip&limit=1").json()
        self.assertEqual(page["source"], "vps")
        self.assertEqual(len(page["items"]), 1)
        self.assertEqual(self.client.get("/api/mcp-bridge/assets/" + self.video["id"]).json()["asset"]["id"], self.video["id"])
        self.assertEqual(self.client.get("/api/mcp-bridge/assets?limit=1").status_code, 200)
        self.assertEqual(self.client.get("/api/mcp-bridge/projects/" + project["id"] + "/pipeline").json()["project_id"], project["id"])
        self.assertEqual(self.client.get("/api/mcp-bridge/projects?limit=51").status_code, 422)
        self.assertEqual(self.client.get("/api/mcp-bridge/projects?studio=not-an-engine").status_code, 400)

    def test_scenes_update_is_narrow_and_rejects_stale_revision(self):
        project = self.project("product")
        revision = self.read(project)["revision"]
        scenes = [dict(title="Lời mới", text="Nội dung chỉnh bởi chủ dự án.", duration=9.25, image_id=self.picture["id"]),
                  dict(title="Cảnh kết", text="Xem sản phẩm tại nơi bán.", duration=3.5, image_id="")]
        route = "/api/mcp-bridge/projects/" + project["id"] + "/scenes"
        body = dict(expected_revision=revision, scenes=scenes)
        with patch.object(server.POOL, "submit") as submit:
            reply = self.client.patch(route, json=body)
            self.assertEqual(reply.status_code, 200, reply.text)
            result = reply.json()
            self.assertNotEqual(result["revision"], revision)
            self.assertEqual(result["project"]["scenes"], scenes)
            for key in ("title", "root_id", "fields", "voice", "image_id", "video_id", "product_data", "studio"):
                self.assertEqual(result["project"][key], project[key])
            self.assertEqual(self.client.patch(route, json=body).status_code, 409)
            submit.assert_not_called()
        self.assertEqual(server.get("projects", project["id"])["scenes"], scenes)

    def test_scenes_require_explicit_valid_fields_and_real_images(self):
        project = self.project("product")
        route = "/api/mcp-bridge/projects/" + project["id"] + "/scenes"
        body = dict(expected_revision=self.read(project)["revision"], scenes=project["scenes"])
        for scenes in ([], [{"text": "Only text"}], [{**project["scenes"][0], "text": "  "}],
                       [{**project["scenes"][0], "duration": 31}], [{**project["scenes"][0], "url": "https://example.com"}]):
            self.assertEqual(self.client.patch(route, json={**body, "scenes": scenes}).status_code, 422)
        self.assertEqual(self.client.patch(route, json={**body, "voice": "elevenlabs:fixture"}).status_code, 422)
        for image_id, status in ((str(uuid.uuid4()), 404), (self.video["id"], 400)):
            changed = [{**project["scenes"][0], "image_id": image_id}]
            self.assertEqual(self.client.patch(route, json={**body, "scenes": changed}).status_code, status)
        self.assertEqual(server.get("projects", project["id"]), {key: value for key, value in project.items() if key != "revision"})

    def test_browser_edit_is_not_overwritten_by_old_revision(self):
        project = self.project("product")
        revision = self.read(project)["revision"]
        changed = {**project, "title": "Chủ dự án vừa sửa trên VPS"}
        self.client.post("/api/projects", json=changed).raise_for_status()
        reply = self.client.patch("/api/mcp-bridge/projects/" + project["id"] + "/scenes",
                                  json=dict(expected_revision=revision, scenes=project["scenes"]))
        self.assertEqual(reply.status_code, 409)
        self.assertEqual(server.get("projects", project["id"])["title"], changed["title"])

    def test_old_browser_cannot_overwrite_scenes_after_mcp_and_current_revision_can_save(self):
        project = self.project("product")
        self.assertNotIn("revision", server.get("projects", project["id"]))
        self.assertEqual(self.read(project)["revision"], project["revision"])
        scenes = [{**project["scenes"][0], "text": "Kịch bản mới từ MCP"}]
        response = self.client.patch("/api/mcp-bridge/projects/" + project["id"] + "/scenes",
                                     json=dict(expected_revision=project["revision"], scenes=scenes))
        self.assertEqual(response.status_code, 200, response.text)
        stale = {**project, "title": "Tab cũ đổi tiêu đề"}
        self.assertEqual(self.client.post("/api/projects", json=stale).status_code, 409)
        legacy = {key: value for key, value in stale.items() if key != "revision"}
        self.assertEqual(self.client.post("/api/projects", json=legacy).status_code, 409)
        current = next(item for item in self.client.get("/api/projects").json() if item["id"] == project["id"])
        saved = self.client.post("/api/projects", json={**current, "title": "Tiêu đề sau đối chiếu", "revision_required": False})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["scenes"], scenes)
        self.assertTrue(saved.json()["revision_required"])
        self.assertNotEqual(saved.json()["revision"], current["revision"])
        self.assertNotIn("revision", server.get("projects", project["id"]))
        self.assertEqual(server.bridge_revision(saved.json()), saved.json()["revision"])

    def test_legacy_save_without_revision_only_before_mcp_touches_project(self):
        project = self.project("product")
        legacy = {key: value for key, value in project.items() if key != "revision"}
        reply = self.client.post("/api/projects", json={**legacy, "title": "Legacy vẫn lưu trước MCP"})
        self.assertEqual(reply.status_code, 200, reply.text)
        self.assertNotIn("revision", server.Project.model_validate(reply.json()).model_dump())

    def test_ai_script_checks_revision_before_provider_and_after_long_generation(self):
        project = self.project("product")
        route = "/api/mcp-bridge/projects/" + project["id"] + "/scenes"
        changed = [{**project["scenes"][0], "text": "Kịch bản do MCP cập nhật khi AI đang chờ"}]
        def during_generation(_prompt):
            server.bridge_save_scenes(uuid.UUID(project["id"]), server.BridgeScenesRequest(expected_revision=project["revision"], scenes=changed))
            return {"scenes": [{"title": "AI", "text": "Gợi ý từ snapshot cũ", "duration": 8}]}
        with patch("integrations.openai_script", side_effect=during_generation) as generate:
            reply = self.client.post("/api/script", json={"project_id": project["id"], "expected_revision": project["revision"]})
            self.assertEqual(reply.status_code, 409, reply.text)
            generate.assert_called_once()
        self.assertEqual(server.get("projects", project["id"])["scenes"], changed)
        with patch("integrations.openai_script") as generate:
            for body in ({"project_id": project["id"]}, {"project_id": project["id"], "expected_revision": project["revision"]}):
                self.assertEqual(self.client.post("/api/script", json=body).status_code, 409)
            generate.assert_not_called()
        current_revision = self.read(project)["revision"]
        with patch("integrations.openai_script", return_value={"scenes": [{"title": "AI", "text": "Gợi ý mới", "duration": 8}]}):
            reply = self.client.post("/api/script", json={"project_id": project["id"], "expected_revision": current_revision})
            self.assertEqual(reply.status_code, 200, reply.text)
            self.assertEqual(reply.json()["revision"], current_revision)
        self.assertEqual(server.get("projects", project["id"])["scenes"], changed)

    def test_render_idempotency_survives_completion_and_project_edits(self):
        project = self.project()
        intent = self.intent(project)
        with patch.object(server.POOL, "submit") as submit:
            first = self.client.post("/api/mcp-bridge/render-clip", json=intent)
            self.assertEqual(first.status_code, 200, first.text)
            job_id = first.json()["job"]["id"]
            self.assertFalse(first.json()["reused"])
            second = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()
            self.assertTrue(second["reused"])
            self.assertEqual(second["job"]["id"], job_id)
            job = server.get("jobs", job_id)
            job.update(status="done", kind="video", output="/media/outputs/" + job_id + "/video.mp4")
            server.put("jobs", job)
            self.client.post("/api/projects", json={**project, "title": "Bản nháp thay đổi sau khi dựng"}).raise_for_status()
            after = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()
            self.assertEqual(after["job"]["status"], "done")
            self.assertEqual(after["job"]["title"], project["title"])
            submit.assert_called_once_with(server.process_job, job_id)
        for data in (first.json()["job"], self.client.get("/api/mcp-bridge/jobs/" + job_id).json()["job"],
                     self.client.get("/api/mcp-bridge/jobs").json()["items"][0]):
            self.assertNotIn("snapshot", data)
            self.assertNotIn("bridge_request", data)

    def test_request_id_cannot_be_reused_for_different_intent(self):
        project = self.project()
        intent = self.intent(project)
        with patch.object(server.POOL, "submit") as submit:
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=intent).status_code, 200)
            for changes in ({"project_id": str(uuid.uuid4())}, {"expected_revision": "0" * 64}):
                self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json={**intent, **changes}).status_code, 409)
            submit.assert_called_once()

    def test_only_saved_clip_without_tts_can_render(self):
        with patch.object(server.POOL, "submit") as submit, patch.object(server, "gemini") as gemini:
            for studio in ("product", "flow", "muse", "studio", "translate", "images"):
                project = self.project(studio, video_id="" if studio == "flow" else self.video["id"])
                self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).status_code, 400, studio)
            project = self.project(voice="vi-VN-HoaiMyNeural")
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).status_code, 400)
            project = self.project()
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project, expected_revision="0" * 64)).status_code, 409)
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json={**self.intent(project), "targets": ["facebook"]}).status_code, 422)
            submit.assert_not_called()
            gemini.assert_not_called()

    def test_rejects_missing_or_outside_library_video(self):
        outside = Path(TMP.name) / "outside.mp4"
        outside.write_bytes(b"not-media")
        bad_asset = dict(id=str(uuid.uuid4()), kind="video", file=str(outside), name="outside.mp4")
        server.put("assets", bad_asset)
        with patch.object(server.POOL, "submit") as submit:
            for asset_id, status in ((str(uuid.uuid4()), 404), (self.picture["id"], 400), (bad_asset["id"], 400)):
                project = self.project(video_id=asset_id)
                self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).status_code, status)
            submit.assert_not_called()

    def test_trim_times_must_be_finite_and_within_the_actual_video(self):
        with patch.object(server.POOL, "submit") as submit:
            for start, end in (("NaN", "1"), ("0", "Infinity"), ("-Infinity", "1"), ("0", "-1"), ("2.1", "3"), ("0", "3")):
                project = self.project(fields={"Bắt đầu (giây)": start, "Kết thúc (giây)": end})
                response = self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project))
                self.assertEqual(response.status_code, 400, (start, end, response.text))
            submit.assert_not_called()

    def test_existing_active_job_blocks_a_new_request(self):
        project = self.project()
        with patch.object(server.POOL, "submit") as submit:
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).status_code, 200)
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).status_code, 409)
            submit.assert_called_once()

    def test_interrupted_request_remains_idempotent_after_restart(self):
        project = self.project()
        intent = self.intent(project)
        with patch.object(server.POOL, "submit") as submit:
            job = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()["job"]
            server.init_db()
            repeated = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()
            self.assertTrue(repeated["reused"])
            self.assertEqual(repeated["job"]["id"], job["id"])
            self.assertEqual(repeated["job"]["status"], "interrupted")
            submit.assert_called_once()

    def test_submit_failure_is_recorded_and_not_silently_replayed(self):
        project = self.project()
        intent = self.intent(project)
        with patch.object(server.POOL, "submit", side_effect=RuntimeError("fixture executor stopped")) as submit:
            first = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()
            self.assertEqual(first["job"]["status"], "interrupted")
            repeated = self.client.post("/api/mcp-bridge/render-clip", json=intent).json()
            self.assertEqual(first["job"]["id"], repeated["job"]["id"])
            self.assertNotIn("fixture executor", json.dumps(first))
            submit.assert_called_once()

    def test_host_and_origin_boundary_still_applies(self):
        project = self.project()
        intent = self.intent(project)
        with patch.object(server.POOL, "submit") as submit:
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=intent, headers={"Host": "evil.example"}).status_code, 403)
            self.assertEqual(self.client.post("/api/mcp-bridge/render-clip", json=intent, headers={"Origin": "https://evil.example"}).status_code, 403)
            submit.assert_not_called()

    def test_real_trim_retains_existing_audio_without_a_provider(self):
        project = self.project()
        with patch.object(server.POOL, "submit"), patch.object(server, "gemini", side_effect=AssertionError("No provider allowed")):
            queued = self.client.post("/api/mcp-bridge/render-clip", json=self.intent(project)).json()["job"]
            server.process_job(queued["id"])
        job = server.get("jobs", queued["id"])
        self.assertEqual(job["status"], "done", job.get("message"))
        metadata = server.media_metadata(server.DATA / "outputs" / job["id"] / Path(job["output"]).name, "video")
        self.assertTrue(metadata["has_audio"])
        self.assertAlmostEqual(metadata["duration"], 1, delta=.2)


if __name__ == "__main__":
    unittest.main()
