"""Read public Shopee product metadata from a bounded HTTPS response."""
import asyncio
import io
import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
from fastapi import UploadFile
import httpx

SHOPS={"shopee.vn","www.shopee.vn","s.shopee.vn","shope.ee","vn.shp.ee"}

def valid(url, image=False):
    u=urlsplit(url)
    host=u.hostname or ""
    allowed=(host=="cf.shopee.vn" or host.endswith(".susercontent.com")) if image else host in SHOPS
    return u.scheme=="https" and allowed and not u.username and not u.password and u.port in (None,443)

def read_url(client,url,image=False):
    limit=10_000_000 if image else 3_000_000
    for attempt in range(6):
        if not valid(url,image):raise ValueError("Link không thuộc Shopee Việt Nam hoặc CDN ảnh được hỗ trợ.")
        with client.stream("GET",url) as response:
            if response.is_redirect:
                url=urljoin(url,response.headers["location"])
                continue
            response.raise_for_status()
            data=bytearray()
            for block in response.iter_bytes():
                data.extend(block)
                if len(data)>limit:raise ValueError("Dữ liệu sản phẩm quá lớn.")
            return bytes(data),url
    raise ValueError("Link sản phẩm chuyển hướng quá nhiều lần.")

class ProductTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta={}
        self.json_script=False
        self.products=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=="meta":self.meta[a.get("property") or a.get("name")]=a.get("content","")
        if tag=="script":self.json_script=a.get("type")=="application/ld+json"
    def handle_endtag(self,tag):
        if tag=="script":self.json_script=False
    def handle_data(self,data):
        if not self.json_script:return
        try: nodes=json.loads(data)
        except ValueError:return
        queue=list(nodes) if isinstance(nodes,list) else [nodes]
        while queue:
            node=queue.pop()
            if isinstance(node,dict):
                if node.get("@type")=="Product":self.products.append(node)
                if isinstance(node.get("@graph"),list):queue.extend(node["@graph"])

def resolve(s,link):
    for p in s.all_rows("projects"):
        if p["studio"]=="product" and link in (p["fields"].get("Link affiliate"),p["fields"].get("URL nguồn")):
            return p
    with httpx.Client(timeout=20) as client:
        raw,url=read_url(client,link)
        tags=ProductTags()
        tags.feed(raw.decode("utf-8","replace"))
        product=next(iter(tags.products),{})
        if not product and not (re.search(r'(?:-i\.|/product/)\d+[./]\d+',urlsplit(url).path)):
            raise ValueError("Cần link chi tiết sản phẩm Shopee.")
        title=product.get("name") or tags.meta.get("og:title","")
        imgs=product.get("image") or tags.meta.get("og:image")
        if not title or not imgs:raise ValueError("Shopee chưa cung cấp tên/ảnh trên trang công khai. Nhập sản phẩm bằng extension rồi chạy lại cùng link.")
        ids=[]
        for img in (imgs if isinstance(imgs,list) else [imgs])[:6]:
            img=img.get("url") if isinstance(img,dict) else img
            if not isinstance(img,str) or not valid(img,True):continue
            data,_=read_url(client,img,True)
            asset=asyncio.run(s.upload_asset(UploadFile(file=io.BytesIO(data),filename="product.jpg")))
            ids.append(asset["id"])
        if not ids:raise ValueError("Thiếu ảnh sản phẩm. Hãy nhập qua extension Shopee.")
        return {"title":title[:150],"fields":{"Tên sản phẩm":title[:150],"URL nguồn":url,"Link affiliate":link},
                "scenes":[{"image_id":i} for i in ids],"image_id":ids[0]}
