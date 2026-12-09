# Muse audit

## Muse web — 09/12/2026

Luồng mặc định mới dùng tài khoản web tại `https://muse.ai/`. Studio giữ dự án, ảnh thật, prompt, bối cảnh, lời thoại và link affiliate; không đồng nhất phiên đăng nhập Muse web với useapi/muse2api. Thao tác tạo diễn ra trong Muse qua trình duyệt; sau đó MP4 được nhập lại vào Studio để kiểm tra và hậu kỳ. Không có công cụ MCP chính thức giữa ChatGPT và Muse được cấu hình trong bản này.

Đã quan sát trang Usage của tài khoản: Free plan, 0% đã dùng và Additional tokens còn 1B trước lần thử. Đã gửi ảnh tham chiếu thật cùng đúng một yêu cầu quảng cáo đời thường cho cặp hộp xanh lá. Muse trả một video; trình xem xác nhận 10 giây, 720×1280. Khung hình quan sát được có hai hộp và thao tác đặt bằng tay trong bếp. Nút Save báo **Media saved**.

Muse tự báo MP4 H.264 với track AAC, nhưng tại thời điểm ghi báo cáo chưa đối chiếu tệp này trên VPS, chưa nghe xác nhận câu thoại. Báo cáo mức dùng 2% sau lượt thử là thông tin Muse trả về, không được quy đổi thành giá cố định mỗi clip: tin nhắn kiểm tra/soạn prompt cũng đã diễn ra trong cùng phiên. Clip lệch thao tác đã yêu cầu: đặt hộp thay vì đẩy một chồng đã nằm sẵn. Đây là bản thử để duyệt, chưa đăng.

Luồng Studio mới có mẫu đồ gia dụng/chó mèo, preview prompt dùng câu thoại mới nhất, chọn ảnh, URL Muse, nhập MP4, đo âm thanh bằng FFmpeg và chuyển sang Cắt video/Lồng tiếng/soạn bài. Lưu hoặc sao chép prompt không tạo video. Tạo dự án Muse con không nhận nhầm video Flow nguồn làm kết quả Muse. Quyền video/audio cần được kiểm tra trong từng tài khoản; token không tự chứng minh một tính năng được miễn phí.

## Lịch sử adapter API — v0.2

| Luồng | Mã nguồn craftbyte Studio | Chạy với tài khoản thật |
|---|---|---|
| Nhiều tài khoản | Thêm/xóa email alias, nhãn; kiểm tra trạng thái/quota qua useapi; tài khoản phải đăng ký tại provider trước | Chưa kiểm thử |
| Đổi khi hết hạn mức | Theo lỗi quota 429+retryAt; cooldown, chọn account khác khi bật rotate; không reset quota | Đã mock-test; chưa live |
| Tự tải kết quả | Poll jobid, tải asset về .part, giới hạn bytes, ffprobe, atomic rename; retry download không regenerate | Đã mock-test trạng thái; chưa live |
| Khởi động lại | Tiếp tục job có ID; submit mơ hồ chuyển needs_review; nhập ID từ provider để đối chiếu | Đã kiểm thử local |

Adapter hiện là **useapi.net bên thứ ba**, opt-in bằng .env, không phải API chính thức Meta hay backend Muse của iCast. Studio không đăng nhập/cất cookie Muse. Không có tài khoản nào tự được thêm hoặc gọi tạo video trong quá trình xây dựng.

Báo cáo cũ v0.1 ghi “chưa triển khai” đã được thay bằng trạng thái trên. Phân tích frontend gốc và những điểm không xác minh được nằm tại [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md). Không thể khẳng định backend iCast tự tải video chỉ từ nút Download của frontend.
