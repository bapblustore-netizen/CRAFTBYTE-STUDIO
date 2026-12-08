"""Campaign entrypoint, real local MP4, partial delivery and click deduplication."""
import os
import io
import tempfile
import unittest
import uuid
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
tmp=tempfile.TemporaryDirectory()
os.environ["CRAFTBYTE_DATA_DIR"]=tmp.name
from fastapi.testclient import TestClient
from PIL import Image
import server
from campaigns import Campaigns, Profile

class CampaignCopyTest(unittest.TestCase):
    """Product links must not become affiliate claims during campaign creation."""

    def prepare(self, fields, *, url="https://s.shopee.vn/example", script="template", engine="local", scenes=None, expected_status="rendering", input_project=False, missing_image=False):
        picture=Path(tmp.name)/"saved-campaign-image.png"
        Image.new("RGB",(20,30),"orange").save(picture,"PNG")
        storage=SimpleNamespace(
            Project=server.Project, JobRequest=server.JobRequest,
            save_project=Mock(side_effect=lambda p:p.model_dump(mode="json")),
            enqueue_project=Mock(return_value={"id":str(uuid.uuid4())}),
            asset_path=Mock(return_value=picture.with_name("missing-campaign-image.png") if missing_image else picture),
            put=Mock(), now=lambda:"2026-12-08T00:00:00+00:00",
        )
        campaigns=Campaigns(storage)
        self.addCleanup(campaigns.pool.shutdown,wait=True)
        run={"id":str(uuid.uuid4()),"url":url,"profile":Profile(script=script,engine=engine).model_dump()}
        source={"title":"Hộp đựng thực phẩm","fields":fields,
                "scenes":scenes if scenes is not None else [{"image_id":"product-image"}],"image_id":"product-image"}
        if input_project:
            source["id"]=str(uuid.uuid4())
            run["input_project"]=source
        with patch("campaigns.resolve",return_value=source) as resolver, patch("integrations.openai_script",return_value={
            "scenes":[{"title":"Sản phẩm","text":"Xem kích thước trước khi chọn.","duration":5}]
        }) as writer:
            campaigns.prepare(run)
        if input_project:
            resolver.assert_not_called()
        self.assertEqual(run["status"],expected_status,run.get("message"))
        return run,storage,writer

    def test_ordinary_product_link_keeps_source_without_affiliate_claim(self):
        canonical="https://shopee.vn/product/123/456"
        product_link=canonical+"?utm_source=bapblustore"
        fields={"URL nguồn":canonical,"Link sản phẩm":product_link}
        run,storage,_=self.prepare(fields)
        saved=storage.save_project.call_args.args[0]
        self.assertEqual(saved.fields,fields)
        self.assertNotIn("Link affiliate",saved.fields)
        self.assertEqual(run["caption"].splitlines()[-1],product_link)
        self.assertNotIn("Có liên kết tiếp thị.",run["caption"])

    def test_explicit_affiliate_link_preserves_product_and_disclosure(self):
        canonical="https://shopee.vn/product/123/456"
        affiliate="https://s.shopee.vn/explicit-affiliate"
        fields={"URL nguồn":canonical,"Link sản phẩm":canonical,"Link affiliate":affiliate}
        run,storage,_=self.prepare(fields,url=canonical)
        self.assertEqual(storage.save_project.call_args.args[0].fields,fields)
        self.assertEqual(run["caption"].splitlines()[-2:],[affiliate,"Có liên kết tiếp thị."])

    def test_blank_affiliate_uses_source_and_neutral_provider_prompts(self):
        canonical="https://shopee.vn/product/123/456"
        fields={"URL nguồn":canonical,"Link sản phẩm":"   ","Link affiliate":"   "}
        run,storage,writer=self.prepare(fields,script="openai",engine="muse")
        self.assertEqual(run["caption"].splitlines()[-1],canonical)
        self.assertNotIn("Có liên kết tiếp thị.",run["caption"])
        self.assertNotIn("cảnh affiliate",writer.call_args.args[0])
        muse_job=next(call.args[1] for call in storage.put.call_args_list if call.args[0]=="muse_jobs")
        self.assertNotIn("video affiliate",muse_job["prompt"])

    def test_unclassified_short_link_is_not_assumed_affiliate(self):
        short_link="https://s.shopee.vn/not-classified"
        run,storage,_=self.prepare({},url=short_link)
        self.assertEqual(storage.save_project.call_args.args[0].fields,{})
        self.assertEqual(run["caption"].splitlines()[-1],short_link)
        self.assertNotIn("Có liên kết tiếp thị.",run["caption"])

    def test_saved_script_preserves_authored_scenes_and_image_choices(self):
        scenes=[
            {"title":"Mở đầu đã sửa","text":"Lời thoại đầu tiên đã duyệt.","duration":3.5,"image_id":"second-image"},
            {"title":"Thẻ chữ ở giữa","text":"Thông tin đã kiểm tra trên nhãn.","duration":7,"image_id":"first-image"},
            {"title":"Kết thúc","text":"Xem chi tiết sản phẩm tại nơi bán.","duration":4.25,"image_id":""},
        ]
        original=[dict(scene) for scene in scenes]
        url="https://shopee.vn/product/123/456"
        run,storage,writer=self.prepare({"URL nguồn":url},script="saved",scenes=scenes,input_project=True)
        saved=storage.enqueue_project.call_args.args[0]
        self.assertEqual(saved["scenes"],original)
        self.assertEqual(saved["image_id"],"product-image")
        self.assertEqual(saved["id"],run["input_project"]["id"])
        storage.save_project.assert_not_called()
        self.assertEqual({call.args for call in storage.asset_path.call_args_list},{("product-image","image"),("second-image","image"),("first-image","image")})
        self.assertEqual(scenes,original,"Preparing must not mutate the saved source scenes")
        writer.assert_not_called()
        storage.enqueue_project.assert_called_once()
        self.assertEqual(run["caption"].splitlines(),["Hộp đựng thực phẩm",*(scene["text"] for scene in original),url])

    def test_saved_script_requires_authored_content_without_rendering(self):
        for scenes in ([],[{"image_id":"product-image"}],[{"title":"  ","text":"\n\t","duration":5,"image_id":"product-image"}],
                       [{"title":"Ảnh 1","text":"Điền nội dung đã kiểm chứng cho ảnh sản phẩm này.","duration":5,"image_id":"product-image"}]):
            with self.subTest(scenes=scenes):
                run,storage,writer=self.prepare({},script="saved",scenes=scenes,expected_status="failed")
                self.assertIn("soạn nội dung cảnh và lưu",run["message"])
                storage.save_project.assert_not_called()
                storage.enqueue_project.assert_not_called()
                writer.assert_not_called()

    def test_saved_project_missing_image_fails_before_rendering(self):
        scene={"title":"Cảnh đã duyệt","text":"Nội dung đã duyệt.","duration":5,"image_id":"missing-image"}
        run,storage,writer=self.prepare({},script="saved",scenes=[scene],input_project=True,missing_image=True,expected_status="failed")
        self.assertIn("chọn lại ảnh và lưu",run["message"])
        storage.enqueue_project.assert_not_called()
        storage.save_project.assert_not_called()
        writer.assert_not_called()

