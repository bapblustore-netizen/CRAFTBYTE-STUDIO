# Bảng phạm vi từng studio

Cập nhật **08/12/2026** theo danh mục 22 module trong `catalog_builder.py` / `dist/catalog.json` và backend Python. “Đã có” dưới đây nghĩa là có đường xử lý trong mã nguồn; không chứng minh provider đã chạy với tài khoản thật hoặc bản sửa đã triển khai. Xem [VALIDATION](VALIDATION.md) để phân biệt kiểm thử offline và kết quả live.

## 22 module hiện tại

| Module | Đã có | Điều kiện / giới hạn |
|---|---|---|
| Video bán hàng (`product`) | Nhập metadata/ảnh Shopee công khai hoặc qua extension; chỉnh cảnh; MP4/SRT/caption bằng FFmpeg. | Video từ ảnh là slideshow; nguồn có thể chặn nhập. Không tự tạo link affiliate. |
| Video hàng loạt (`batch`) | Mỗi dòng tạo một bản nháp, dùng chung hàng đợi. | Cần duyệt và chạy từng dự án; chưa tự sản xuất/đăng cả danh sách. |
| Muse Studio (`muse`) | Adapter useapi/muse2api, gửi prompt/ảnh, polling, tải clip, snapshot nguồn. | Cần dịch vụ/tài khoản/quota; chưa xác minh tạo clip live trong đợt này. Không có longform hoặc bảo đảm giữ nhân vật. |
| Workflow (`workflow`) | Storyboard tuyến tính, đổi thứ tự, JSON, render slideshow. | Chưa có canvas node hoặc nhánh điều kiện. |
| Dựng game (`game`) | Brief, các bước lập kế hoạch, xuất tài liệu, handoff công cụ ngoài/gameplay sang hậu kỳ. | Không biên dịch hay phát hành game chơi được. |
| Ảnh AI (`images`) | Prompt/phong cách/ảnh tham chiếu, adapter Gemini. | Cần key/model hợp lệ; đầu ra là ảnh, không phải video. |
| Nhân vật (`characters`) | Lưu/mở hồ sơ và ảnh tham chiếu. | Chưa tự phân tích ngoại hình hoặc giữ nhân vật qua mọi engine. |
| Phật pháp & Đạo lý (`dharma`) | Văn bản, cảnh, ảnh và audio → slideshow MP4. | Chưa tự tạo soundscape/nhạc thiền hoặc chuyển động. |
| Podcast (`podcast`) | Audio → waveform video, các tỉ lệ hỗ trợ. | Cần audio có sẵn; tối đa 10 phút, chưa có timeline đa đoạn. |
| Audio Lab & Phụ đề (`audio-lab`) | Giảm nhiễu/chuẩn hóa âm lượng bằng FFmpeg, WAV, SRT nhập tay. | Không ASR/tách vocal trong module này; ASR thuộc Dịch video. |
| Dịch video (`translate`) | Phụ đề/Whisper/OCR; dịch Ollama/OpenAI/Gemini; MP4/SRT; TTS tùy chọn, cache để thử lại. | Cần model/dịch vụ và phụ thuộc tương ứng; cần đối chiếu nhận dạng, dịch và giọng. |
| Lồng tiếng video (`dubbing`) | Video + audio tải lên → MP4 thay track âm thanh. | Không tự dịch hoặc tạo chuyển động môi. |
| Phòng thu giọng đọc (`studio`) | Nghe thử trình duyệt; MP3 Edge TTS/ElevenLabs; danh sách giọng ElevenLabs. | Nghe thử khác file xuất; cần dịch vụ khả dụng. Lần thử Edge TTS trên VPS chưa thành công. |
| Xưởng tự động (`autopilot`) | Danh sách ý tưởng/chiến dịch → bản nháp. | Chưa khai thác trend hoặc tự vận hành toàn chuỗi. |
| Tin tức → Video (`ai`) | Nội dung người dùng cung cấp → cảnh → slideshow. | Không tự đọc mọi URL hoặc kiểm chứng tin. |
| Truyện → Video (`projects`) | Chia/chỉnh cảnh, thời lượng, ảnh/audio; tiến trình theo tác vụ. | Chưa nhập EPUB/PDF hoặc tạo nhân vật chuyển động nhất quán. |
| Cắt video (`clip`) | Trim theo giây bằng FFmpeg, giữ tỉ lệ nội dung. | Chưa tự tìm highlight/crop chủ thể. |
| Trình dựng video (`editor`) | Storyboard, thêm/xóa/đảo cảnh, MP4. | Chưa timeline nhiều track, keyframe hoặc transition nâng cao. |
| Google Flow · Clip chuyển động (`flow`) | Lưu ảnh/prompt/URL dự án, xuất brief, nhập MP4, chuyển sang cắt/lồng tiếng. | Tạo và tải clip trong Flow bằng thao tác người dùng; chưa gửi job/đọc credit tự động. |
| Lip Sync (`lipsync`) | Lưu dự án và lời thoại. | Chưa có engine tạo chuyển động môi. |
| Phong cách video (`video-style`) | Lưu màu và thông tin thương hiệu. | Không phải engine đổi phong cách video; chưa có bộ nhạc/subtitle/transition một lần bấm. |
| Kênh & Lịch đăng (`channels`) | Kế hoạch/ICS; màn hình riêng duyệt và hẹn giờ Facebook Page Reel. | Lịch kế hoạch không tự đăng mọi kênh; scheduler cần backend và quyền hợp lệ. |

## Liên kết dự án, chiến dịch và xuất bản

