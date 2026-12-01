# Muse audit — cập nhật v0.2

| Luồng | Mã nguồn craftbyte Studio | Chạy với tài khoản thật |
|---|---|---|
| Nhiều tài khoản | Thêm/xóa email alias, nhãn; kiểm tra trạng thái/quota qua useapi; tài khoản phải đăng ký tại provider trước | Chưa kiểm thử |
| Đổi khi hết hạn mức | Theo lỗi quota 429+retryAt; cooldown, chọn account khác khi bật rotate; không reset quota | Đã mock-test; chưa live |
| Tự tải kết quả | Poll jobid, tải asset về .part, giới hạn bytes, ffprobe, atomic rename; retry download không regenerate | Đã mock-test trạng thái; chưa live |
| Khởi động lại | Tiếp tục job có ID; submit mơ hồ chuyển needs_review; nhập ID từ provider để đối chiếu | Đã kiểm thử local |

Adapter hiện là **useapi.net bên thứ ba**, opt-in bằng .env, không phải API chính thức Meta hay backend Muse của iCast. Studio không đăng nhập/cất cookie Muse. Không có tài khoản nào tự được thêm hoặc gọi tạo video trong quá trình xây dựng.

Báo cáo cũ v0.1 ghi “chưa triển khai” đã được thay bằng trạng thái trên. Phân tích frontend gốc và những điểm không xác minh được nằm tại [REVERSE_ENGINEERING.md](REVERSE_ENGINEERING.md). Không thể khẳng định backend iCast tự tải video chỉ từ nút Download của frontend.
