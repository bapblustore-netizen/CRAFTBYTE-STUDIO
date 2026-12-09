# MCP dùng chung dự án VPS — v1

Mã cầu nối nối MCP của ChatGPT Site với **dự án, tài nguyên và tác vụ trên VPS**. Nó không tạo một bản kịch bản riêng trong kho Site khi chế độ cầu nối đã được cấu hình. Mã có thể kiểm thử offline trước khi đặt credential; có mã không đồng nghĩa đã kết nối live.

## Phạm vi

Luồng truy cập: ChatGPT → MCP của Site → HTTPS `https://studio.craftbyte.asia` → **Nginx Basic Auth hiện có** → FastAPI/SQLite trên VPS.

Không thay cấu hình Nginx, tài khoản hoặc quyền truy cập khi triển khai mã này. Backend vẫn ở sau lớp Basic Auth của VPS, bind localhost và kiểm tra Host/Origin như trước. Namespace `/api/mcp-bridge/*` không có ngoại lệ xác thực hoặc CORS công khai. Không đưa user/password/token vào URL.

Site đang dùng: `appgprj_6b0d39ca915c8191af9700f506d6ea14`, origin `https://bapblu-creator-studio.workspace-914891.chatgpt.site`, endpoint `/mcp`. Metadata đã đọc ngày 09/12/2026 cho thấy Site có audience **public**. Không dựa vào audience để cho phép đọc dữ liệu VPS: worker luôn đối chiếu **Site-scoped user ID** với owner đã cấu hình, trước mọi lời gọi VPS. Không đổi audience trong công việc này.

## Cấu hình runtime, chưa điền giá trị thật trong repo

| Biến của Site | Giá trị / yêu cầu |
|---|---|
| `STUDIO_VPS_ORIGIN` | `https://studio.craftbyte.asia` — chỉ origin HTTPS này; không credentials, path khác `/`, query hoặc fragment. |
| `STUDIO_MCP_OWNER_ID` | Chính xác `oai-authenticated-user-id` của chủ Site. Lấy từ `GET /web-api/me` trong phiên chủ Site đã đăng nhập; ID này khác giữa các Site. Không thay bằng email, account ID hoặc giá trị người gọi tool tự cung cấp. |
| `STUDIO_VPS_BASIC_AUTH` | Giá trị header `Basic <base64(username:password)>` của credential VPS đã được quản trị viên xác minh; đánh dấu **`is_secret=true`** bằng native Sites environment tool. Base64 không phải mã hóa. Không lưu giá trị trong mã, manifest, `.env` có track, chat hoặc log. |

Sites hỗ trợ environment secrets ở runtime. Giá trị thay đổi có hiệu lực ở lần deployment kế tiếp. Đặt đủ ba biến trong cùng lượt cấu hình đã được duyệt, rồi triển khai theo quy trình Sites; không tạo token bypass Sign in with ChatGPT để thay cho owner ID.

Credential Basic phải qua lớp Nginx hiện có; Nginx xác thực rồi xóa `Authorization` trước khi proxy vào Python. Có thể dùng credential máy riêng với quyền phù hợp sau khi quản trị viên chuẩn bị; bản sửa này **không tạo, thay hoặc mở rộng credential**. Outbound fetch luôn cùng origin cố định, có timeout, `redirect: manual`, path/method allowlist và giới hạn phản hồi 2 MB. Redirect không được tiếp tục. Body lỗi upstream không được đưa vào phản hồi MCP; phản hồi chứa credential hoặc bản base64/decoded của credential bị từ chối toàn bộ, không thay chữ rồi ghi lại vào dự án.

### Ba trạng thái cấu hình

- **Không có cả ba biến:** giữ hành vi Site cũ với ba tool và kho sản phẩm/kịch bản riêng. Không giả vờ đã nối VPS.
- **Có bất kỳ biến nào nhưng thiếu/sai cấu hình:** từ chối thao tác cầu nối; không fallback sang kho Site. Giao diện Site không tiếp tục ghi dữ liệu cũ.
- **Đủ cấu hình và đúng owner:** MCP dùng VPS; lỗi xác thực/mạng/đang triển khai vẫn được báo, không fallback. “Đã cấu hình” chưa chứng minh quyền hoặc kết nối live đang hoạt động.

Xóa toàn bộ biến sẽ khôi phục chế độ Site cũ; chỉ thực hiện khi thực sự muốn quay lại chế độ đó. Không tự xóa biến khi credential hết hạn.

## Công cụ trong chế độ cầu nối

| Tool | Hành vi |
|---|---|
| `list_projects` | Danh sách dự án VPS, có cursor/limit và lọc studio tùy chọn. |
| `get_project` | Dự án đầy đủ và `revision` để dùng khi sửa hoặc dựng. |
| `list_assets`, `get_asset` | Tài nguyên thư viện VPS, metadata/nguồn/caption được chiếu theo cùng quy tắc với UI. |
| `list_jobs`, `get_job` | Tác vụ local và trạng thái thực; không trả snapshot nội bộ hoặc thông tin idempotency nội bộ. |
| `get_pipeline` | Tiến trình dự án, gồm kết quả từng bước/kênh theo backend. |
| `save_project_script` | Chỉ cập nhật `scenes` nếu `expected_revision` còn đúng. Cần đủ `title`, `text`, `duration`, `image_id` từng cảnh. Không sửa link, thiết lập provider hoặc media của dự án. |
| `render_clip` | Chỉ dự án studio **`clip`**, voice **`none`**, video có thật trong thư viện, mốc cắt hữu hạn và nằm trong thời lượng nguồn. Xếp hàng FFmpeg trim; giữ audio đã có trong nguồn. |
| `list_products`, `get_product` | Tên tương thích với ba tool cũ; đọc dự án `product` từ VPS. `images` là asset ID VPS, không phải hash ảnh kho Site. |
| `save_video_script` | Tên tương thích: cần `expected_revision`; đúng số dòng với các cảnh đã có, chỉ thay text, giữ title/duration/image_id. Thay cấu trúc cảnh phải dùng `save_project_script`. |

