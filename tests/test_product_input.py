"""Offline importer regressions: bounded public metadata, safe media and real persistence.

Run as a separate process, like the other server integration suites.
"""
import io
import json
import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

TMP = tempfile.TemporaryDirectory(prefix="craftbyte-product-import-")
os.environ["CRAFTBYTE_DATA_DIR"] = str(Path(TMP.name) / "data")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import httpx
from fastapi.testclient import TestClient
from PIL import Image
import server
import product_input as products

REAL_CLIENT = httpx.Client
URL = "https://shopee.vn/product/123/456"
IMAGE = "https://down-vn.img.susercontent.com/file/product-photo"


def html(node=None, meta=""):
    script = f'<script type="application/ld+json">{json.dumps(node, ensure_ascii=False)}</script>' if node is not None else ""
    return f"<html><head>{meta}{script}</head><body></body></html>".encode()


def product_node(title="Hộp đựng thực phẩm", price="125000"):
    return {"@type": "Product", "name": title, "description": "Thông tin từ nhãn sản phẩm.", "url": URL,
            "image": [IMAGE], "offers": {"@type": "Offer", "price": price, "priceCurrency": "VND"}}


class MetadataTests(unittest.TestCase):
    def test_url_validation_rejects_ssrf_authority_and_port_tricks(self):
        for url in ["http://shopee.vn/product/1/2", "https://shopee.vn.evil.test/product/1/2", "https://127.0.0.1/", "https://localhost/",
                    "https://user:pass@shopee.vn/product/1/2", "https://shopee.vn:99999/product/1/2", "https://shopee.vn:bad/product/1/2",
                    "https://shopee.vn\\@evil.test/product/1/2", "https://shopee.vn/\nproduct/1/2"]:
            with self.subTest(url=url):
                self.assertFalse(products.valid(url))
        self.assertTrue(products.valid(URL))
        self.assertTrue(products.valid(IMAGE, True))
        self.assertFalse(products.valid("https://down-vn.img.susercontent.com.evil.test/a", True))
        self.assertFalse(products.valid("https://evil.test/a", True))

    def test_canonical_identity_matches_share_and_detail_urls(self):
        expected = ("123", "456")
        for url in [URL, URL + "?utm_source=tiktok#x", "https://www.shopee.vn/Hop-dung-i.123.456?sp_atk=example", "https://shopee.vn/product/00123/00456/"]:
            self.assertEqual(products.product_identity(url), expected)
        self.assertIsNone(products.product_identity("https://shopee.vn/"))
        self.assertIsNone(products.product_identity("https://evil.test/product/123/456"))

    def test_redirect_is_checked_before_another_network_request(self):
        calls = []
        def handler(request):
            calls.append(str(request.url))
            return httpx.Response(302, headers={"location": "http://127.0.0.1/private"})
        with REAL_CLIENT(transport=httpx.MockTransport(handler)) as client:
            with self.assertRaises(products.ProductInputError) as caught:
                products.preview("https://s.shopee.vn/example", client)
        self.assertEqual(caught.exception.code, "invalid_url")
        self.assertEqual(calls, ["https://s.shopee.vn/example"])

    def test_response_bytes_and_redirect_count_are_bounded(self):
        with REAL_CLIENT(transport=httpx.MockTransport(lambda request: httpx.Response(200, content=b"a" * 200))) as client, patch.object(products, "PAGE_LIMIT", 100):
            with self.assertRaises(products.ProductInputError) as caught:
                products.preview(URL, client)
            self.assertEqual(caught.exception.code, "source_too_large")
        calls = []
        def redirects(request):
            calls.append(str(request.url))
            return httpx.Response(302, headers={"location": "/next"})
        with REAL_CLIENT(transport=httpx.MockTransport(redirects)) as client:
            with self.assertRaises(products.ProductInputError) as caught:
                products.preview(URL, client)
            self.assertEqual(caught.exception.code, "too_many_redirects")
            self.assertEqual(len(calls), 6)

    def test_jsonld_graph_type_arrays_aggregate_offers_and_real_variants(self):
        node = {"@graph": [
            {"@type": ["ProductGroup", "Thing"], "@id": "#group", "url": URL, "name": "Thức ăn cho mèo", "image": [{"@type": "ImageObject", "contentUrl": IMAGE}, "https://evil.test/ignore"],
             "offers": {"@type": "AggregateOffer", "lowPrice": "99000", "highPrice": "249000", "priceCurrency": "VND"}, "hasVariant": [{"@id": "#small"}, {"@id": "#large"}]},
            {"@id": "#small", "@type": ["Product", "Thing"], "name": "Túi nhỏ", "sku": "CAT-S", "size": "400 g", "isVariantOf": {"@id": "#group"}, "offers": {"price": "99000", "priceCurrency": "VND"}},
            {"@id": "#large", "@type": "Product", "name": "Túi lớn", "sku": "CAT-L", "additionalProperty": {"name": "Khối lượng", "value": "1 kg"}, "offers": {"priceSpecification": {"price": "249000", "priceCurrency": "VND"}}},
        ]}
        data = products.parse_metadata(html(node), URL)
        self.assertEqual(data["images"], [IMAGE])
        self.assertIsNone(data["price"])
        self.assertEqual((data["price_min"], data["price_max"], data["currency"]), (99000, 249000, "VND"))
        self.assertEqual(len(data["variants"]), 2)
        self.assertEqual(data["variants"][0]["options"], {"size": "400 g"})
        self.assertEqual(data["variants"][1]["price"], 249000)
        self.assertEqual(data["variants"][1]["options"]["Khối lượng"], "1 kg")
        self.assertEqual(data["product_key"], "123:456")
        self.assertIn("fetched_at", data)

    def test_item_list_and_split_jsonld_script_are_read(self):
        tags = products.ProductTags()
        raw = html({"@type": "ItemList", "itemListElement": [{"item": product_node()}]}).decode()
        midpoint = raw.index('"name"') + 5
        tags.feed(raw[:midpoint]); tags.feed(raw[midpoint:]); tags.close()
        self.assertEqual(tags.products[0]["name"], "Hộp đựng thực phẩm")
        self.assertEqual(products.parse_metadata(raw, URL)["price"], 125000)

    def test_og_price_and_title_fallback_do_not_infer_variants(self):
        meta = f'<title>Hộp đựng thực phẩm | Shopee Việt Nam</title><meta property="og:image" content="{IMAGE}"><meta property="product:price:amount" content="150000.00"><meta property="product:price:currency" content="VND">'
        data = products.parse_metadata(html(meta=meta), URL)
        self.assertEqual(data["title"], "Hộp đựng thực phẩm")
        self.assertEqual(data["price"], 150000)
        self.assertEqual(data["variants"], [])
        self.assertIn("variants", data["missing_fields"])

    def test_missing_data_is_explicit_and_homepage_og_is_not_a_product(self):
        node = product_node("Gói 100 g giá tùy phân loại"); node.pop("offers")
        data = products.parse_metadata(html(node), URL)
        self.assertIsNone(data["price"])
        self.assertIsNone(data["price_min"])
        self.assertEqual(data["currency"], "")
        self.assertEqual(data["variants"], [])
        with self.assertRaises(products.ProductInputError) as caught:
            products.parse_metadata(html(meta=f'<meta property="og:title" content="Shopee Việt Nam"><meta property="og:image" content="{IMAGE}">'), URL)
        self.assertEqual(caught.exception.code, "metadata_unavailable")
        self.assertIn("title", caught.exception.product["missing_fields"])
        with self.assertRaises(products.ProductInputError) as caught:
            products.parse_metadata(html(meta=f'<meta property="og:title" content="Shop bán hàng"><meta property="og:image" content="{IMAGE}">'), "https://shopee.vn/")
        self.assertEqual(caught.exception.code, "invalid_product_url")

    def test_multiple_seller_offers_are_not_invented_as_variants(self):
        node = product_node(); node["offers"] = [{"price": "100", "priceCurrency": "VND"}, {"price": "200", "priceCurrency": "VND"}]
        data = products.parse_metadata(html(node), URL)
        self.assertEqual((data["price_min"], data["price_max"]), (100, 200))
        self.assertEqual(data["variants"], [])
        node["offers"][1]["priceCurrency"] = "USD"
        data = products.parse_metadata(html(node), URL)
        self.assertIsNone(data["price_min"])
        self.assertEqual(data["currency"], "")

    def test_malformed_metadata_image_authority_is_skipped(self):
        node = product_node()
        node["image"] = ["https://[broken/image", IMAGE]
        self.assertEqual(products.parse_metadata(html(node), URL)["images"], [IMAGE])

    def test_unknown_currency_offer_is_not_added_to_known_currency_range(self):
        node = product_node()
        node["offers"] = [{"price": "100", "priceCurrency": "VND"}, {"price": "20"}]
        data = products.parse_metadata(html(node), URL)
        self.assertEqual((data["price"], data["price_min"], data["price_max"], data["currency"]), (100, 100, 100, "VND"))
        node["offers"] = [{"price": "20"}, {"price": "30"}]
        data = products.parse_metadata(html(node), URL)
        self.assertEqual((data["price_min"], data["price_max"], data["currency"]), (20, 30, ""))

    def test_canonical_and_jsonld_identity_conflicts_are_rejected(self):
        node = product_node()
        other = "https://shopee.vn/product/999/888"
        node["url"] = other
        meta = f'<link rel="canonical" href="{other}"><meta property="og:title" content="Tên sản phẩm khác"><meta property="og:image" content="{IMAGE}">'
        with self.assertRaises(products.ProductInputError) as caught:
            products.parse_metadata(html(node, meta), URL)
        self.assertEqual(caught.exception.code, "source_identity_mismatch")
        with self.assertRaises(products.ProductInputError) as caught:
            products.parse_metadata(html(node, f'<meta property="og:title" content="Tên khác"><meta property="og:image" content="{IMAGE}">'), URL)
        self.assertEqual(caught.exception.code, "source_identity_mismatch")

    def test_cyclic_image_reference_terminates_and_keeps_valid_images(self):
        node = {"@graph": [dict(product_node(), image=[{"@id": "#image"}, IMAGE]), {"@id": "#image", "@type": "ImageObject", "contentUrl": {"@id": "#image"}}]}
        data = products.parse_metadata(html(node), URL)
        self.assertEqual(data["images"], [IMAGE])


class ProductRoutesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(server.app)
        cls.client.__enter__()
        server.AUTOMATION.stop.set()
        stream = io.BytesIO(); Image.new("RGB", (50, 40), "orange").save(stream, "PNG")
        cls.image_bytes = stream.getvalue()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        TMP.cleanup()

    def setUp(self):
        with server.connection() as database:
            for table in ("projects", "assets"):
                database.execute(f"DELETE FROM {table}")
        self.calls = []
        self.current_node = product_node()

    def network(self, request):
        self.calls.append(str(request.url))
        if request.url.host.endswith(".susercontent.com"):
            return httpx.Response(200, content=self.image_bytes, headers={"content-type": "image/png"})
        return httpx.Response(200, content=html(self.current_node), headers={"content-type": "text/html; charset=utf-8"})

    def fake_network(self):
        transport = httpx.MockTransport(self.network)
        return patch("product_input.httpx.Client", side_effect=lambda **kwargs: REAL_CLIENT(transport=transport, **kwargs))

    def test_import_refetches_saves_project_and_is_canonically_idempotent(self):
        with self.fake_network():
            first = self.client.post("/api/products/preview", json={"url": URL})
            self.assertEqual(first.status_code, 200, first.text)
            self.assertEqual(server.all_rows("projects"), [])
            self.current_node = product_node("Tên mới từ nguồn", "199000")
            result = self.client.post("/api/products/import", json={"url": URL, "product": {"title": "Nội dung không đáng tin"}})
            self.assertEqual(result.status_code, 200, result.text)
            imported = result.json()["project"]
            self.assertEqual(imported["title"], "Tên mới từ nguồn")
            self.assertEqual(imported["fields"]["Link affiliate"], "")
            self.assertEqual(imported["fields"]["Giá hiển thị"], "199.000 VND")
            self.assertEqual(imported["product_data"]["price"], 199000)
            self.assertTrue(server.asset_path(imported["image_id"], "image").is_file())
            again = self.client.post("/api/products/import", json={"url": "https://shopee.vn/another-title-i.123.456?utm_source=test"})
            self.assertEqual(again.status_code, 200, again.text)
            self.assertEqual(again.json()["project"]["id"], imported["id"])
            self.assertTrue(again.json()["reused"])
            self.assertEqual(len(server.all_rows("projects")), 1)
            self.assertEqual(len(server.all_rows("assets")), 1)
            self.assertEqual(sum("susercontent.com" in url for url in self.calls), 1)
            self.assertEqual(len(self.calls), 4)  # preview page + import page/image + reimport page

    def test_reimport_preserves_script_affiliate_brand_and_voice(self):
        with self.fake_network():
            first = self.client.post("/api/products/import", json={"url": URL}).json()["project"]
            first.update(title="Tiêu đề của tôi", brand="bapblustore", voice="vi-VN-NamMinhNeural", ratio="1:1")
            first["fields"].update({"Link affiliate": "https://s.shopee.vn/explicit", "Điểm nổi bật": "Ghi chú của tôi", "Lời kêu gọi riêng": "Xem tại nơi bán"})
            first["scenes"][0].update(title="Cảnh đã sửa", text="Lời thoại đã duyệt", duration=9)
            self.assertEqual(self.client.post("/api/projects", json=first).status_code, 200)
            self.current_node = product_node("Tên nguồn đổi", "234000")
            again = self.client.post("/api/products/import", json={"url": URL}).json()["project"]
        self.assertEqual(again["id"], first["id"])
        self.assertEqual(again["title"], "Tiêu đề của tôi")
        self.assertEqual(again["fields"]["Tên sản phẩm"], "Tiêu đề của tôi")
        self.assertEqual(again["scenes"], first["scenes"])
        self.assertEqual((again["voice"], again["brand"], again["ratio"]), ("vi-VN-NamMinhNeural", "bapblustore", "1:1"))
        self.assertEqual(again["fields"]["Link affiliate"], "https://s.shopee.vn/explicit")
        self.assertEqual(again["fields"]["Điểm nổi bật"], "Ghi chú của tôi")
        self.assertEqual(again["fields"]["Giá hiển thị"], "234.000 VND")
        self.assertNotIn("Mã shop Shopee", again["fields"])
        self.assertNotIn("Mã sản phẩm Shopee", again["fields"])
        self.assertEqual(again["product_data"]["shop_id"], "123")

    def test_resolve_uses_valid_cache_but_recovers_missing_source_image(self):
        with self.fake_network():
            first = self.client.post("/api/products/import", json={"url": URL}).json()["project"]
        with patch("product_input.preview", side_effect=AssertionError("must use saved input")):
            cached = products.resolve(server, "https://shopee.vn/name-i.123.456")
            self.assertEqual(cached["id"], first["id"])
        server.asset_path(first["image_id"], "image").unlink()
        with self.fake_network():
            recovered = products.resolve(server, URL)
        self.assertNotEqual(recovered["image_id"], first["image_id"])
        self.assertTrue(server.asset_path(recovered["image_id"], "image").is_file())

    def test_missing_metadata_returns_truthful_error_without_saving(self):
        transport = httpx.MockTransport(lambda request: httpx.Response(200, text="<html><title>Shopee Việt Nam</title></html>", headers={"content-type": "text/html"}))
        with patch("product_input.httpx.Client", side_effect=lambda **kwargs: REAL_CLIENT(transport=transport, **kwargs)):
            result = self.client.post("/api/products/preview", json={"url": URL})
            self.assertEqual(result.status_code, 422)
            self.assertEqual(result.json()["detail"]["code"], "metadata_unavailable")
            self.assertIn("images", result.json()["detail"]["missing_fields"])
            self.assertEqual(self.client.post("/api/products/import", json={"url": URL}).status_code, 422)
        self.assertEqual(server.all_rows("projects"), [])
        self.assertEqual(server.all_rows("assets"), [])

    def test_local_boundaries_unsafe_urls_and_media_rejection(self):
        self.assertEqual(self.client.post("/api/products/preview", json={"url": URL}, headers={"host": "evil.test"}).status_code, 403)
        self.assertEqual(self.client.post("/api/products/import", json={"url": URL}, headers={"origin": "https://evil.test"}).status_code, 403)
        with patch("product_input.httpx.Client") as client:
            self.assertEqual(self.client.post("/api/products/preview", json={"url": "https://127.0.0.1/private"}).status_code, 400)
            client.assert_not_called()
        self.current_node["image"] = "https://evil.test/image.jpg"
        with self.fake_network():
            response = self.client.post("/api/products/import", json={"url": URL})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(server.all_rows("projects"), [])
        self.assertFalse(any("evil.test" in url for url in self.calls))

    def test_product_data_rejects_oversized_and_invalid_nested_data(self):
        base = {"id": "f8430a54-1e39-4b8f-91ae-a290a99c846e", "studio": "product", "title": "Sản phẩm"}
        for data in [{"long": "a" * 20001}, {"list": list(range(201))}, {"big": {str(i): "a" * 10000 for i in range(14)}}]:
            response = self.client.post("/api/projects", json={**base, "product_data": data})
            self.assertEqual(response.status_code, 422, response.text)

    def test_exported_caption_preserves_normal_link_without_commission_claim(self):
        project = server.Project(id=uuid.uuid4(), studio="product", title="Sản phẩm", fields={"Link sản phẩm": URL, "Link affiliate": ""}, scenes=[{"text": "Xem thông tin sản phẩm.", "duration": 5}]).model_dump(mode="json")
        job_id = str(uuid.uuid4())
        server.put("jobs", {"id": job_id, "project_id": project["id"], "title": project["title"], "engine": "slideshow", "status": "queued", "snapshot": project})
        def render(_project, _engine, output, *_args):
            (output / "video.mp4").write_bytes(b"fixture-output")
            return "video.mp4", "video"
        with patch("media.render", side_effect=render):
            server.process_job(job_id)
        self.assertEqual(server.get("jobs", job_id)["status"], "done")
        caption = (server.DATA / "outputs" / job_id / "caption.txt").read_text()
        self.assertIn(URL, caption)
        self.assertNotIn("hoa hồng", caption)
        self.assertNotIn("Có liên kết tiếp thị", caption)


if __name__ == "__main__":
    unittest.main(verbosity=2)
