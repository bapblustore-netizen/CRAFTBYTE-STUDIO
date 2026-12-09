# Kiểm thử và trạng thái xác minh

## Muse web, caption, audio và cầu nối MCP — 09/12/2026

**167 kiểm thử Python / 19 module và 9 bộ JavaScript đạt**, chạy Python từng module trong tiến trình riêng. Một fixture Muse được bổ sung `image_id` mặc định để so sánh đúng schema đã chuẩn hóa, rồi chạy lại đủ 5 kiểm thử của module đó và đạt. Cú pháp JS/Python, `git diff --check`, build và hai điểm patch Host/Origin của trình triển khai VPS đạt. Gói nguồn có 107 tệp, gồm module Muse, phép đo âm thanh, ZIP caption và tài liệu cầu nối; không có `.env` hoặc runtime storage.

Thay đổi đã kiểm chứng bằng fixture: Muse web không tự gọi provider; prompt/lời thoại đồng bộ; chuyển sản phẩm sang Muse giữ root/link/ảnh và không nhận nhầm MP4 Flow; import giữ revision và bản nháp mới; audio thật/no-track/im lặng/tone/stereo/partial/timeout; caption theo snapshot không lấy cảnh nội bộ; gói tải cũ được chiếu caption an toàn mà giữ video/archive gốc; MCP owner/URL/secret/fallback/idempotency/CAS. Tab cũ không thể ghi đè cảnh đã được MCP lưu. Các test provider không dùng khóa thật, không tiêu credit và không đăng bài.

Quan sát thật đã có: Flow trả clip 7,93 giây; MP4 đầu được người dùng nhập vào VPS và FFmpeg cắt thành công. Bản đầu nhân đôi thành bốn hộp, bản Flow sửa có hai hộp ở khung đầu/cuối và đã tải xuống; chưa thay vào dự án. Theo yêu cầu mới, đã thử Muse web bằng ảnh gốc và nhận clip thật 10 giây, 720×1280; UI Save báo đã lưu media. Chưa xác nhận lời thoại bằng nghe/ASR. Xem [MUSE_AUDIT](MUSE_AUDIT.md) để phân biệt tệp đã quan sát và báo cáo do Muse trả lời.

Cầu nối MCP mới có mã và tests, **chưa bật live** khi chưa có Site-scoped owner ID và credential Basic của VPS. Site Creator trước phát hành đang ở version 8, environment chưa có biến `STUDIO_*`. Không đổi Nginx, audience, credential hoặc quyền kênh trong các test. Xác minh triển khai/UI sau phát hành được báo riêng; pass fixture không thay cho kiểm chứng tài khoản thật.

## Rà soát 22 module — 08/12/2026

Đối chiếu mã VPS tại `ac7c12e` và các bản sửa chuẩn bị phát hành: 22 module, thư viện/cài đặt, nhập Shopee, chiến dịch, handoff và xuất bản. Khả năng từng module được ghi trong [FEATURE_MATRIX](FEATURE_MATRIX.md); có màn hình không đồng nghĩa có engine hoặc kết nối live.

### Gate mã nguồn

**PASS 108 kiểm thử Python / 13 module**, chạy từng module bằng `python -m unittest discover -s tests -p <tên_file.py>` trong tiến trình riêng với dữ liệu tạm. Không gộp các bộ sở hữu server/database tạm vào một discovery chung. **PASS 7 bộ JavaScript** (6 tệp `test_*.cjs` và `test_web.mjs`), gồm biên Unicode/emoji, phản hồi bất đồng bộ và chuyển bước. `npm run check`, cú pháp Python, `git diff --check`, hai điểm patch origin VPS và build đều đạt. Gói nguồn có 94 tệp, chứa trang Flow và regression; không chứa `.env` hoặc dữ liệu người dùng. Kiểm tra trình duyệt và xác minh bản sửa sau triển khai được báo riêng trong bàn giao.