Có **12 tool** khi bật cầu nối, trong đó ba tên cũ được giữ để chuyển tiếp an toàn. Cursor của kho Site cũ không dùng cho danh sách VPS. Không có tool nhập sản phẩm/media, thay khóa, tạo audio, gọi Muse/Flow/OpenAI/Gemini, đăng bài hoặc mở provider có phí trong v1. Chuẩn bị dự án/clip trên VPS bằng UI rồi dùng MCP để đọc, soạn cảnh và cắt clip.

### Revision và idempotency

`get_project` trả revision SHA-256 của bản dự án hiện tại. `save_project_script` kiểm tra revision và ghi cảnh trong cùng transaction SQLite; bản nháp đã đổi trả `409`. Nội dung trống, ảnh sai loại/không tồn tại và thuộc tính ngoài schema bị từ chối. Không tự thay bằng kịch bản mẫu.

GET/POST `/api/projects` cũng trả `revision` chỉ dùng trong response/request, không lưu vào snapshot. Browser gửi lại token này khi lưu; token cũ bị từ chối. Sau lần MCP sửa cảnh, dự án có cờ bền `revision_required=true`: client cũ bỏ token cũng bị từ chối, không thể ghi đè kịch bản MCP; client không được xóa cờ này. Dự án mới/legacy chưa được MCP sửa vẫn chấp nhận client cũ. Importer cũ muốn cập nhật dự án đã khóa cần được nâng cấp để mang revision đã đọc; không bỏ khóa để nhập đè.

`POST /api/script` nhận `expected_revision` (bắt buộc với dự án đã khóa), kiểm tra trước khi gọi provider và kiểm tra lại snapshot sau khi provider trả lời. Dự án đổi trong lúc AI đang viết sẽ trả `409`. Route này chỉ trả gợi ý `scenes` và revision nguồn, không tự ghi kịch bản; việc áp dụng vẫn phải qua lưu có kiểm tra revision.

`render_clip` cần `project_id`, `expected_revision`, `request_id` UUID. Tạo một request ID cho một ý định dựng; retry sau timeout dùng **nguyên bộ ba**. Job ID được suy ra ổn định từ request ID và lưu với ý định trước khi gửi cho worker. Cùng ID/cùng ý định trả lại job đã có, kể cả done/failed/interrupted; cùng ID khác ý định trả `409`. Không tự dựng lại sau restart hoặc lỗi submit. Chỉ tạo request ID mới sau khi người dùng thực sự muốn một lần dựng mới.

## Giao diện cũ và thành phẩm

Khi bất kỳ biến cầu nối nào xuất hiện, `/`, `/web` và các trang HTML tương ứng hiển thị thông báo rõ kho Site cũ đã tạm dừng ghi, cùng link mở VPS. Các `/web-api/*` dữ liệu cũ bị khóa; `/web-api/me` chỉ cho biết danh tính của chính người đang đăng nhập và chế độ read-only để hỗ trợ cấu hình. Kho cũ được giữ nguyên; **không tự migration, xóa hoặc trộn ID**. Muốn chuyển dữ liệu cần một công việc riêng có ánh xạ project/asset và đối chiếu nội dung.

MCP chỉ trả metadata/đường dẫn thành phẩm; file VPS vẫn được Basic Auth bảo vệ. Không làm file công khai và không ký token vào URL để ChatGPT tự tải được. `has_audio=true` chứng minh có track, không bảo đảm có lời đúng hoặc âm thanh nghe được; vẫn cần nghe/kiểm tra âm thanh theo công cụ Studio.

Google Flow tiếp tục là bước tạo clip ở dịch vụ ngoài rồi nhập về VPS. Cầu nối không tiêu credit Flow và không biến số lượt dùng ChatGPT thành video/audio API quota. Nó cũng không thay thế quyền/token của các adapter xuất bản.

## Kiểm thử và bật live

Chạy riêng tiến trình:

```bash
python -m unittest discover -s tests -p test_mcp_bridge.py -v
node tests/test_mcp_bridge.mjs
node tests/test_web.mjs
node --check web/worker.mjs
```

Python kiểm tra cùng dữ liệu VPS, revision, giữ trường ngoài scenes, tài nguyên thật, clip-only, idempotency qua hoàn tất/restart/lỗi submit, boundary Host/Origin và FFmpeg trim thật giữ audio nguồn. JavaScript dùng fake fetch kiểm tra owner/partial config, HTTPS/URL/redirect, không lộ credential, không fallback BUCKET, tương thích tool và khóa giao diện cũ. Không dùng credential thật, gọi provider hoặc đăng bài.

Trước khi bật live còn cần: owner ID chính xác, credential Basic đã được quản trị viên xác minh, đặt các biến runtime an toàn và triển khai cả backend lẫn Site. Sau đó thử đọc một dự án và một lượt trim được phép, kiểm tra job thật. Credential/owner chưa đủ thì báo chưa kết nối; không hạ bảo vệ để hoàn tất thử nghiệm.
