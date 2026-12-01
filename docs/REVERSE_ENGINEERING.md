# iCast frontend → hợp đồng backend và bản dựng độc lập

Ngày phân tích: 30/11/2026. Nguồn: iCast.rar và ảnh tiến trình 7 bước do người dùng cung cấp. Đích: craftbyte Studio, Windows localhost; UI giữ hướng Craftbyte đen ấm/vàng.

## Mức độ bằng chứng

- **Quan sát được**: 72 bundle JavaScript chứa 698 tham chiếu `/api/…`, 255 chuỗi đường dẫn khác nhau. Đây không phải 255 endpoint đã xác minh: có chuỗi tiền tố, endpoint động và call site trùng. `reverse/api_inventory.json` lưu file, SHA-256, offset và đoạn call site. `method_candidate` chỉ là gợi ý lân cận, KHÔNG dùng như OpenAPI.
- **Suy luận**: mô hình entity, hàng đợi, quan hệ scene/account/output được suy từ request và cách frontend đọc response. Không thể khôi phục thuật toán backend chính xác chỉ từ UI.
- **Không có bằng chứng**: cơ chế xác thực Muse bên trong iCast, thuật toán polling/quota cụ thể, tự tải media xuống ổ đĩa, mã hóa cookie, cách tính phí, xử lý lỗi gửi trùng.
- Backend gốc là `icast.cp313-win_amd64.pyd`, module Windows/Python 3.13 đã biên dịch. Không có mã Python backend để đọc; không chạy binary gốc. Bản mới là implementation độc lập, không phải backend gốc được dịch ngược hoàn chỉnh.

Chạy lại inventory (không thực thi JavaScript gốc):

```bash
python tools/inventory_frontend.py /path/to/.next/static/chunks docs/reverse/api_inventory.json
```

## Các miền chức năng suy ra

| Dấu hiệu frontend | Trách nhiệm backend tương ứng | Cách triển khai mới |
|---|---|---|
| `/api/product/fetch`, `/products`, `/videos`, `/preview` | Nhập sản phẩm, tài nguyên, render và preview | Extension đọc trang đang mở; multipart vào localhost; Project/Scene/Asset/Job |
| `/api/projects`, `/chapters/{…}`, `/shots/{…}` | Phân cấp truyện/chương/cảnh | Hiện dùng Project → Scene, chưa có đầy đủ chapter model |
| `/api/tts/…`, `/audio-lab/…` | Giọng đọc, xử lý audio, phụ đề | Edge TTS tùy chọn + FFmpeg; chưa clone voice/ASR |
| `/api/muse/clips`, `/stories`, `/skills` | Clip AI, story dài, prompt skill | Clip queue + adapter; story dài/skills còn thiếu |
| `/api/ai-accounts/muse-web/…` | Session, quota, chọn tài khoản | Danh sách email alias do người dùng cấu hình; adapter bên thứ ba giữ session |
| `/api/workflow/…`, `/check`, `/film-capabilities` | Đồ thị workflow và kiểm tra engine | Storyboard tuyến tính; chưa có workflow DAG tổng quát |
| `/api/facebook/status`, `/targets`, `/connect`, `/upload`, `/uploads` | Kết nối Page, upload/publish và trạng thái | Page token qua .env; Reels adapter, draft approval và local scheduler; chưa OAuth UI |

## Muse: các hợp đồng client được đọc thủ công

Nguồn chính: `app/muse/page-174745fc30bcd112.js` và `app/accounts/page-29cd870f1ccaba25.js`, đường dẫn đầy đủ trong inventory.

