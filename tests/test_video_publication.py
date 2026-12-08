import os
from pathlib import Path
import sys
import tempfile
import unittest
import uuid
from unittest.mock import patch, Mock
import httpx
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
temp = tempfile.TemporaryDirectory()
os.environ["CRAFTBYTE_DATA_DIR"] = temp.name
import server
import destinations
import video_publication as publication


class VideoPublicationTest(unittest.TestCase):
    def test_durable_format_routes(self):
        with TestClient(server.app) as client, patch.dict(os.environ, YOUTUBE_ACCESS_TOKEN="fixture"):
            server.AUTOMATION.stop.set()
            with (Path(__file__).resolve().parents[1]/"examples/affiliate-demo.mp4").open("rb") as video:
                asset = client.post("/api/assets", files={"file":("video.mp4",video,"video/mp4")}).json()
            body = dict(request_id=str(uuid.uuid4()), source="asset", job_id=asset["id"], mode="short",
                        targets=["youtube","zalo_creator"], title="Video ngắn")
            stream = {"codec_type":"video", "width":1080, "height":1920}
            probe = {"format":{"duration": "12.2"}, "streams":[stream]}
            with patch("video_publication.probe", return_value=probe):
                route = "/api/video-publications"
                self.assertEqual(client.post(route,json={**body,"mode":"long","targets":["youtube"]}).status_code,400)
                self.assertEqual(client.post(route,json=body).status_code,200)
                self.assertEqual(client.post(route,json=body).json()["id"],body["request_id"])
                self.assertEqual(client.post(route,json={**body,"title":"Khác"}).status_code,409)
                stream.update(width=1920,height=1080)
                long = {**body,"mode":"long","targets":["facebook","youtube"],"request_id":str(uuid.uuid4())}
                with patch.dict(os.environ, FACEBOOK_PAGE_ID="123", FACEBOOK_PAGE_ACCESS_TOKEN="fixture"):
                    self.assertEqual(client.post(route,json=long).status_code,200)
                    with patch("campaigns.upload_facebook_video", return_value={"status":"uploaded","remote_id":"fb"}) as fb, \
                         patch("campaigns.deliver",return_value={"status":"uploaded","remote_id":"yt"}) as yt:
                        for _ in range(4):
                            server.CAMPAIGNS.tick()
                        self.assertEqual(fb.call_count,1)
                        self.assertEqual(yt.call_count,2)
            self.assertFalse(client.get("/api/campaigns").json()["runs"])
            short, = client.get("/api/campaigns?publication=short").json()["runs"]
            self.assertEqual(short["results"]["zalo_creator"]["status"],"manual")
            root = "/api/campaigns/"+short["id"]+"/channels/"
            confirm = client.post(root+"zalo_creator/retry",json={"decision":"checked_received"}).json()
            self.assertEqual(confirm["results"]["zalo_creator"]["status"],"confirmed")
            with patch("campaigns.youtube_status",return_value={"status":"ready","message":"Riêng tư"}):
                self.assertEqual(client.post(root+"youtube/check").json()["results"]["youtube"]["status"],"ready")
            self.assertEqual(client.get("/api/campaigns?publication=long").json()["runs"][0]["id"],long["request_id"])
            self.assertTrue(publication.portrait_or_square({**stream,"side_data_list":[{"rotation":90}]}))

    def test_zalo_checkpoint_and_final_confirmation(self):
        def response(data):
            return httpx.Response(200, request=httpx.Request("POST","https://example.org"),json={"error":0,"data":data})
        result={"status":"zalo_convert","operation":"private-upload"}
        run={"title":"Tiêu đề","caption":"Mô tả","results":{"zalo":result}}
        saved=[]
        with patch.dict(os.environ,ZALO_OA_TOKEN="fixture",ZALO_COVER_URL="https://example.org/cover.jpg"), \
             patch("video_publication.httpx.get",side_effect=[response({"status":3}),response({"status":1,"video_id":"media"})]) as get, \
             patch("video_publication.httpx.post",side_effect=[response({"token":"private-article"}),response({"id":"article"})]) as post:
            for _ in range(3):
                publication.advance_zalo(run,result,lambda:saved.append(result["status"]))
            self.assertEqual(post.call_count,2)
            self.assertEqual(post.call_args_list[0].kwargs["json"]["video_id"],"media")
            self.assertEqual(get.call_args.kwargs["headers"]["token"],"private-upload")
            self.assertEqual(saved,["sending"])
            self.assertEqual(result["status"],"published")
            self.assertNotIn("operation",server.CAMPAIGNS.public(run)["results"]["zalo"])

    def test_tiktok_long_file_ranges(self):
        path=Path(temp.name)/"chunk-fixture.mp4"
        unit=16*1024*1024
        with path.open("wb") as f:
            f.truncate(2*unit+37)
        calls=[]
        def provider(req):
            if req.method=="POST":
                return httpx.Response(200,json={"error":{"code":"ok"},"data":{"publish_id":"draft","upload_url":"https://open-upload.tiktokapis.com/media"}})
            calls.append((req.headers["content-range"],len(req.content)))
            return httpx.Response(201)
        client=httpx.Client(transport=httpx.MockTransport(provider))
        with patch("destinations.httpx.Client",return_value=client), patch.dict(os.environ,TIKTOK_ACCESS_TOKEN="fixture"):
            checkpoint=Mock()
            out=destinations.deliver("tiktok",path,"","",{},checkpoint=checkpoint)
            checkpoint.assert_called_once_with("draft")
            self.assertEqual(out["status"],"processing")
        self.assertEqual(calls,[(f"bytes 0-{unit-1}/{2*unit+37}",unit),(f"bytes {unit}-{2*unit+36}/{2*unit+37}",unit+37)])