class CampaignTest(unittest.TestCase):
    def test_one_link(self):
        url="https://shopee.vn/product/123/456"
        with TestClient(server.app) as client, patch.dict(os.environ,DRIVE_ACCESS_TOKEN="test",YOUTUBE_ACCESS_TOKEN="test"):
            server.AUTOMATION.stop.set()
            picture=io.BytesIO()
            Image.new("RGB",(200,300),"#776633").save(picture,"PNG")
            uploaded=client.post("/api/assets",files={"file":("campaign-product.png",picture.getvalue(),"image/png")})
            self.assertEqual(uploaded.status_code,200,uploaded.text)
            image_id=uploaded.json()["id"]
            project=server.Project(id=uuid.uuid4(),studio="product",title="Sản phẩm thử",fields={"URL nguồn":url},
                                   image_id=image_id,scenes=[server.Scene(title="Sản phẩm thử",image_id=image_id)])
            server.save_project(project)
            self.assertEqual(client.put("/api/campaigns/profile",json={"targets":["drive","youtube"]}).status_code,200)
            expected=client.get("/api/campaigns").json()["profile"]
            stale={**expected,"voice":"vi-VN-HoaiMyNeural"}
            rejected=client.post("/api/campaigns",json={"url":url,"request_id":str(uuid.uuid4()),"expected_profile":stale})
            self.assertEqual(rejected.status_code,409,rejected.text)
            self.assertFalse(server.all_rows("campaigns"),"stale profile must not create work or send to channels")
            req={"url":url,"request_id":str(uuid.uuid4())}
            first=client.post("/api/campaigns",json=req)
            self.assertEqual(first.status_code,200,first.text)
            self.assertEqual(client.post("/api/campaigns",json={**req,"request_id":str(uuid.uuid4())}).json()["id"],req["request_id"])
            data=first.json()
            # Resolve, generate scenes, enqueue render using the same worker entrypoint.
            server.CAMPAIGNS.prepare(data)
            server.POOL.submit(lambda:None).result(timeout=45)
            server.CAMPAIGNS.tick()
            with patch("campaigns.deliver",side_effect=[ValueError("quyền Drive"),{"status":"uploaded","message":"YouTube tiếp nhận"}]) as deliver:
                for _ in range(4):server.CAMPAIGNS.tick()
                self.assertEqual(deliver.call_count,2)
                self.assertTrue(deliver.call_args.args[1].is_file())
            run=client.get("/api/campaigns").json()["runs"][0]
            self.assertEqual(run["status"],"partial")
            self.assertEqual(run["results"]["drive"]["status"],"review")
            self.assertEqual(run["results"]["youtube"]["status"],"uploaded")
            self.assertEqual(len(server.all_rows("jobs")),1)
            self.assertEqual(client.post("/api/campaigns",json=req).json()["id"],req["request_id"])
            self.assertEqual(client.post("/api/campaigns",json={**req,"url":"https://localhost/internal"}).status_code,400)


