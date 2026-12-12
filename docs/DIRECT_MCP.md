# MCP trực tiếp trên VPS

Địa chỉ cho Muse và ChatGPT là [https://studio.craftbyte.asia/mcp](https://studio.craftbyte.asia/mcp). Dùng Streamable HTTP. Mở bằng trình duyệt để thử kết nối ẩn danh. Trên ứng dụng, chọn không xác thực nếu chỉ cần các mẫu. Không cần OAuth hoặc ChatGPT Sites.

| Quyền | Công cụ bổ sung |
| --- | --- |
| Công khai | `list_sales_templates`, `prepare_sales_video`, `prepare_music` |
| Chỉ đọc | `list_projects`, `get_project`, `list_jobs`, `get_job` |
| Chỉnh sửa | `save_project_script`, `create_music_draft` |

Ba công cụ công khai chỉ sử dụng dữ liệu gửi vào và mẫu tĩnh. Chúng không gọi nhà cung cấp, lưu dự án hay truy cập cơ sở dữ liệu riêng. Thử yêu cầu “Dùng prepare_music soạn nhạc nền acoustic 30 giây” hoặc “Dùng prepare_sales_video với angle open, name Bình nước và seconds 15”.

## Truy cập dữ liệu riêng

Studio trên VPS hiện dùng chung một kho dữ liệu. Mỗi mã có quyền trên toàn bộ kho theo mức đã chọn. Trong Cài đặt, mở Quyền truy cập dự án riêng, tạo mã chỉ đọc hoặc chỉnh sửa và nhập vào trường Bearer ở ứng dụng hỗ trợ. Mã hiện một lần, lưu dạng băm SHA-256 và hết hạn sau 30 ngày. Có thể thu hồi toàn bộ trong Cài đặt. Không đưa mã vào URL, tin nhắn, log hoặc Git. Client không hỗ trợ Bearer vẫn dùng được ba công cụ công khai.

Dùng `get_project` lấy revision trước khi gọi `save_project_script`, giữ đúng image_id. Nếu dự án đổi, đọc lại và đối chiếu. Để tạo bản nháp nhạc không lời, dùng `create_music_draft` với title, style, seconds và request_id UUID. Dùng lại mã yêu cầu khi thử lại cùng nội dung. Tạo tệp nhạc là thao tác riêng trong giao diện, có thể phát sinh chi phí. Không có công cụ gọi fal.ai, thay khóa hoặc đăng bài.

## Vận hành

Sau khi nhánh game-workflow được triển khai và backend trả đúng ba công cụ công khai, quản trị viên chạy `python3 -I /opt/craftbyte-releases/current/tools/mcp.py` trên máy chủ. Kiểm tra đúng bản phát hành trước khi chạy. Tệp cài đặt chỉ thay đổi virtual host Studio, tạo bản sao trong /root, kiểm tra cấu hình, reload Nginx rồi thử TLS trên máy chủ. Nếu kiểm tra thất bại, tự khôi phục bản sao. Khi cấu hình đã tồn tại, chạy lại chỉ kiểm tra. Cấu hình giữ Basic Auth cho các đường dẫn riêng, mở chính xác /mcp, giới hạn 64 KiB và 8 yêu cầu/giây mỗi IP với burst 30. Khi cần gỡ thủ công, khôi phục đúng bản sao của virtual host sau khi đối chiếu các thay đổi khác, kiểm tra nginx -t rồi reload.

Chạy `python -m unittest discover -s tests -p test_direct_mcp.py` để thử trên kho tạm.