class PublicationCopyTest(unittest.TestCase):
    def test_shortened_captions_keep_complete_product_link_and_disclosure(self):
        project = {"title":"Sản phẩm", "scenes":[{"text":"Nội dung đã duyệt. " * 18}] * 20,
                   "fields":{"URL nguồn":"https://shopee.vn/product/1/2", "Link affiliate":"https://s.shopee.vn/explicit-reference"}}
        body, footer = publication.project_caption_parts(project)
        self.assertEqual(footer, "https://s.shopee.vn/explicit-reference\nCó liên kết tiếp thị.")
        for channel, mode, limit in (("facebook",None,2200),("youtube",None,5000),("zalo",None,2000),("zalo","short",300)):
            with self.subTest(channel=channel, mode=mode):
                caption = publication.destination_caption({"caption_body":body,"caption_footer":footer,"publication":mode},channel)
                self.assertLessEqual(len(caption),limit)
                self.assertTrue(caption.endswith(footer))
                self.assertIn("…",caption)
        project["fields"]["Link affiliate"] = " "
        _, footer = publication.project_caption_parts(project)
        self.assertEqual(footer,"https://shopee.vn/product/1/2")

    def test_manual_or_oversized_link_is_rejected_without_silent_truncation(self):
        with self.assertRaisesRegex(ValueError, "2200"):
            publication.destination_caption({"caption":"a"*2201},"facebook")
        with self.assertRaisesRegex(ValueError, "Liên kết"):
            publication.fit_caption("body","https://example.test/"+"x"*300,300)
        storage = Mock()
        body = publication.Publication(request_id=uuid.uuid4(),source="asset",job_id=uuid.uuid4(),mode="short",
                                       targets=["zalo"],title="Sản phẩm",caption="a"*301)
        with self.assertRaisesRegex(ValueError,"300"):
            publication.publication_run(storage,body)
        storage.AUTOMATION.source_path.assert_not_called()

    def test_facebook_processed_video_still_waits_for_publication(self):
        with patch("video_publication.FacebookAPI") as factory:
            api = factory.return_value
            api.page = "123"
            api.status.return_value = {"status":{"video_status":"ready","publishing_phase":{"publish_status":"pending"}}}
            self.assertEqual(publication.facebook_status({"page_id":"123"},"video")["status"],"processing")
            api.status.return_value["status"]["publishing_phase"] = {"status":"error"}
            self.assertEqual(publication.facebook_status({"page_id":"123"},"video")["status"],"review")
            api.status.return_value["status"]["publishing_phase"] = {"publish_status":"published"}
            self.assertEqual(publication.facebook_status({"page_id":"123"},"video")["status"],"published")

    def test_zalo_article_requires_remote_confirmation(self):
        def response(data):
            return httpx.Response(200,request=httpx.Request("POST","https://example.test"),json={"error":0,"data":data})
        with patch.dict(os.environ,ZALO_OA_TOKEN="fixture"), patch("video_publication.httpx.post",side_effect=[response({}),response({"id":"article"})]) as post:
            self.assertEqual(publication.zalo_article_status("operation")["status"],"processing")
            result=publication.zalo_article_status("operation")
            self.assertEqual(result["status"],"published")
            self.assertEqual(result["remote_id"],"article")
            self.assertEqual(post.call_args.kwargs["json"],{"token":"operation"})
