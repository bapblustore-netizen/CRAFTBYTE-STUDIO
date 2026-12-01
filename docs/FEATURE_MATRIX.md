# Bảng phạm vi từng studio

Đọc bảng này trước khi đánh giá tương đương iCast. “Có” là khả năng đã triển khai; những API bên ngoài vẫn cần key, mạng và kiểm thử trực tiếp.

| Studio | Đã triển khai | Chưa triển khai so với sản phẩm gốc |
|---|---|---|
| Video bán hàng | Tên/giá/link, extension Shopee chọn ảnh, ảnh riêng từng cảnh, MP4/SRT/caption | Fetch server tùy ý từ URL, AI nhìn ảnh viết review, A/B tự động |
| Video hàng loạt | Một dòng → một bản nháp, hàng đợi chung | Tự tạo toàn chuỗi nhiều video, ZIP nhiều tác vụ, chọn/dừng hàng loạt |
| Muse Studio | useapi adapter tùy chọn, nhiều email alias, quota rotation, polling, tải clip tự động | Tài khoản live chưa thử; longform/story/skills/stitch, giữ nhân vật, đăng nhập Muse trực tiếp |
| Workflow | Các cảnh tuyến tính, đổi thứ tự, JSON, render | Canvas node kéo-thả, edge, nhánh điều kiện |
| Ảnh AI | Prompt/phong cách/ảnh tham chiếu, adapter Gemini | fal.ai, nhiều ảnh mỗi lệnh, cơ chế giữ mặt bảo đảm |
| Nhân vật | Hồ sơ và ảnh tham chiếu có thể lưu/mở | Tự phân tích ngoại hình, vẽ chân dung, tái sử dụng qua mọi engine |
| Phật pháp & Đạo lý | Nội dung, kịch bản, ảnh và audio → MP4 | Soundscape, nhạc thiền tự tạo, 4K |
| Podcast | Audio → waveform video, 3 tỉ lệ | Nhiều preset sóng, cắt/ghép đa đoạn trên timeline |
| Audio Lab & Phụ đề | Giảm nhiễu cơ bản, loudness, WAV, SRT nhập tay | ASR, tách vocal, karaoke highlight |
| Lồng tiếng video | Thay audio video bằng bản lồng tiếng tải lên | Dịch/tạo TTS theo timestamp, lip sync |
| Phòng thu giọng đọc | Nghe thử browser; adapter Edge TTS → MP3 | Clone giọng, Piper/VieNeu/ElevenLabs |
| Xưởng tự động | Chiến dịch nhiều ý tưởng → bản nháp | Khai thác trend/news, pipeline tự chạy |
| Tin tức → Video | Nội dung nguồn do người dùng nhập → cảnh → MP4 | Fetch URL, fact checking hoặc chứng thực nguồn tự động |
| Truyện → Video | Chia văn bản thành cảnh, tiến trình 7 bước theo sự kiện render | Nhập EPUB/PDF, chương, trích nhân vật và consistency |
| Cắt video | Trim theo giây bằng FFmpeg | Tự phát hiện highlight, auto crop |
| Trình dựng video | Storyboard, thêm/xóa/đảo cảnh, MP4 | FreeCut, nhiều track, transition/keyframe |
| Flow · Kịch bản | Soạn mẫu, OpenAI mặc định, ChatGPT JSON thủ công, Gemini tùy chọn | Điều phối đa provider nâng cao |
| Lip Sync | Lưu dự án/thoại | Engine tạo chuyển động môi; UI ghi rõ chưa hỗ trợ |
| Phong cách video | Lưu màu/tên thương hiệu mặc định | Subtitle presets, nhạc, transitions, rebuild một lần bấm |
| Kênh & Lịch đăng | Kế hoạch/ICS; màn hình riêng Facebook Page: duyệt Reel, hẹn giờ, upload/poll | Chưa live; OAuth GUI, mạng xã hội khác, status text/album |
| Thư viện / hàng đợi | Lưu dự án, nhập/xuất JSON, upload media, trạng thái, ZIP | Backup/restore, bulk delete, cancel/resume theo bước |
| Tài khoản / cài đặt | OpenAI/Muse/Facebook config, danh sách Muse, pairing extension, theme | Quản lý nhiều key, mã hóa vault, quota, multi-user |

## Thứ tự phát triển tiếp để tiến gần bản gốc

1. Chọn và kiểm thử provider AI bằng tài khoản thật: text, image, video, voice. Chuẩn hóa adapter và job polling.
2. Tích hợp FreeCut hoặc editor tương đương; media library, đa track, subtitle và xuất nâng cao.
3. Thêm ASR, tách vocal, dịch/lồng tiếng timestamp, lip sync theo provider được chọn.
4. Hoàn thiện OAuth, xác minh live Page Reels và mở rộng publish mạng xã hội khác.
5. Giới hạn chi phí, vault khóa, lưu trữ đối tượng, queue worker riêng, log và backup.

Đây là công việc phát triển còn lại, không phải các tính năng đã chạy ngầm trong bản bàn giao.
