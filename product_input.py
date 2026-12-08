"""Import only metadata Shopee makes available in a bounded public HTTPS page.

This is deliberately not an unofficial mobile API client or a browser scraper.
Missing prices and variants remain missing; an ordinary URL is never an affiliate URL.
"""
from __future__ import annotations
import asyncio
import io
import json
import re
import threading
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from html import unescape
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from fastapi import HTTPException, UploadFile
import httpx

SHOPS = {"shopee.vn", "www.shopee.vn", "s.shopee.vn", "shope.ee", "vn.shp.ee"}
MAX_IMAGES = 12
MAX_VARIANTS = 60
PAGE_LIMIT = 3_000_000
IMAGE_LIMIT = 8_000_000
MEDIA_LIMIT = 32_000_000
IMPORT_LOCK = threading.Lock()


class ProductInputError(ValueError):
    def __init__(self, code, message, status_code=422, product=None):
        super().__init__(message)
        self.code, self.status_code, self.product = code, status_code, product

    def detail(self):
        detail = {"code": self.code, "message": str(self)}
        if self.product is not None:
            detail.update(product=self.product, missing_fields=self.product["missing_fields"])
        return detail


def valid(url, image=False):
    """Validate every request and redirect, including malformed authority/port input."""
    if not isinstance(url, str) or not url or len(url) > 2048 or re.search(r"[\x00-\x20\\]", url):
        return False
    try:
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        allowed = (host == "cf.shopee.vn" or host.endswith(".susercontent.com")) if image else host in SHOPS
        return bool(parsed.scheme == "https" and allowed and not parsed.username and not parsed.password and parsed.port in (None, 443))
    except (ValueError, TypeError):
        return False


def product_identity(url):
    if not valid(url):
        return None
    path = urlsplit(url).path
    match = re.search(r"(?:-i\.)([0-9]{1,24})\.([0-9]{1,24})(?:/)?$", path)
    if not match:
        match = re.fullmatch(r"/product/([0-9]{1,24})/([0-9]{1,24})/?", path)
    return (str(int(match[1])), str(int(match[2]))) if match else None


def canonical_product_url(identity):
    return f"https://shopee.vn/product/{identity[0]}/{identity[1]}"


def _join(base, value):
    try:
        return urljoin(base, value)
    except (ValueError, TypeError):
        return ""


def read_url(client, url, image=False):
    limit = IMAGE_LIMIT if image else PAGE_LIMIT
    for _ in range(6):
        if not valid(url, image):
            raise ProductInputError("invalid_media_url" if image else "invalid_url", "Link không thuộc Shopee Việt Nam hoặc CDN ảnh được hỗ trợ.", 400)
        with client.stream("GET", url) as response:
            if response.is_redirect:
                location = response.headers.get("location")
                if not location:
                    raise ProductInputError("invalid_redirect", "Shopee trả về chuyển hướng không có địa chỉ đích.", 502)
                url = _join(url, location)
                continue
            response.raise_for_status()
            declared = response.headers.get("content-length", "")
            if declared.isdigit() and int(declared) > limit:
                raise ProductInputError("source_too_large", "Dữ liệu sản phẩm quá lớn.", 413)
            content_type = response.headers.get("content-type", "").split(";", 1)[0].lower()
            if not image and content_type and content_type not in {"text/html", "application/xhtml+xml"}:
                raise ProductInputError("metadata_unavailable", "Nguồn không trả về trang thông tin sản phẩm công khai.")
            data = bytearray()
            for block in response.iter_bytes():
                data.extend(block)
                if len(data) > limit:
                    raise ProductInputError("source_too_large", "Dữ liệu sản phẩm quá lớn.", 413)
            return bytes(data), url
    raise ProductInputError("too_many_redirects", "Link sản phẩm chuyển hướng quá nhiều lần.", 400)


def _types(node):
    values = node.get("@type", [])
    if isinstance(values, str):
        values = [values]
    return {value.rsplit("/", 1)[-1] for value in values if isinstance(value, str)} if isinstance(values, list) else set()


