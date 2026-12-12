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

## Ca khúc và video lời bài hát

Trong Muse hoặc ChatGPT đã gắn máy chủ, thử “Gọi prepare_music với sample=true, ratio 16:9”. Hoặc viết lời tiếng Việt mỗi câu một dòng rồi truyền lyrics, style (pop, acoustic, calm, modern, playful), bpm (65–150), seconds (30–180) và ratio. Kết quả có thông số và gợi ý ảnh cho từng đoạn. Nếu ứng dụng đã lưu lược đồ trước đó, tải lại danh sách công cụ.

- Không cần khóa để nhận mẫu. Với quyền chỉ đọc, dán lời vào Nhạc AI. Với quyền sửa, có thể gọi create_music_draft kèm title và request_id UUID mới, sau đó mở dự án để duyệt.
- Chọn Dựng MV + MP3 ở Studio. Máy chạy Python dùng CPU để tổng hợp giọng tiếng Việt theo âm tiết và phối nhạc. Giọng điện tử có thể phát âm chưa rõ. Giữ 5–7 âm tiết mỗi câu và khoảng 5 giây mỗi dòng. BPM được căn theo số ô nhịp tròn. Có thể chọn Không lời.
- Ollama là tùy chọn viết lời trên máy chạy Studio, dùng OLLAMA_MODEL và cổng loopback 11434. Khi chưa cài, dùng bài mẫu hoặc chép prompt sang Muse / ChatGPT. Không tự chuyển sang dịch vụ trả phí.
- Có thể dùng MP3/WAV có giọng hát thay cho bản tổng hợp, và một ảnh bìa thay cho hoạt cảnh mặc định. Mốc lời bản thu được chia đều theo dòng. Studio chưa tự nhận diện giọng hát hoặc tự tạo ảnh từ gợi ý.
- Hàng đợi chạy từng tác vụ. Gói tải về có video H.264/AAC, MP3 và SRT nếu có lời. Chế độ fal.ai riêng chỉ trả WAV và dùng hạn mức của nhà cung cấp.
