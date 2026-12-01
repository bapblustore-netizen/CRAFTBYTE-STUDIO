"""Campaign entrypoint, real local MP4, partial delivery and click deduplication."""
import os
import tempfile
import unittest
import uuid
import sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
tmp=tempfile.TemporaryDirectory()
os.environ["CRAFTBYTE_DATA_DIR"]=tmp.name
from fastapi.testclient import TestClient
import server

class CampaignTest(unittest.TestCase):
    def test_one_link(self):
        url="https://shopee.vn/product/123/456"
        with TestClient(server.app) as client, patch.dict(os.environ,DRIVE_ACCESS_TOKEN="test",YOUTUBE_ACCESS_TOKEN="test"):
            server.AUTOMATION.stop.set()
            project=server.Project(id=uuid.uuid4(),studio="product",title="Sản phẩm thử",fields={"URL nguồn":url})
            server.save_project(project)
            self.assertEqual(client.put("/api/campaigns/profile",json={"targets":["drive","youtube"]}).status_code,200)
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
if __name__=="__main__":unittest.main()