class ProductTags(HTMLParser):
    """Collect complete JSON-LD scripts, including linked graphs and item lists."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta, self.metas, self.products, self.nodes = {}, {}, [], []
        self.canonical = ""
        self.title = ""
        self._in_title = False
        self._json_chunks = None

    def handle_starttag(self, tag, attrs):
        attrs = {key.lower(): value or "" for key, value in attrs}
        if tag == "meta":
            key = (attrs.get("property") or attrs.get("name") or attrs.get("itemprop") or "").lower()
            if key:
                value = attrs.get("content", "")
                self.meta.setdefault(key, value)
                self.metas.setdefault(key, []).append(value)
        elif tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonical = attrs.get("href", "")
        elif tag == "script":
            self._json_chunks = [] if attrs.get("type", "").split(";", 1)[0].strip().lower() == "application/ld+json" else None
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        if tag != "script" or self._json_chunks is None:
            return
        raw = "".join(self._json_chunks).strip()
        self._json_chunks = None
        try:
            root = json.loads(raw)
        except (ValueError, RecursionError):
            return
        queue = [root]
        visited = 0
        while queue and visited < 6000:
            node = queue.pop(0)
            visited += 1
            if isinstance(node, list):
                queue.extend(node)
            elif isinstance(node, dict):
                self.nodes.append(node)
                if _types(node).intersection({"Product", "ProductGroup"}):
                    self.products.append(node)
                queue.extend(value for value in node.values() if isinstance(value, (dict, list)))

    def handle_data(self, data):
        if self._json_chunks is not None:
            self._json_chunks.append(data)
        if self._in_title:
            self.title += data


def _text(value, limit=4000):
    if not isinstance(value, (str, int, float)) or isinstance(value, bool):
        return ""
    value = re.sub(r"<[^>]*>", " ", unescape(str(value)))
    return re.sub(r"\s+", " ", value).strip()[:limit]


def _number(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    value = str(value).strip()
    # Do not guess whether a comma/full stop is a thousands or decimal separator.
    if not re.fullmatch(r"\d+(?:\.\d+)?", value):
        return None
    try:
        number = Decimal(value)
        if not number.is_finite() or number < 0 or number > Decimal("1000000000000"):
            return None
        return int(number) if number == number.to_integral_value() else float(number)
    except (InvalidOperation, OverflowError):
        return None


def _currency(value):
    return value.upper() if isinstance(value, str) and re.fullmatch(r"[A-Za-z]{3}", value) else ""


def _reference(node, index):
    if isinstance(node, dict) and set(node) == {"@id"} and isinstance(node.get("@id"), str):
        return index.get(node["@id"], node)
    return node


def _images(value, base_url, index):
    found = []
    queue = list(value) if isinstance(value, list) else [value]
    visited, processed = set(), 0
    while queue and len(found) < MAX_IMAGES and processed < 200:
        processed += 1
        item = _reference(queue.pop(0), index)
        if isinstance(item, dict):
            if id(item) in visited:
                continue
            visited.add(id(item))
            queue.extend(item.get(key) for key in ("url", "contentUrl") if item.get(key))
        elif isinstance(item, list):
            queue.extend(item[:200])
        elif isinstance(item, str):
            url = _join(base_url, item.strip())
            if valid(url, True) and url not in found:
                found.append(url)
    return found


def _prices(node, index, inherited_currency=""):
    entries = []
    queue = [(node, inherited_currency)]
    visited = 0
    while queue and visited < 500:
        value, inherited = queue.pop(0)
        visited += 1
        value = _reference(value, index)
        if isinstance(value, list):
            queue.extend((item, inherited) for item in value)
        elif isinstance(value, dict):
            currency = _currency(value.get("priceCurrency")) or inherited
            price, low, high = (_number(value.get(key)) for key in ("price", "lowPrice", "highPrice"))
            if price is not None:
                entries.append((price, currency))
            if low is not None and high is not None and low > high:
                low = high = None
            if low is not None:
                entries.append((low, currency))
            if high is not None:
                entries.append((high, currency))
            for key in ("offers", "priceSpecification"):
                if isinstance(value.get(key), (dict, list)):
                    queue.append((value[key], currency))
    currencies = {currency for _, currency in entries if currency}
    if len(currencies) > 1:
        return {"price": None, "price_min": None, "price_max": None, "currency": ""}
    if currencies:
        # An unlabelled offer must not inherit currency from a sibling offer.
        entries = [(price, currency) for price, currency in entries if currency in currencies]
    numbers = [price for price, _ in entries]
    minimum, maximum = (min(numbers), max(numbers)) if numbers else (None, None)
    return {"price": minimum if minimum == maximum else None, "price_min": minimum, "price_max": maximum, "currency": next(iter(currencies), "")}


def _node_identity(node, source_url):
    for key in ("url", "@id"):
        value = node.get(key)
        if isinstance(value, str):
            identity = product_identity(_join(source_url, value))
            if identity:
                return identity
    return None


def _identity_mismatch():
    return ProductInputError("source_identity_mismatch", "Trang Shopee trả về metadata của sản phẩm khác với link đã nhập. Chưa nhập dữ liệu để tránh gắn nhầm tên, giá hoặc ảnh.")


def _choose_product(tags, identity, source_url):
    candidates = []
    known_identities = {_node_identity(node, source_url) for node in tags.products} - {None}
    if known_identities and identity not in known_identities:
        raise _identity_mismatch()
    for node in tags.products:
        known = _node_identity(node, source_url)
        if known and known != identity:
            continue
        score = (100 if identity == known else 0) + (20 if "ProductGroup" in _types(node) else 0) + (10 if node.get("hasVariant") else 0)
        candidates.append((score, node))
    if not candidates:
        return {}
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    # A recommendation list without a matching product identity is not the current item.
    if len(candidates) > 1 and candidates[0][0] == 0:
        return {}
    return candidates[0][1]


def _variants(product, tags, index, source_url):
    candidates = product.get("hasVariant", [])
    candidates = candidates if isinstance(candidates, list) else [candidates]
    parent_id = product.get("@id")
    if parent_id:
        for node in tags.products:
            parent = node.get("isVariantOf")
            if parent == parent_id or (isinstance(parent, dict) and parent.get("@id") == parent_id):
                candidates.append(node)
    variants, seen = [], set()
    for item in candidates:
        item = _reference(item, index)
        if not isinstance(item, dict) or item is product:
            continue
        options = {}
        for key in ("color", "size", "material", "pattern"):
            value = _text(item.get(key), 150)
            if value:
                options[key] = value
        properties = item.get("additionalProperty", [])
        for prop in properties if isinstance(properties, list) else [properties]:
            if isinstance(prop, dict) and len(options) < 12:
                name, value = _text(prop.get("name"), 100), _text(prop.get("value"), 150)
                if name and value:
                    options[name] = value
        variant = {"id": _text(item.get("productID") or item.get("sku") or item.get("@id"), 200), "name": _text(item.get("name"), 300), "sku": _text(item.get("sku"), 200),
                   **_prices(item.get("offers", {}), index, _currency(item.get("priceCurrency"))), "image": next(iter(_images(item.get("image"), source_url, index)), ""), "options": options}
        if not (variant["id"] or variant["name"] or options):
            continue
        key = json.dumps(variant, sort_keys=True, ensure_ascii=False)
        if key not in seen:
            variants.append(variant)
            seen.add(key)
        if len(variants) >= MAX_VARIANTS:
            break
    return variants


def parse_metadata(raw, source_url):
    tags = ProductTags()
    try:
        tags.feed(raw.decode("utf-8", "replace") if isinstance(raw, bytes) else raw)
        tags.close()
    except (ValueError, RecursionError):
        raise ProductInputError("metadata_unavailable", "Shopee chưa cung cấp dữ liệu sản phẩm công khai có thể đọc được.")
    identity = product_identity(source_url)
    for value in (tags.canonical, tags.meta.get("og:url", "")):
        candidate = product_identity(_join(source_url, value)) if value else None
        if identity and candidate and identity != candidate:
            raise _identity_mismatch()
        if not identity and candidate:
            identity = candidate
    if not identity:
        raise ProductInputError("invalid_product_url", "Cần link chi tiết sản phẩm Shopee, không phải trang chủ hoặc trang đăng nhập.", 422)
    index = {node["@id"]: node for node in tags.nodes if isinstance(node.get("@id"), str) and len(node) > 1}
    product = _choose_product(tags, identity, source_url)
    title = _text(product.get("name") or tags.meta.get("og:title") or tags.title, 500)
    if not product:
        normalized = title.casefold().strip()
        generic = normalized in {"shopee", "shopee việt nam", "shopee vietnam", "shopee singapore"}
        generic = generic or any(value in normalized for value in ("đăng nhập", "log in", "login", "captcha", "access denied", "verify your", "mua và bán", "mua sắm trực tuyến"))
        if generic:
            title = ""
        title = re.sub(r"\s*[|–-]\s*Shopee(?: Việt Nam| Vietnam)?\s*$", "", title, flags=re.I)
    images = _images(product.get("image"), source_url, index)
    for key in ("og:image", "og:image:url", "og:image:secure_url"):
        for image in _images(tags.metas.get(key, []), source_url, index):
            if image not in images and len(images) < MAX_IMAGES:
                images.append(image)
    variants = _variants(product, tags, index, source_url)
    prices = _prices(product.get("offers", {}), index, _currency(product.get("priceCurrency")))
    if prices["price_min"] is None:
        price = next((_number(tags.meta.get(key)) for key in ("product:price:amount", "og:price:amount", "price") if _number(tags.meta.get(key)) is not None), None)
        currency = next((_currency(tags.meta.get(key)) for key in ("product:price:currency", "og:price:currency", "pricecurrency") if _currency(tags.meta.get(key))), "")
        prices = {"price": price, "price_min": price, "price_max": price, "currency": currency if price is not None else ""}
    if prices["price_min"] is None and variants:
        offers = [{"price": variant["price"], "lowPrice": variant["price_min"], "highPrice": variant["price_max"], "priceCurrency": variant["currency"]} for variant in variants]
        prices = _prices(offers, index)
    result = {"title": title, "description": _text(product.get("description") or tags.meta.get("og:description") or tags.meta.get("description")),
              "source_url": source_url, "canonical_url": canonical_product_url(identity), "shop_id": identity[0], "item_id": identity[1], "product_key": ":".join(identity),
              "images": images, **prices, "variants": variants, "fetched_at": datetime.now(timezone.utc).isoformat(), "source": "public_metadata", "missing_fields": [], "warnings": []}
    result["missing_fields"] = [key for key in ("title", "description", "images", "currency", "variants") if not result[key]]
    if result["price_min"] is None:
        result["missing_fields"].append("price")
    if len(images) >= MAX_IMAGES:
        result["warnings"].append(f"Mỗi lần nhập hỗ trợ tối đa {MAX_IMAGES} ảnh từ metadata công khai.")
    if len(variants) >= MAX_VARIANTS:
        result["warnings"].append(f"Mỗi lần nhập hỗ trợ tối đa {MAX_VARIANTS} phân loại từ metadata công khai.")
    shortened = False
    while result["variants"] and len(json.dumps(result, ensure_ascii=False).encode("utf-8")) > 115000:
        result["variants"].pop()
        shortened = True
    if shortened:
        result["warnings"].append("Metadata phân loại vượt giới hạn kích thước; chỉ hiển thị các phân loại đã đọc được trong giới hạn.")
    if not title or not images:
        raise ProductInputError("metadata_unavailable", "Shopee chưa cung cấp đủ tên/ảnh sản phẩm trên trang công khai. Có thể nhập dữ liệu sản phẩm được phép sử dụng qua extension; giá và phân loại không có sẽ được để trống.", product=result)
    return result


def preview(link, client=None):
    link = link.strip() if isinstance(link, str) else link
    if not valid(link):
        raise ProductInputError("invalid_url", "Nhập link HTTPS của sản phẩm Shopee Việt Nam.", 400)
    try:
        if client is None:
            with httpx.Client(timeout=httpx.Timeout(20, connect=10), follow_redirects=False, trust_env=False) as session:
                raw, source_url = read_url(session, link)
        else:
            raw, source_url = read_url(client, link)
        return parse_metadata(raw, source_url)
    except ProductInputError:
        raise
    except httpx.HTTPStatusError as exc:
        code = "source_blocked" if exc.response.status_code in {401, 403, 429} else "source_unavailable"
        raise ProductInputError(code, f"Shopee trả mã HTTP {exc.response.status_code}; chưa lấy được metadata công khai. Studio không vượt qua bước đăng nhập hay xác minh của Shopee.", 502) from exc
    except httpx.HTTPError as exc:
        raise ProductInputError("source_unavailable", "Chưa kết nối được trang sản phẩm Shopee. Vui lòng thử lại hoặc dùng dữ liệu sản phẩm đã nhập.", 502) from exc


def _project_identity(project):
    fields = project.get("fields", {})
    data = project.get("product_data") or {}
    key = data.get("product_key", "")
    if isinstance(key, str) and re.fullmatch(r"\d{1,24}:\d{1,24}", key):
        return tuple(str(int(value)) for value in key.split(":"))
    for name in ("URL nguồn", "Link sản phẩm", "Link affiliate"):
        if identity := product_identity(fields.get(name, "")):
            return identity
    return None


def find_existing(s, link, identity=None):
    identity = identity or product_identity(link)
    rows = [project for project in s.all_rows("projects") if project.get("studio") == "product"]
    # Prefer the imported source project over derived campaign projects.
    rows.sort(key=lambda project: bool(project.get("product_data")), reverse=True)
    for project in rows:
        fields = project.get("fields", {})
        if identity and _project_identity(project) == identity:
            return project
        if link in (fields.get("URL nguồn"), fields.get("Link sản phẩm"), fields.get("Link affiliate")):
            return project
    return None


def _asset_exists(s, image_id):
    if not image_id:
        return False
    try:
        return s.asset_path(image_id, "image").is_file()
    except (ValueError, HTTPException, OSError, KeyError):
        return False


def _saved_images_exist(s, project):
    ids = [scene.get("image_id") for scene in project.get("scenes", []) if scene.get("image_id")]
    if project.get("image_id"):
        ids.append(project["image_id"])
    return bool(ids) and all(_asset_exists(s, image_id) for image_id in ids)


def _asset_entries(data):
    entries = data.get("asset_images", [])
    return [entry for entry in entries if isinstance(entry, dict) and isinstance(entry.get("url"), str) and isinstance(entry.get("id"), str)] if isinstance(entries, list) else []


def _download_images(s, product, previous=None):
    old = (previous or {}).get("product_data") or {}
    old_assets = {entry["url"]: entry["id"] for entry in _asset_entries(old)}
    assets, warnings, downloaded = [], [], 0
    with httpx.Client(timeout=httpx.Timeout(20, connect=10), follow_redirects=False, trust_env=False) as client:
        for index, url in enumerate(product["images"][:MAX_IMAGES]):
            previous_id = old_assets.get(url)
            if previous_id and _asset_exists(s, previous_id):
                assets.append({"url": url, "id": previous_id})
                continue
            try:
                data, _ = read_url(client, url, True)
                downloaded += len(data)
                if downloaded > MEDIA_LIMIT:
                    warnings.append("Đã đạt giới hạn 32 MB ảnh cho một lần nhập; các ảnh còn lại chưa được tải.")
                    break
                asset = asyncio.run(s.upload_asset(UploadFile(file=io.BytesIO(data), filename="shopee-product.jpg")))
                assets.append({"url": url, "id": asset["id"]})
            except (ProductInputError, httpx.HTTPError, HTTPException, OSError, ValueError):
                warnings.append(f"Ảnh {index + 1} chưa tải được hoặc không phải tệp ảnh hợp lệ.")
    if not assets:
        raise ProductInputError("media_unavailable", "Không tải được ảnh sản phẩm hợp lệ từ CDN được hỗ trợ. Chưa lưu dự án; có thể nhập ảnh được phép sử dụng qua extension.", product=product)
    return assets, warnings


def _display_price(product):
    low, high, currency = product["price_min"], product["price_max"], product["currency"]
    if low is None or not currency:
        return ""
    def formatted(value):
        return f"{value:,}".replace(",", ".") if isinstance(value, int) else str(value)
    amount = formatted(low) if low == high or high is None else f"{formatted(low)} – {formatted(high)}"
    return amount + " " + currency


def _retained_title(product, previous=None):
    previous = previous or {}
    source_title = str((previous.get("product_data") or {}).get("title", ""))[:150]
    current_title = previous.get("title", "")[:150]
    current_field = previous.get("fields", {}).get("Tên sản phẩm", "")[:150]
    if current_title and (not source_title or current_title != source_title):
        return current_title
    if current_field and source_title and current_field != source_title:
        return current_field
    return product["title"][:150]


def _source_fields(product, previous=None):
    fields = dict((previous or {}).get("fields", {}))
    # These technical identifiers belong in product_data, never in narration fields.
    fields.pop("Mã shop Shopee", None)
    fields.pop("Mã sản phẩm Shopee", None)
    updates = {"Tên sản phẩm": _retained_title(product, previous), "URL nguồn": product["canonical_url"], "Link sản phẩm": product["source_url"],
               "Giá hiển thị": _display_price(product)}
    if "Điểm nổi bật" not in fields:
        updates["Điểm nổi bật"] = product["description"][:2000]
    if "Link affiliate" not in fields:
        updates["Link affiliate"] = ""
    # Preserve all custom fields even for an old project at its 20-field limit.
    for name, value in updates.items():
        if name in fields or len(fields) < 20:
            fields[name] = value
    return fields


def import_product(s, link):
    # Fetch again: the server never accepts a client-edited preview as source truth.
    product = preview(link)
    with IMPORT_LOCK:
        previous = find_existing(s, link, (product["shop_id"], product["item_id"]))
        assets, warnings = _download_images(s, product, previous)
        ids = [asset["id"] for asset in assets]
        obj = dict(previous or {})
        old_data = obj.get("product_data") or {}
        old_asset_ids = {entry["id"] for entry in _asset_entries(old_data)}
        title = _retained_title(product, previous)
        obj.update(id=obj.get("id") or str(uuid.uuid4()), studio="product", title=title,
                   fields=_source_fields(product, previous), product_data={**product, "asset_images": assets, "warnings": product["warnings"] + warnings})
        if not obj.get("scenes"):
            obj["scenes"] = [{"image_id": image_id} for image_id in ids]
        else:
            # Recover a missing source asset only when its original URL is known.
            replacement = {entry["id"]: next((asset["id"] for asset in assets if asset["url"] == entry["url"]), None) for entry in _asset_entries(old_data)}
            obj["scenes"] = [dict(scene) for scene in obj["scenes"]]
            for scene in obj["scenes"]:
                image_id = scene.get("image_id")
                if image_id and not _asset_exists(s, image_id) and replacement.get(image_id):
                    scene["image_id"] = replacement[image_id]
        if not obj.get("image_id") or obj.get("image_id") in old_asset_ids or not _asset_exists(s, obj["image_id"]):
            obj["image_id"] = ids[0]
        saved = s.save_project(s.Project.model_validate(obj))
        return {"project": saved, "product": product, "reused": previous is not None, "warnings": product["warnings"] + warnings}


def resolve(s, link):
    """Backward-compatible campaign input; reuse only a project with valid image files."""
    link = link.strip() if isinstance(link, str) else link
    if not valid(link):
        raise ProductInputError("invalid_url", "Nhập link HTTPS của sản phẩm Shopee Việt Nam.", 400)
    previous = find_existing(s, link)
    if previous and _saved_images_exist(s, previous):
        return previous
    product = preview(link)
    if previous is None:
        previous = find_existing(s, link, (product["shop_id"], product["item_id"]))
        if previous and _saved_images_exist(s, previous):
            return previous
    assets, _ = _download_images(s, product, previous)
    return {"title": _retained_title(product, previous), "fields": _source_fields(product, previous), "scenes": [{"image_id": asset["id"]} for asset in assets],
            "image_id": assets[0]["id"], "product_data": {**product, "asset_images": assets}}