| API **nội bộ iCast** | Request/response quan sát từ frontend |
|---|---|
| GET `/api/muse/catalog`, `/overview` | Catalog option; overview chứa counts/paused, accounts.logged_in/ready/remaining.video |
| POST `/api/muse/refs` | Multipart `file`; ảnh tham chiếu có `path` |
| GET `/api/muse/clips` | Query `status`, `q`, `order`, `kind`; response `items`, `counts` |
| POST `/api/muse/clips` | `{kind,prompts,options,run}`; options gồm style/camera/ratio/duration/voice/refs/combine/character_ids/auto_characters |
| GET, PUT `/api/muse/clips/{id}` | Đọc/sửa clip; field editor lấy từ clip |
| POST `/api/muse/clips/{id}/regenerate`, `/extend` | Regenerate `{}`; extend `{prompt}` |
| POST `/api/muse/run`, `/retry`, `/stop`, `/delete`, `/zip` | `{ids}`; một số action cho ids=null |
| POST `/api/muse/stitch` | `{ids,ratio}`; timeout client dài không chứng minh backend job hoặc tính idempotent |
| POST `/api/muse/queue` | `{paused}` |
| GET, POST `/api/muse/stories` | Tạo `{plan,options,run}` |
| POST story `/{id}/write`, `/images`, `/videos`, `/approve`, `/render` | Images/videos có indexes/redo; approve có kind/indexes/approved; render có tùy chọn lời đọc |
| PUT story `/{id}/scenes/{index}` | Sửa scene; upload ảnh riêng bằng multipart |
| GET/POST/PUT/DELETE `/api/muse/skills…`; POST `/longform` | CRUD prompt skill và tạo truyện dài; chưa triển khai toàn bộ trong bản mới |

Clip status xuất hiện: `draft`, `queued`, `running`, `done`, `failed`, `stopped`. Field UI đọc: id, kind, prompt, title, options, final_prompt, characters, account, latency_ms, url, thumb_url, error, story_id, story_title, scene_index.

Các option trên phản ánh giao diện iCast, **không chứng minh Muse có parameter HTTP cùng tên**. Ví dụ duration trong UI không thể được biến thành duration của useapi; adapter mới đưa yêu cầu tỉ lệ vào prompt theo tài liệu nhà cung cấp.

Accounts: thêm `{label,site,image_limit,video_limit,cookies}`; import `{text,site}`; đổi cookies theo account; chọn primary; auto-rotate `{enabled}`; reset; open/check/test/close session. Trạng thái frontend: ready/full/resting/logged_out/invalid/importing. Bộ đếm local today.image/video và full.image/video không đủ để suy ra credit hoặc quota thực tế tại Muse. Reset local không đồng nghĩa được cấp lại quota.

Frontend hiển thị media URL khi clip done, có nút download và ZIP. Chỉ từ đó **không thể kết luận** iCast đã tự tải video về đĩa trước khi người dùng bấm nút.

## Quy trình 7 bước trong ảnh tham khảo

| Bước | Artifact/logic cần có | Trạng thái trong bản mới |
|---|---|---|
| 1. Trích xuất | Văn bản/sản phẩm/nguồn → dữ liệu cấu trúc | Metadata Shopee hoặc nội dung nhập; chưa tự phân tích nhân vật trong truyện |
| 2. Ảnh nhân vật | Profile/reference assets dùng xuyên cảnh | Ảnh sản phẩm/nhân vật đã chọn; chưa sinh nhân vật nhất quán tự động |
| 3. Phân cảnh | Scene title/text/duration/reference | Mẫu, OpenAI JSON Schema, hoặc ChatGPT JSON nhập tay |
| 4. Lồng tiếng | Audio từng cảnh, duration thật | Edge TTS hoặc audio có sẵn; không có audio hiện Bỏ qua |
| 5. Dựng hình | Frame/clip gắn scene và reference | Pillow tạo frame từ ảnh/chữ; Muse là nhánh tạo clip riêng |
| 6. Ghép video | Mã hóa, mux audio, MP4 và SRT | FFmpeg slideshow; Muse tải clip riêng, chưa stitch nhiều clip AI |
| 7. Xuất bản | Gói export + trạng thái publish từ nền tảng | MP4/ZIP sẵn sàng khác với Facebook xác nhận published |

`pipeline.py` và `/api/projects/{id}/pipeline` tổng hợp từ input đã lưu và sự kiện render thật. Media renderer ghi voice/visuals/compose vào job. Không biến bước bỏ qua thành thành công; không đánh dấu xuất MP4 là đã đăng Page. Tiến trình thuộc lần chạy gần nhất, bản nháp chỉnh sau không thay đổi output cũ.

Ảnh gốc có trạng thái 7/7 đồng thời cảnh báo ảnh tạm. Không lấy điều đó làm bằng chứng nhân vật đã được AI tạo nhất quán. Bản mới hiển thị rõ dùng ảnh có sẵn/thẻ chữ.