Thư viện, hàng đợi, cài đặt và **Một link · Đa nền tảng** là chức năng dùng chung, không cộng vào 22 module. Nhập Shopee giữ URL nguồn, metadata và nội dung đã sửa; đây không phải Shopee Affiliate/Open Platform. Chỉ trường affiliate được nhập rõ ràng mới thêm công bố **“Có liên kết tiếp thị.”** Link sản phẩm thông thường không bị coi là link hưởng hoa hồng.

Chiến dịch có chế độ **Kịch bản đã lưu**, giữ cảnh/lời/thời lượng/thứ tự/ảnh hợp lệ; thiếu nội dung sẽ báo lỗi thay vì thay mẫu. Phải lưu thay đổi cấu hình trước khi chạy. Thành phẩm dùng snapshot lúc xếp hàng, giữ nguồn/caption/link khi chuyển bước. Giới hạn caption giữ phần link/công bố; phần không thể giữ đầy đủ sẽ báo lỗi. Pipeline phân biệt ảnh/audio/video, track audio và kết quả từng kênh; tạo tệp không đồng nghĩa đã đăng.

| Đích | Adapter hiện có | Phần còn cần làm |
|---|---|---|
| Facebook Page | Reel: duyệt, hẹn giờ, upload/poll; video dài: upload/kiểm tra riêng. | Token/quyền Page/app và kiểm thử live; upload/processing chưa phải published. |
| YouTube | Upload, chọn private/unlisted/public, kiểm tra xử lý. | Token có scope phù hợp, còn hạn; không có OAuth GUI/refresh tự động. |
| TikTok | Gửi vào hộp thư, giữ publish ID/kiểm tra, sao chép caption. | Chủ kênh hoàn tất trong TikTok; không phải Direct Post tự đăng công khai. |
| Zalo OA | Bài sản phẩm trong chiến dịch; đường video/kiểm tra trạng thái riêng. | Token/quyền OA và đối chiếu xuất bản; Zalo Video Creator là bước thủ công. |
| Google Drive | Lưu MP4 vào thư mục cấu hình của chiến dịch. | Token/quyền thư mục; đây là lưu file, không đăng mạng xã hội. |
| Instagram | **Chưa có adapter xuất bản.** | Link kênh hoặc liên kết Facebook Page ↔ Instagram không cấp quyền đăng cho Studio. |

Nguồn thực thi: `campaigns.py`, `destinations.py`, `video_publication.py`, `automation.py`, `integrations.py`, `pipeline.py`. Cài đặt lưu cấu hình ở máy chủ; có key/token không chứng minh quyền, hạn dùng, quota hoặc kết nối còn hợp lệ. Backend Python chưa có OAuth GUI/refresh dùng chung hoặc hệ thống nhiều người dùng riêng.

## Google Flow: handoff có thao tác thủ công

Luồng hiện tại: **ảnh thật + prompt → tạo trong Google Flow → tải MP4 → nhập Studio → cắt/lồng tiếng → xem duyệt → xuất bản**. Studio không đọc cookie, tự tiêu credit hoặc tự thử lại job bị Google chặn. Kiểm tra model, tỉ lệ, audio và credit trong Flow; có track audio vẫn cần nghe nội dung. Hướng dẫn chính thức: [tạo video](https://support.google.com/flow/answer/16353334?hl=en), [credit Flow](https://support.google.com/flow/answer/16526234?hl=en).

Quan sát ngày 08/12/2026: tài khoản có 50 credit miễn phí; phiên Agent mới đã trả lời, nhưng tạo media bị **“unusual activity”**, credit được hoàn lại. Chưa có clip chuyển động thành công từ lần thử này. Thông báo có nhắc khả năng extension thay đổi trang, nhưng nguyên nhân chưa được xác định. Đã dừng thử tự động, còn bước xác minh/handoff thủ công trong Flow; slideshow FFmpeg không thay thế bằng chứng tạo chuyển động.

## MCP hiện có và hạn mức ChatGPT

MCP trong **`web/worker.mjs` chỉ phục vụ ChatGPT Site**, với kho dữ liệu theo người dùng tách khỏi SQLite/tài nguyên VPS:

| Tool | Phạm vi |
|---|---|
| `list_products` | Liệt kê sản phẩm trên Site, có phân trang. |
| `get_product` | Đọc sản phẩm và kịch bản đã lưu trên Site. |
| `save_video_script` | Lưu/thay kịch bản văn bản cho sản phẩm đã có trên Site. |

MCP này **chưa nối `studio.craftbyte.asia`**, không có tool tạo voice/audio/video, gọi Flow/Muse, theo dõi job VPS hoặc đăng bài. Slideshow bằng trình duyệt của Site cũng không phải tool video MCP. Danh tính ChatGPT của Site không tự xác thực VPS/provider.

ChatGPT và API có [billing riêng](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform). Một số thuê bao đủ điều kiện có [API credit riêng](https://help.openai.com/en/articles/20001626-api-credits-benefit-for-eligible-chatgpt-subscriptions), cần xác minh/kích hoạt, không phải số lượt chat còn lại. Các cơ chế [dùng gói trong ứng dụng tham gia](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) có phạm vi riêng; repo chưa triển khai chúng cho video/audio. Thêm MCP không tự cấp quota media.

Không đề xuất Sora làm provider mới: theo [thông báo chính thức](https://help.openai.com/en/articles/20001152-what-to-know-about-the-sora-discontinuation), web/app dừng ngày **26/04/2026**, API dừng ngày **24/09/2026**. Một MCP cho VPS/video/audio vẫn là phần phát triển tiếp: cần xác thực, ánh xạ project/tài nguyên/job và provider còn hoạt động với quyền sử dụng thực tế.