class DeliveryStateTest(unittest.TestCase):
    def setUp(self):
        self.storage=SimpleNamespace(put=Mock(),get=Mock(return_value={"status":"processing"}),
                                     now=lambda:"2026-12-08T00:00:00+00:00",AUTOMATION=Mock())
        self.campaigns=Campaigns(self.storage)
        self.addCleanup(self.campaigns.pool.shutdown,wait=True)

    def test_upload_acceptance_is_not_final_publication(self):
        for channel,state,expected in (("youtube","uploaded","partial"),("tiktok","processing","partial"),
                                        ("tiktok","inbox","partial"),("zalo","accepted","partial"),
                                        ("facebook","ready","partial"),("drive","uploaded","finished"),
                                        ("youtube","ready","finished"),("tiktok","published","finished")):
            with self.subTest(channel=channel,state=state):
                run={"id":"audit-run","results":{channel:{"status":state}}}
                self.campaigns.finish(run)
                self.assertEqual(run["status"],expected)

    def test_delivery_reserves_affiliate_footer_before_channel_limits(self):
        path=Mock()
        path.open.side_effect=lambda mode:io.BytesIO(b"fixture-video")
        self.storage.AUTOMATION.source_path.return_value=path
        footer="https://s.shopee.vn/explicit-reference\nCó liên kết tiếp thị."
        run={"id":"audit-run","source":"local","job_id":"job","title":"Sản phẩm","page_id":"123",
             "profile":{},"caption_body":"Nội dung dài. "*600,"caption_footer":footer,
             "results":{channel:{"status":"waiting"} for channel in ("facebook","youtube","zalo")}}
        with patch("campaigns.missing",return_value=[]),patch("campaigns.deliver",return_value={"status":"uploaded"}) as deliver:
            for _ in range(3):
                self.campaigns.advance(run)
        facebook=next(call.args[1] for call in self.storage.put.call_args_list if call.args[0]=="publish_jobs")
        self.assertLessEqual(len(facebook["caption"]),2200)
        self.assertTrue(facebook["caption"].endswith(footer))
        for call,limit in zip(deliver.call_args_list,(5000,2000)):
            self.assertLessEqual(len(call.args[3]),limit)
            self.assertTrue(call.args[3].endswith(footer))

if __name__=="__main__":unittest.main()
