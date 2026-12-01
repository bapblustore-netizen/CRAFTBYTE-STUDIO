# Kiến trúc và điểm mở rộng

## Frontend

`dist/index.html`, `style.css`, `app.js`, `connections.js`, `catalog.json`. Không cần build. Hash route giúp chạy trên static hosting và cùng backend Python. Một danh mục studio điều khiển navigation và biểu mẫu; các route phụ là home, studios, library, queue, calendar, accounts, settings, guide.

Chế độ hosted lưu JSON trong localStorage. Chế độ localhost gọi API cùng origin. Media không được tải lên hosting preview; API key không nhận từ client. Có escape HTML cho dữ liệu tự nhập.

## Backend local

FastAPI một worker, SQLite WAL, thư mục assets và outputs. `ThreadPoolExecutor(max_workers=1)` xử lý tuần tự. Job lưu snapshot; khởi động đánh dấu queue/running cũ là interrupted. Không tự replay các tác vụ có thể tính phí.

API chính:

| Endpoint | Thao tác |
|---|---|
| GET /api/health | Kiểm tra cấu hình, không lộ key |
| GET, POST /api/projects | Liệt kê/lưu dự án |
| GET, POST /api/assets | Liệt kê/upload media |
| POST /api/script | Viết cảnh bằng OpenAI mặc định; Gemini chỉ khi chọn provider |
| GET, POST /api/jobs | Liệt kê/tạo tác vụ |
| GET /api/jobs/{id}/package | ZIP của tác vụ hoàn tất |
| GET, POST /api/schedules | Lưu kế hoạch thủ công |

Bảo vệ local: chỉ chấp nhận Host localhost/127.0.0.1, kiểm tra Origin của mutation, chỉ CORS hẹp cho extension import có pairing token, không mount thư mục data root hoặc .env. Đây không thay thế authentication khi triển khai mạng LAN/cloud.

## Engine

`media.render` chọn slideshow, waveform, audio, trim, dub hoặc tts. FFmpeg luôn dùng argv list không `shell=True`. Nội dung chữ được Pillow đưa vào ảnh để không phải nội suy ký tự người dùng vào filter graph. Scene SRT được tạo cùng duration; chữ trên video là văn bản cảnh tĩnh, không phải karaoke.

Gemini adapter ở `server.gemini`: key từ môi trường, model do người dùng chọn, HTTPS endpoint cố định, response validation, không ghi payload/key vào log. HTTP lỗi được chuyển thành thông báo tổng quát. Không tự fallback sang provider tính phí khác.

## Triển khai lên server tương lai

Cần thêm auth/user isolation, durable queue (Redis/Celery hoặc tương đương), worker FFmpeg chạy riêng, object storage, job cancellation, file cleanup, provider budget caps, vault key và audit log. Không đổi host thành 0.0.0.0 rồi xem đó là bản production.

## Phụ thuộc

`requirements.txt` có khoảng phiên bản để tránh khóa vào bản thư viện tương lai không có trên máy người dùng. Môi trường kiểm thử: Python 3.12, fastapi 0.141.1, uvicorn 0.52.1, Pillow 13.0.0, httpx 0.28.1, python-multipart 0.0.32. Cần khóa dependency và chạy CI Windows trước khi phát hành installer đại trà.

## Provider và extension v0.2

`integrations.py`: HTTPS endpoint cố định, không logging secrets; OpenAI JSON Schema, Muse useapi opt-in, Facebook Graph Page Reels. `automation.py`: SQLite job state và worker local, lưu provider_job_id/video_id trước các bước tiếp theo. Submit mơ hồ không tự replay. Pairing token ở storage, không đóng gói; extension upload bytes thay vì server fetch URL. Mã import dùng mutex async, kiểm tra Host/Origin, token, tổng body45MB, PNG/JPG/WebP.

`pipeline.py`: 7 stage từ input, render events và trạng thái Facebook. Job snapshot giữ nguyên; edit bản nháp không đổi output đã duyệt. Mỗi cảnh lưu image_id riêng.

Routes bổ sung: GET /api/integrations; POST /api/extension/pairing, /revoke, /import; POST/DELETE /api/muse/accounts; POST /api/muse/accounts/check; POST /api/muse/jobs và /{id}/recover; POST /api/facebook/drafts, /{id}/approve, /cancel, /check; GET /api/projects/{id}/pipeline. Swagger local hiển thị schema đầy đủ.

Worker provider xử lý từng bước tuần tự, poll theo round-robin thông qua updated/next_at. Không có cam kết đúng giờ nếu máy ngủ hoặc provider chậm. Muse scheduler tự tiếp tục job có ID sau khởi động, local FFmpeg job vẫn đánh dấu interrupted và cần dựng lại.
