"""Pipeline summaries must match the actual file and each channel's confirmation."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import project_pipeline


class PipelineTruthTest(unittest.TestCase):
    def setUp(self):
        self.project = {"id":"project", "fields":{"Tên sản phẩm":"Hộp"}, "voice":"none",
                        "scenes":[{"text":"Nội dung đã duyệt.","image_id":"image"}]}
        self.job = {"id":"video", "project_id":"project", "status":"done", "kind":"video",
                    "created":"2026-12-08T10:00:00Z", "output":"/media/outputs/video/video.mp4"}

    def pipeline(self, *, job=None, campaigns=(), assets=(), posts=()):
        data=project_pipeline(self.project,[job or self.job],[],posts,campaigns,assets)
        return data,{step["id"]:step for step in data["steps"]}

    def campaign(self, results, **changes):
        return {"id":"run", "project_id":"project", "source":"local", "job_id":"video",
                "created":"2026-12-08T10:05:00Z", "output":self.job["output"],
                "status":"finished", "results":results, **changes}

    def test_images_and_audio_are_not_reported_as_composed_video(self):
        for kind in ("image","audio"):
            with self.subTest(kind=kind):
                _,steps=self.pipeline(job={**self.job,"kind":kind})
                self.assertEqual(steps["compose"]["status"],"skipped")
                self.assertEqual(steps["publish"]["status"],"skipped")
                self.assertNotIn("MP4",str(steps))
                self.assertEqual(steps["visuals" if kind=="image" else "voice"]["status"],"done")

    def test_remote_processing_and_inbox_do_not_become_done(self):
        run=self.campaign({"youtube":{"status":"uploaded"},"tiktok":{"status":"processing"}})
        _,steps=self.pipeline(campaigns=[run])
        self.assertEqual(steps["publish"]["status"],"running")
        run["results"]["youtube"]["status"]="ready"
        run["results"]["tiktok"]["status"]="inbox"
        _,steps=self.pipeline(campaigns=[run])
        self.assertEqual(steps["publish"]["status"],"partial")
        self.assertIn("TikTok",steps["publish"]["detail"])
        self.assertIn("hộp thư",steps["publish"]["detail"])
        run["results"]["tiktok"]["status"]="published"
        self.assertEqual(self.pipeline(campaigns=[run])[1]["publish"]["status"],"done")

    def test_linked_asset_publication_belongs_to_original_video(self):
        asset={"id":"linked", "project_id":"project", "kind":"video", "url":self.job["output"],
               "output_job":"video", "created":"2026-12-08T12:00:00Z"}
        run=self.campaign({"youtube":{"status":"ready"}},source="asset",job_id="linked")
        data,steps=self.pipeline(campaigns=[run],assets=[asset])
        self.assertEqual(data["job_id"],"video")
        self.assertEqual(steps["publish"]["status"],"done")

    def test_imported_flow_asset_can_be_the_latest_output(self):
        asset={"id":"flow", "project_id":"project", "kind":"video", "url":"/media/assets/flow.mp4",
               "created":"2026-12-08T12:00:00Z"}
        run=self.campaign({"tiktok":{"status":"inbox"}},source="asset",job_id="flow")
        data,steps=self.pipeline(campaigns=[run],assets=[asset])
        self.assertEqual(data["job_id"],"flow")
        self.assertEqual(steps["compose"]["status"],"done")
        self.assertIn("nhập",steps["visuals"]["detail"])
        self.assertEqual(steps["publish"]["status"],"partial")

    def test_old_render_publications_do_not_complete_a_new_render(self):
        old=self.campaign({"youtube":{"status":"published"}},job_id="old-video")
        _,steps=self.pipeline(campaigns=[old])
        self.assertEqual(steps["publish"]["status"],"ready")

    def test_imported_clip_does_not_imply_sound_or_verified_dialogue(self):
        base={"id":"flow", "project_id":"project", "kind":"video", "url":"/media/assets/flow.mp4",
              "created":"2026-12-08T12:00:00Z"}
        for value, expected in [(None,'pending'), (False,'pending'), (True,'ready')]:
            asset = {**base, **({} if value is None else {"has_audio":value})}
            _,steps=self.pipeline(assets=[asset])
            self.assertEqual(steps['voice']['status'],expected)
            self.assertNotEqual(steps['voice']['status'],'done')

    def test_latest_attempt_and_each_channel_remain_visible(self):
        old=self.campaign({"facebook":{"status":"published"},"youtube":{"status":"ready"}})
        new=self.campaign({"facebook":{"status":"review","message":"Cần đối chiếu lần gửi mới."}},
                          id="new-run",created="2026-12-08T11:00:00Z")
        _,steps=self.pipeline(campaigns=[new,old])
        self.assertEqual(steps["publish"]["status"],"partial")
        self.assertIn("Cần đối chiếu lần gửi mới.",steps["publish"]["detail"])
        self.assertIn("YouTube",steps["publish"]["detail"])

    def test_snapshot_inputs_survive_later_project_edits(self):
        snapshot={**self.project,"scenes":[{"text":"Kịch bản lúc dựng."}]}
        self.project["scenes"]=[]
        _,steps=self.pipeline(job={**self.job,"snapshot":snapshot})
        self.assertEqual(steps["scenes"]["status"],"done")

    def test_placeholder_scene_is_not_a_finished_script(self):
        self.project["scenes"]=[{"text":"Điền nội dung đã kiểm chứng cho ảnh sản phẩm này."}]
        _,steps=self.pipeline()
        self.assertEqual(steps["scenes"]["status"],"pending")

    def test_facebook_worker_confirmation_is_used_before_campaign_poll(self):
        run=self.campaign({"facebook":{"status":"facebook_queue"},"youtube":{"status":"uploaded"}})
        post={"id":"run","source":"local","job_id":"video","status":"published","message":"Facebook xác nhận đã đăng"}
        _,steps=self.pipeline(campaigns=[run],posts=[post])
        self.assertEqual(steps["publish"]["status"],"partial")
        self.assertIn("Facebook xác nhận đã đăng",steps["publish"]["detail"])


if __name__ == '__main__':
    unittest.main()