| Phạm vi đã kiểm tra bằng mã/fixture | Giới hạn của bằng chứng |
|---|---|
| CRUD, snapshot, upload, FFmpeg tạo media thật, waveform/trim/dub, kích thước hợp lệ. | File thật không chứng minh AI tạo chuyển động hoặc TTS live. |
| Shopee metadata/giá/tiền tệ/URL/ảnh; giữ nội dung đã sửa; phân biệt link thường/affiliate; kịch bản đã lưu; cấu hình phải khớp khi chạy. | Không bảo đảm mọi URL Shopee đọc được hoặc link có hoa hồng. |
| Handoff project/root ID; caption từ snapshot; giữ link/công bố trong giới hạn; đổi nguồn không dùng caption cũ. | Không xác minh nội dung thương mại hay quyền affiliate của tài khoản. |
| Pipeline phân biệt ảnh/audio/video và track audio; trạng thái từng kênh, partial, retry, upload/processing/inbox. | Provider dùng mock; không có bài đăng thật hoặc quyền OAuth mới được cấp. |
| Flow brief/ảnh/URL; nhập MP4, chuyển sang cắt/lồng tiếng, xử lý đổi màn hình khi upload. | Không gọi Google tạo clip hoặc đọc credit. |
| Dịch/giọng/cài đặt; các hợp đồng frontend; Site/MCP theo danh tính người dùng. | Không xác nhận provider/quota live; MCP vẫn chỉ có ba tool sản phẩm/kịch bản trên Site. |

Các bộ Python: `test_studio`, `test_automation`, `test_ai_settings`, `test_campaigns`, `test_product_input`, `test_project_delivery`, `test_video_publication`, `test_pipeline`, `test_flow`, `test_handoff_integrity`, `test_media_dimensions`, `test_translation`, `test_voices`. Test provider không dùng token thật, không tiêu credit và không đăng bài ra ngoài.

### Quan sát thật, tách khỏi gate offline

| Thao tác | Kết quả và giới hạn |
|---|---|
| VPS dựng FFmpeg | Đã xuất bản nháp **26 giây, 720×1280, không giọng đọc**. Đây là slideshow từ ảnh, không phải video AI có chuyển động. |
| VPS Edge TTS | Tạo giọng thất bại; cài `edge-tts 7.4.2` trên Python 3.12. Thông báo tổng quát chưa xác định nguyên nhân; không tuyên bố đã sửa hoặc nâng cấp sẽ giải quyết được. |
| Google Flow | Có 50 credit miễn phí, phiên Agent mới trả lời; tạo media bị **“unusual activity”**, credit hoàn lại. Chưa có clip chuyển động thành công; gợi ý về extension không đủ xác định nguyên nhân. Đã dừng tự thử lại, còn handoff thủ công. |
| Kênh mạng xã hội | URL trên storefront và liên kết Facebook Page ↔ Instagram đã được kiểm tra trong công việc cấu hình kênh. Điều đó không chứng minh quyền API của Studio. Không có bài đăng live trong audit; chưa OAuth GUI/refresh hoặc adapter Instagram. |

Có giá trị key/token chỉ xác nhận đã cấu hình. Track audio có trong file vẫn cần nghe đối chiếu, không tự chứng minh đã có đúng giọng/lời thoại. Gate mã nguồn và đóng gói đã đạt. Các phép thử live còn cần quyền/kết nối của provider; không thay chúng bằng test mock hoặc nhãn “đã cấu hình”. Trạng thái triển khai được đối chiếu riêng trên giao diện VPS sau khi phát hành.

### Kiểm tra giao diện trên VPS sau bản sửa

Bản sửa được merge qua PR #5 (commit triển khai `65e51ad6c9947bc5a18746d12346adadb0ecf99b`). Đã đối chiếu đủ 12 token JS/CSS với mã đã kiểm thử, thấy trạng thái backend kết nối và mở cả 22 module với tiêu đề/nội dung hợp lệ. Không ghi nhận lỗi JavaScript trong lượt kiểm tra. Bản nháp Flow giữ 3 cảnh và link affiliate; URL dự án, prompt có mục AUDIO và ghi chú lần thử vẫn còn sau khi lưu/tải lại.

Trang xuất bản hiển thị Facebook, YouTube, TikTok và Zalo OA cần kết nối; không gửi bài thử. Lượt xem thực tế ở chiều rộng 1440 và 1038 px không thay thế kiểm thử thiết bị di động ở breakpoint 640 px. Lượt rà soát phát hiện CSS ghi đè thuộc tính `hidden` ở trường YouTube; bản sửa bổ sung giữ đúng trạng thái ẩn và bỏ viền ô thông báo rỗng.