## Cơ chế tích hợp mới

**OpenAI:** server dùng Responses API + JSON Schema, kiểm tra completed/refusal và validate scene bằng Pydantic. Model do người dùng cấu hình. Không fallback ngầm sang Gemini. ChatGPT thủ công là copy brief → dán JSON → kiểm tra → lưu; không sử dụng session cookie ChatGPT làm API key. ChatGPT/API billing riêng, có thể có ưu đãi theo gói tài khoản.

**Muse:** chưa xác minh một public Muse API chính thức đủ cho workflow này. Có adapter tùy chọn theo API được useapi.net công bố; useapi là bên thứ ba, không đại diện Meta. Chỉ kích hoạt khi đặt MUSE_PROVIDER=useapi và token riêng. Người dùng tự đăng ký tài khoản ở nhà cung cấp trước; studio chỉ lưu email alias, không tự lấy cookie/mật khẩu. Khi chạy, prompt và ảnh tham chiếu được gửi đến useapi.

Local state: queued → submitting → polling → downloading → done. Ghi provider_job_id ngay khi được trả. Lỗi quota rõ ràng 429 + retryAt dẫn đến cooldown và chọn account khác nếu đã bật rotate; ảnh được upload lại đúng account mới. Lỗi mạng lúc submit → needs_review, không submit lại. Lỗi download → backoff, tiếp tục tải cùng asset. Download vào .part, giới hạn bytes, ffprobe xác minh rồi rename. Tất cả tài khoản nghỉ → waiting_quota. Không reset quota và không chuyển account cho mọi lỗi 429.

Nhà cung cấp có thể thay đổi API hoặc giới hạn. Quota hiển thị là snapshot khi kiểm tra, không phải đồng hồ token liên tục. Account bị chặn/đăng xuất cần xử lý ở provider. Đổi tài khoản không tạo thêm hạn mức cho cùng tài khoản.

**Facebook:** Reels Page qua Graph API; start → upload bytes → poll processing → finish PUBLISHED → poll publishing. Ghi video_id trước upload. Draft bắt buộc duyệt caption, đúng Page, giờ đăng. SHA-256 khóa nội dung file đã duyệt. Kết quả mạng mơ hồ khi start/upload/finish → needs_review; đối chiếu video_id, không gửi lại mù. Máy tắt thì lịch chưa chạy, mở lại xử lý lịch đã đến hạn. Đây là scheduler cục bộ, chưa phải lịch lưu trên Meta. Chỉ Reel/video; chưa tự đăng status text/album ảnh, chưa OAuth UI.

**Extension:** MV3 activeTab + scripting, chỉ đọc khi người dùng yêu cầu. Ưu tiên Product JSON-LD, sau đó og:image và ảnh lớn ở phần đầu main. Chọn ảnh thủ công vì DOM có thể lẫn đề xuất. CDN allowlist; không cookie. Background fetch bytes, gửi multipart vào đúng localhost8080 với pairing token. Backend không fetch URL ảnh do trang gửi. Import ID chống tạo lặp cùng lần gửi. Pair/revoke chỉ same-origin, CORS chỉ endpoint import với chrome-extension origin và token hợp lệ.

## Tài liệu bên ngoài dùng để thiết kế

Đối chiếu ngày 30/11/2026; mã nguồn chưa được thử live với các tài khoản của người dùng.

- OpenAI Structured Outputs: https://developers.openai.com/api/docs/guides/structured-outputs.md
- Billing: https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform
- useapi video: https://useapi.net/docs/api-muse-v1/post-muse-jobs-video
- useapi jobs: https://useapi.net/docs/api-muse-v1/get-muse-jobs-jobid
- useapi accounts: https://useapi.net/docs/api-muse-v1/get-muse-accounts
- useapi assets: https://useapi.net/docs/api-muse-v1/get-muse-assets-assetId
- Facebook Reels: https://developers.facebook.com/documentation/video-api/guides/reels-publishing
- Graph reference: https://developers.facebook.com/docs/graph-api/reference/page/video_reels/
- Chrome activeTab: https://developer.chrome.com/docs/extensions/develop/concepts/activeTab
- Chrome network: https://developer.chrome.com/docs/extensions/develop/concepts/network-requests