## Lịch sử: kiểm thử v0.2 — 01/12/2026

Phần dưới giữ kết quả của v0.2 tại ngày 01/12/2026. Số 20 studio, 29 kiểm thử Python và các giới hạn preview lúc đó không đại diện cho bản rà soát 08/12/2026 ở trên.

### Kết quả thực hiện

| Bộ kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| `python tests/test_studio.py` | 16/16 PASS | CRUD 20 studio, validation, origin/host, media upload, MP4 thật, audio, waveform, trim/dub, ZIP, snapshot, restart và tiến trình |
| `python tests/test_automation.py` | 13/13 PASS | Pairing/CORS, import idempotency, OpenAI schema/refusal, quota rotation, submit mơ hồ, download retry, restart, Page approval và trạng thái publish |
| `node tests/test_extension.cjs` | PASS | JSON-LD Product, lọc ảnh fallback, loại URL ngoài CDN, bỏ trùng URL, chặn trang khác và manifest tối thiểu |
| `npm run check` | PASS | Cú pháp app/connections/service worker/popup JavaScript |
| `python -m py_compile …` và `git diff --check` | PASS | Cú pháp Python và whitespace |

Các bộ Python chạy riêng tiến trình vì mỗi bộ sở hữu database/server tạm. Không dùng unittest discover gộp hai bộ trong cùng tiến trình.

Test MP4 nhiều cảnh dựng video 4 giây với ảnh đỏ và xanh riêng; trích frame ở 0.5s và 2.5s để xác minh ảnh thay đổi đúng cảnh. Đồng thời kiểm tra voice=skipped, visuals=done, compose=done và xuất bản chỉ ở ready khi chưa đăng Page. Một test restart cũ có job thiếu project_id làm lộ lỗi tổng hợp pipeline; đã sửa để bỏ qua record không thuộc dự án và chạy lại 16/16 thành công.

Test provider dùng mock, KHÔNG phải lời gọi tài khoản thật. Không dùng key hoặc token thật, không tạo video có phí và không đăng bài Facebook trong quá trình kiểm thử.

### Giao diện

Đã dùng trình duyệt với bản static preview:

- Tổng quan, Muse Studio, Tài khoản & Kết nối và Đăng Facebook Page hiển thị đúng.
- Truyện → Video có đủ 7 bước theo ảnh tham khảo, style đen–vàng Craftbyte.
- Điền truyện, mở brief ChatGPT, nhập JSON 2 cảnh, lưu bản nháp và xem trạng thái sẵn sàng/chưa chạy.
- Xác minh thay ảnh riêng từng cảnh có control; nút Gemini viết nội dung chỉ xuất hiện khi được cấu hình.
- Bản hosted ghi rõ xem thử; render và kết nối provider cần backend local.

Backend được kiểm thử bằng FastAPI TestClient và FFmpeg. Cloud browser không mở được cổng backend 8080; không coi kiểm tra static preview là kiểm thử giao diện end-to-end với backend. Console có lỗi metadata từ extension điều khiển trình duyệt, không phải JavaScript của ứng dụng.

### Chưa xác minh trên môi trường thật

- Cài đặt và chạy start.bat trên Windows thực tế.
- Cài extension unpacked, quyền Chrome và trích gallery trên phiên Shopee thật. DOM Shopee có thể đổi; chưa bảo đảm bắt toàn bộ gallery hoặc loại mọi ảnh đề xuất.
- OpenAI model/key thực, Muse/useapi account/quota thực, tài nguyên trả về và chất lượng video AI.
- Facebook Page token, quyền Meta app/App Review, upload thật, lịch đăng thật; chưa có OAuth UI.
- Edge TTS trực tiếp, ngôn ngữ/giọng đọc; phụ thuộc dịch vụ.
- Video nhân vật nhất quán, lip sync, longform Muse, stitch nhiều clip và timeline nhiều track chưa triển khai.

Các thử nghiệm trên không đủ để tuyên bố clone hoàn chỉnh iCast hoặc vận hành kênh tự động không giám sát.
