# craftbyte Studio

## Kết nối Muse và ChatGPT qua MCP

Dùng [MCP trực tiếp trên VPS](https://studio.craftbyte.asia/mcp) để soạn mẫu hoặc kết nối với dự án của Studio. Xem [phân quyền, kiểm tra và triển khai](docs/DIRECT_MCP.md).

## Muse web và luồng video có tiếng

Mở **Muse · Quảng cáo đời thường** để lưu ảnh sản phẩm thật, bối cảnh, prompt và lời thoại; sao chép sang tài khoản tại `https://muse.ai/`, rồi nhập MP4 trả về. Mẫu đồ gia dụng/chó mèo giữ thông tin sản phẩm và không tự gọi nhà cung cấp. Mục API Muse cũ vẫn là lựa chọn riêng, có cấu hình và hạn mức riêng. Xem [brief bapblustore](examples/bapblustore-muse-lifestyle.md) và [trạng thái Muse](docs/MUSE_AUDIT.md).

MP4 Flow/Muse có thể đo tín hiệu âm thanh bằng FFmpeg tại VPS (tối đa 60 giây đầu, không gọi AI). Có track hoặc tín hiệu không chứng minh lời nói đúng. Caption mặc định của Flow/Muse/Cắt video không lấy ghi chú cảnh cũ; caption do người dùng biên tập vẫn được giữ. Cầu nối MCP dùng chung dữ liệu VPS được mô tả trong [MCP_BRIDGE](docs/MCP_BRIDGE.md); cần cấu hình owner và secret thực tế mới hoạt động live.

Trên bản web có backend, mở **Cài đặt → Kết nối AI dùng chung** để lưu khóa và model OpenAI, Gemini, Muse, ElevenLabs hoặc chọn model Ollama/Whisper. Studio lưu các thay đổi trong thư mục dữ liệu riêng của máy chủ. Giá trị đã lưu ở đây được ưu tiên hơn biến môi trường tương ứng và áp dụng cho các tác vụ mới. Sau khi lưu khóa ElevenLabs, Studio nạp danh sách giọng dùng chung. Các dịch vụ tự lưu trữ như muse2api và Ollama cần chạy trên máy chủ.


Ứng dụng đa studio tiếng Việt, được viết mới sau khi phân tích gói `iCast.rar`. Phong cách giao diện tham khảo Craftbyte: đen ấm, vàng, chữ đậm, viền mảnh và khoảng thở rộng.

**Đây là bản phát triển có 22 module studio trong danh mục và các engine xử lý media, không phải bản sao đầy đủ tính năng hoặc mã nguồn khôi phục của iCast.** Một số module là hồ sơ/lập kế hoạch hoặc handoff sang dịch vụ ngoài. Xem [bảng tính năng](docs/FEATURE_MATRIX.md) và [kết quả kiểm thử có ngày](docs/VALIDATION.md).

## Bắt đầu trên Windows

1. Cài **Python 3.11 trở lên** từ https://www.python.org/downloads/windows/ (bao gồm Python Launcher `py`).
2. Cài **FFmpeg + FFprobe**, thêm thư mục chứa hai file `.exe` vào PATH. Nguồn phát hành: https://ffmpeg.org/download.html. Nếu đã cài ở đường dẫn riêng, đặt `FFMPEG_PATH` trong `.env`.
3. Giải nén dự án; bấm đúp **start.bat**. Lần đầu script tạo môi trường Python riêng và cài `requirements.txt`, cần internet. Không cần Node.js.
4. Khi cửa sổ hiện server đã chạy, mở **http://127.0.0.1:8080**.
5. Giữ cửa sổ chạy trong khi dựng video. Nhấn Ctrl+C để tắt sau khi tác vụ hoàn tất.

Nếu muốn cài thủ công:

```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe server.py
```

Linux/macOS: cài Python và FFmpeg rồi chạy `bash start.sh`.

## Video đầu tiên không cần API key

1. Mở **Video bán hàng** hoặc **Trình dựng video**.
2. Nhập tiêu đề và nội dung. Có thể bấm mẫu ở trang Tổng quan.
3. Bấm **Tải tài nguyên**, tải PNG/JPG/WebP hoặc bản thu MP3/WAV/M4A; chọn file trong biểu mẫu.
4. Bấm **Soạn theo mẫu** (tách nội dung thành cảnh bằng quy tắc, KHÔNG phải AI), chỉnh chữ và thời lượng. Có thể thêm, xóa hoặc đổi thứ tự cảnh.
5. Chọn giọng “Không dùng giọng AI” nếu chưa cài TTS. Có thể dùng audio thu sẵn hoặc xuất video im lặng.
6. Bấm **Dựng video MP4** → **Hàng đợi** → **Xem** hoặc **Gói đăng bài**.

Video hỗ trợ 9:16 (720×1280), 16:9 (1280×720) và 1:1 (900×900), H.264 24fps. Cảnh dùng ảnh riêng (hoặc ảnh chính) có lớp tối và chữ, hoặc thẻ chữ nếu không có ảnh. Đây là slideshow đơn giản, chưa có chuyển cảnh, karaoke, timeline đa track hay 4K.

Có sẵn `examples/affiliate-demo.json`: vào Thư viện → Nhập JSON. Video kiểm thử đi kèm: `examples/affiliate-demo.mp4`.

## Luồng affiliate mới (v0.2)

1. **Kết nối → Extension Shopee**: tải extension ZIP, cài dạng unpacked, lấy mã ghép nối từ localhost. Chọn ảnh của sản phẩm đang mở → Gửi vào studio → Thư viện → Cập nhật.
2. **Video bán hàng**: mỗi cảnh có ảnh riêng. Dùng OpenAI viết kịch bản hoặc Brief cho ChatGPT rồi nhập JSON. Gemini chỉ gọi khi chọn rõ nút tùy chọn.
3. **Tiến trình 7 bước**: Trích xuất → Ảnh nhân vật/sản phẩm → Phân cảnh → Lồng tiếng → Dựng hình → Ghép video → Xuất bản. Trạng thái lấy từ backend; bỏ qua giọng đọc/ảnh AI được ghi rõ.
4. **Muse Studio**: chọn dự án, prompt và tài khoản; tùy chọn đổi tài khoản khi hết quota; theo dõi tạo/tải video. Đây là đường tạo clip AI riêng, chưa tự ghép các clip Muse thành video dài.
5. **Đăng Facebook Page**: chọn video hoàn tất, xem video/caption và lưu nháp; duyệt Page và giờ đăng. Giữ máy bật, studio đang chạy. MP4 đã xuất không đồng nghĩa đã đăng Facebook.

## OpenAI / ChatGPT / Muse / Facebook

Sao chép `.env.example` thành `.env`, điền các kết nối cần dùng và khởi động lại. Không gửi khóa trong chat hoặc lưu vào trình duyệt.

- OpenAI: `OPENAI_API_KEY`, `OPENAI_TEXT_MODEL` (model hỗ trợ Structured Outputs, được cấp cho API organization của bạn). Billing API khác ChatGPT; có thể có ưu đãi theo gói. Không có model/key được tự đặt.
- Không dùng API: nút **Brief cho ChatGPT** tạo nội dung để bạn sao chép; nút **Nhập kịch bản** nhận JSON scenes đã duyệt.
- Muse: tùy chọn `MUSE_PROVIDER=useapi`, `USEAPI_TOKEN`. **useapi.net là dịch vụ bên thứ ba**. Tự đăng ký tài khoản Muse tại provider trước, sau đó thêm email alias trong studio. Prompt và ảnh chỉ gửi khi bạn bấm tạo video. Không nhập mật khẩu/cookie Muse vào app. Chi tiết [MUSE_AUDIT](docs/MUSE_AUDIT.md).
- Muse tự host: chạy [muse2api](https://github.com/czg86389-hub/muse2api) trên cùng máy. Với Docker Compose, đổi cổng công bố thành `127.0.0.1:18610:18610`. Thêm tài khoản trong trang quản trị `http://127.0.0.1:18610/admin`. Trong `.env` của Studio, đặt `MUSE_PROVIDER=muse2api` và `MUSE2API_KEY` bằng API key của dịch vụ tự host, rồi chạy lại `start.bat`. Dùng **Muse Studio** hoặc **Một link · Đa nền tảng**. muse2api chọn tài khoản trong danh sách riêng của nó.
- Facebook: `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_GRAPH_VERSION=v27.0`. Cần Meta app, quyền Page phù hợp (pages_manage_posts, pages_read_engagement; pages_show_list để lấy danh sách Page) và quyền tạo nội dung. App review/quyền truy cập tùy trường hợp. Chưa có OAuth UI/refresh tự động; token hết hạn phải cập nhật trong cài đặt máy chủ hoặc `.env` theo nguồn cấu hình đang dùng.
- Gemini: `GEMINI_API_KEY` và model vẫn là lựa chọn tạo ảnh/viết nội dung riêng; OpenAI lỗi không tự chuyển sang Gemini.

**Test adapter dùng mock không chứng minh đã kết nối tài khoản thật.** Đã kiểm thử offline trạng thái, lỗi mạng/quota, approval, tải lại không tạo video mới. Kết quả VPS/Google Flow và phần còn bị chặn được ghi có ngày trong tài liệu kiểm thử. Xem [VALIDATION](docs/VALIDATION.md) và [phân tích kỹ thuật](docs/REVERSE_ENGINEERING.md).

Để xuất giọng Edge TTS:

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
```

Cần mạng và dịch vụ Edge khả dụng. Có giọng Hoài My/Nam Minh. “Nghe thử lời thoại” sử dụng SpeechSynthesis của trình duyệt; giọng này khác file Edge TTS xuất ra. Lần tạo giọng trên VPS ngày 08/12/2026 chưa thành công; xem [VALIDATION](docs/VALIDATION.md), không coi nghe thử trong trình duyệt là đã sửa TTS. Khi dựng video bằng TTS, cảnh tự kéo dài để không cắt mất lời đọc; SRT dùng thời gian thực đó.

## Studio xử lý media thực tế

- **Podcast:** chọn audio → video sóng âm. **Muse Studio** dùng adapter tạo clip từ prompt/ảnh; chưa dựng MV dài hoặc bảo đảm nhân vật nhất quán.
- **Audio Lab:** high-pass, giảm nhiễu FFmpeg cơ bản và chuẩn hóa âm lượng → WAV; có thể lưu SRT do người dùng nhập. Chưa tự chép lời/tách vocal.
- **Lồng tiếng:** tải video + audio mới → MP4 thay track âm thanh. Chưa dịch lời hay khớp môi.
- **Cắt video:** nhập mốc bắt đầu/kết thúc (giây) → clip MP4.
- **Video hàng loạt / Xưởng tự động:** mỗi dòng tạo một bản nháp. Duyệt và dựng từng dự án; một worker xử lý tuần tự. Chưa tự thu thập nội dung đang hot hoặc chạy theo lịch.
- **Workflow:** storyboard tuyến tính có nút lên/xuống, xuất JSON; chưa có canvas node kéo-thả hoặc nhánh điều kiện.

## Backend Python, preview và ChatGPT Site

Bản **preview tĩnh** lưu bản nháp trong localStorage để xem/chỉnh giao diện; không có upload, provider hoặc FFmpeg. Backend **Python trên máy/VPS** dùng SQLite và `storage/`, xử lý media và adapter đã cấu hình. `https://studio.craftbyte.asia` là bản VPS, không phải preview tĩnh. Khóa thuộc cấu hình máy chủ, không lưu trong localStorage/gói xuất.

Bản **ChatGPT Site** trong `web/` có kho sản phẩm/kịch bản và MCP theo người dùng riêng; chưa đồng bộ dữ liệu hoặc tác vụ với Python/VPS. Xem phần Studio web bên dưới.

## Cấu trúc

```text
dist/                 Giao diện HTML/CSS/JS và danh mục studio
server.py             FastAPI, SQLite, hàng đợi, upload và export
integrations.py       OpenAI, useapi Muse, Facebook Page adapters
automation.py         Durable queues, approval, pairing và Shopee import
pipeline.py           Trạng thái thật của tiến trình 7 bước
extension/            Chrome MV3 Shopee Capture
media.py              FFmpeg/Pillow, slideshow, audio, waveform, dubbing, trim
catalog_builder.py    Nguồn định nghĩa các studio; tạo dist/catalog.json
start.bat / start.sh   Khởi chạy trên Windows/Linux/macOS
requirements*.txt     Thư viện Python; TTS là gói tùy chọn
tests/                Kiểm thử render, tích hợp provider và extension
docs/                 Phân tích iCast, bảng tính năng, kiến trúc, kiểm thử
examples/             Dự án JSON và video mẫu
storage/              Dữ liệu trên máy (tạo khi chạy, không đóng gói)
```

REST API: http://127.0.0.1:8080/docs khi chạy máy chủ.

## Kiểm thử

```bash
python tests/test_studio.py
python tests/test_automation.py
node tests/test_extension.cjs
npm run check
```

Test sử dụng `httpx` trong requirements và FFmpeg/FFprobe trên PATH. Node chỉ cần cho kiểm tra cú pháp frontend, không cần để chạy ứng dụng. Các bộ test chạy riêng tiến trình để mỗi bộ có server/database tạm độc lập. Gate đầy đủ dùng `python -m unittest discover -s tests -p <tên_file.py>` cho từng module. Kết quả hiện tại và lịch sử v0.2 được tách riêng trong [VALIDATION](docs/VALIDATION.md). Windows launcher chưa được chạy trên máy Windows; cần kiểm tra cài đặt trên máy đích.

## Giới hạn và dữ liệu

- Backend Python mặc định phục vụ một người dùng tại `127.0.0.1`, có kiểm tra Host/Origin. VPS dùng cấu hình triển khai cho đúng tên miền; không tắt rộng kiểm tra này. Backend chưa có đăng nhập/phân quyền/nhiều người dùng riêng; danh tính ChatGPT Site không tự xác thực VPS.
- 100 MB mỗi upload; media tối đa 60 phút, podcast tối đa 10 phút, tối đa 20 cảnh/dự án và 30 tác vụ trong hàng đợi.
- File video/audio cần codec FFmpeg đọc được. PNG/JPG/WebP được kiểm tra và chuyển lại sang JPEG.
- Tác vụ giữ snapshot của dự án tại lúc xếp hàng. Sửa bản nháp không thay đổi tác vụ đang chạy.
- Tắt ứng dụng khi đang dựng: lần mở sau đánh dấu “Bị gián đoạn”; bấm thử lại để dựng từ đầu, không resume từng bước.
- Chưa có hủy tác vụ render đang chạy, xóa dự án, backup GUI hay dự toán phí. Muse hiển thị quota snapshot của provider, không theo dõi realtime mọi phiên khác.
- Lịch kế hoạch vẫn thủ công/ICS. Facebook Page có scheduler cho Reel đã duyệt; nếu tắt máy, Reel chờ đến khi mở lại. Có adapter YouTube và gửi vào hộp thư TikTok, cần token/quyền; TikTok phải hoàn tất đăng trong ứng dụng. Chưa có OAuth GUI/refresh, adapter Instagram hoặc status text/album Facebook. Upload thành công không tự có nghĩa đã đăng.
- Sao lưu `storage/` khi ứng dụng đã tắt. `.env` chứa khóa cá nhân; không chia sẻ hoặc đưa lên Git. Video, caption và liên kết affiliate do bạn nhập nằm trong gói xuất.
- Font: mặc định Arial trên Windows, DejaVu trên Linux. Đặt `STUDIO_FONT` nếu không tìm thấy font có tiếng Việt.

## Tài liệu API và thiết kế tham khảo

- Gemini API: https://ai.google.dev/api/generate-content
- Phong cách giao diện: https://craftbyte.asia/en
- Phân tích chức năng: README và metadata có trong `iCast.rar` do người dùng cung cấp.

Mã ứng dụng được viết mới. Không kèm `.pyd`, runtime, asset, logo hoặc JavaScript build của iCast/Craftbyte.

## Một link · Đa nền tảng (v0.3)

### Nhập sản phẩm và giữ kịch bản đã soạn

Trong **Một link · Đa nền tảng**, dán URL sản phẩm Shopee Việt Nam rồi chọn **Lấy thông tin sản phẩm**. Màn xem trước hiển thị tên, mô tả, ảnh, giá hoặc khoảng giá, tiền tệ và phân loại đúng với metadata công khai mà nguồn trả về, kèm URL nguồn và thời điểm đọc. Trường không có dữ liệu để trống; Studio không tự suy đoán giá, tiền tệ hay biến thể. Trang yêu cầu đăng nhập, CAPTCHA hoặc không cung cấp metadata sẽ báo rõ lý do và không tạo sản phẩm giả.

Chọn **Lưu sản phẩm vào Studio** để máy chủ đọc lại nguồn và lưu dự án cùng ảnh. Các URL cùng mã shop/sản phẩm được nhận diện là một sản phẩm. Nhập lại cập nhật dữ liệu nguồn và giữ kịch bản, tiêu đề đã sửa, giọng đọc, thương hiệu và link affiliate đã nhập. URL sản phẩm thông thường được lưu riêng; chỉ khi có link affiliate thực tế trong trường tương ứng, caption mới có công bố tiếp thị liên kết.

Mở dự án, soạn và lưu các cảnh. Khi muốn quy trình dùng đúng lời thoại, thứ tự và thời lượng đã chỉnh, chọn **Kịch bản đã lưu** rồi **Lưu cấu hình** trước khi chạy. Cảnh còn trống hoặc chỉ có lời nhắc nhập nội dung sẽ được báo để sửa, không tự thay bằng mẫu. Giữ các kênh nhận tắt để kiểm tra MP4 trước; chỉ kênh có cấu hình và quyền hợp lệ mới có thể nhận nội dung. TikTok trong bản này gửi vào hộp thư để chủ tài khoản hoàn tất đăng; Instagram chưa có adapter xuất bản.

Hai API mới là `POST /api/products/preview` và `POST /api/products/import`, cùng nhận JSON `{ "url": "https://shopee.vn/..." }`. Các API giữ nguyên ranh giới truy cập và Origin của Studio. Đây là bộ đọc metadata công khai, không phải kết nối Shopee Affiliate/Open Platform và không bảo đảm lấy được dữ liệu cho mọi URL.

Kiểm tra thêm: `python -m unittest discover -s tests -p test_product_input.py` và `node tests/test_campaign_ui.cjs`.

Trên máy cài Python 3.11+ và FFmpeg, chạy start.bat. Mở **Một link · Đa nền tảng**, lưu cấu hình một lần rồi dán link sản phẩm Shopee Việt Nam và bấm **Chạy quy trình**. Nếu sản phẩm đã nhập từ extension, dùng đúng URL nguồn hoặc link affiliate đã lưu. Với link mới, Studio đọc metadata và ảnh công khai của sản phẩm. Trang chỉ hiển thị nội dung sau đăng nhập hoặc chạy JavaScript có thể cần nhập qua extension một lần.

Chọn kịch bản mẫu hoặc OpenAI, FFmpeg hoặc Muse, giọng đọc và các kênh nhận. Máy cần chạy Studio đến khi hoàn tất. Nút chạy cho phép gửi nội dung đến các kênh đã bật. Để tất cả kênh tắt nếu chỉ muốn dựng MP4. Facebook dùng Page đã cấu hình. YouTube có tùy chọn riêng tư, không công khai và công khai. Google Drive nhận MP4 vào thư mục đã chọn. TikTok nhận MP4 vào hộp thư để chủ kênh hoàn tất đăng. Zalo OA nhận bài viết sản phẩm và link với ảnh bìa cấu hình sẵn. Các token trong .env.example dùng OAuth/ứng dụng của bạn và phải còn hạn. Không có token nào đi kèm.

Mỗi lần chạy giữ cấu hình riêng và dùng lại một thành phẩm. Lỗi một kênh được ghi ở lịch sử, các kênh còn lại tiếp tục. Kiểm tra tài khoản đích nếu thấy “Cần đối chiếu” trước khi chủ động chạy lại.

## Dịch video sang tiếng Việt (v0.4)

Trên Windows, cài Python 3.11+ và FFmpeg có bộ lọc subtitles (libass). Chạy `setup-translation.bat` để cài faster-whisper và Edge TTS. Để dịch trên máy, mở Ollama và chạy `ollama pull qwen2.5:7b` một lần. Có thể chọn model Ollama khác qua `OLLAMA_MODEL`. Để dùng OpenAI, cấu hình `OPENAI_API_KEY` và `OPENAI_TEXT_MODEL` rồi chọn OpenAI trong studio. Chọn model hỗ trợ Chat Completions với đầu ra JSON.

1. Mở `start.bat`, chọn **Dịch video** trong mục **Âm thanh & hậu kỳ**.
2. Chọn tệp MP4/MOV/WebM hoặc video trong thư viện. Giới hạn hiện tại là 100 MB và 60 phút. Chọn tự nhận diện hoặc chỉ định tiếng Trung, Anh, Hàn, Nhật. Lựa chọn bộ dịch và giọng đọc được lưu cho lần sau.
3. Bấm **Dịch sang tiếng Việt**. Xem trạng thái trong **Hàng đợi** và tải **MP4 và phụ đề**. Gói có MP4 đã gắn chữ Việt, phụ đề Việt `subtitles.srt` và lời gốc `source.srt` để đối chiếu. Video giữ tỉ lệ khung hình gốc.

Studio chọn track phụ đề chữ đầu tiên có nhãn ngôn ngữ phù hợp. Nếu thiếu track phù hợp, Whisper nhận dạng giọng nói trên CPU. Lần đầu có thể cần tải model; `WHISPER_MODEL` cũng chấp nhận thư mục model đa ngôn ngữ trên máy. Với chế độ tự động, nếu Whisper nhận ra ngôn ngữ ngoài bốn ngôn ngữ nguồn, chọn thủ công và chạy lại. Với video có phụ đề dính vào hình, chọn **Chữ dính trên hình · OCR** và chỉ định ngôn ngữ. Cài Tesseract 5 trên máy và gói chi_sim/chi_tra, eng, kor hoặc jpn tương ứng. Nếu cần, đặt TESSERACT_PATH trong .env. Studio đọc 40% dưới khung hình, lấy mẫu mỗi 0,5 giây, rồi gắn phụ đề Việt ở phía trên để dễ đối chiếu. OCR có thể nhận nhầm chữ trang trí hoặc bỏ sót câu hiện quá nhanh.

Studio dịch theo nhóm câu, dùng các câu trước làm ngữ cảnh và kiểm tra ID trước khi ghép bản dịch vào mốc giờ. Sau lỗi, **Thử lại** dùng lại phần nhận dạng và các nhóm đã dịch của cùng tài nguyên, ngôn ngữ và model. Gói chỉ được cung cấp khi xuất xong. Tải video mới lên tạo một tài nguyên mới; chọn lại video trong thư viện để dùng lại kết quả. Khi bật thuyết minh, Edge TTS nhận lời Việt, mỗi đoạn được căn theo mốc câu và trộn lên âm thanh gốc đã giảm âm lượng. Nếu đoạn quá ngắn để đọc rõ, chọn chế độ chỉ phụ đề.

Thiết kế tham khảo mã nguồn [LOCAL-TRANSLATOR](https://github.com/onepiecoltd-tech/LOCAL-TRANSLATOR), cụ thể là pipeline, ASR và căn thời lượng voice-over. Luồng này nhận tệp trên máy hoặc trong thư viện. Kết quả dịch không tự gửi sang các kênh xuất bản.

### Nạp thêm giọng ElevenLabs (v0.4.1)

Trong tài khoản ElevenLabs, chọn giọng trong Voice Library và thêm vào My Voices nếu cần. Đặt `ELEVENLABS_API_KEY` trong file `.env` cùng thư mục với start.bat, cấp quyền liệt kê giọng và tạo Text to Speech, rồi khởi động lại Studio. Trong mục Dịch video, Video bán hàng, Phòng thu giọng đọc hoặc cấu hình FFmpeg của quy trình Một link, bấm **Nạp giọng ElevenLabs**. Chọn giọng theo tên và bấm **Nghe mẫu ElevenLabs** nếu giọng có sẵn audio mẫu. Nút nghe mẫu phát tệp có sẵn của nhà cung cấp. Giọng đã chọn được lưu với dự án hoặc cấu hình, như giọng Edge. Khi chạy, lời tiếng Việt được gửi tới ElevenLabs để tạo MP3 bằng Flash v2.5 và dùng credit của tài khoản. Hoài My và Nam Minh qua Edge không cần khóa ElevenLabs. Nếu đã có MP3 thu sẵn, dùng studio Lồng tiếng video để ghép.

## Studio web · Shopee và ChatGPT

Mở https://bapblu-creator-studio.workspace-914891.chatgpt.site/web và đăng nhập bằng tài khoản ChatGPT được cấp quyền. Bản web lưu sản phẩm, ảnh và kịch bản riêng cho từng người dùng. Tải extension mới tại trang này, giải nén rồi nạp thư mục ở chrome://extensions trong chế độ nhà phát triển. Để tab Studio mở cùng cửa sổ Chrome với Shopee. Tại trang sản phẩm, đọc sản phẩm, chọn ảnh rồi bấm **Gửi vào Studio web**. Chỉ cấp quyền cho tên miền Studio và máy chủ ảnh đã chọn. Gửi vào studio trên máy vẫn dùng mã ghép nối cũ.

Trong ChatGPT, mở ứng dụng craftbyte Studio và yêu cầu “Liệt kê sản phẩm của tôi, viết kịch bản ba cảnh cho sản phẩm X rồi lưu vào Studio”. MCP trong `web/worker.mjs` có đúng **`list_products`**, **`get_product`**, **`save_video_script`**, đọc/lưu theo danh tính người gọi trên Site. Không cần API key/OAuth riêng cho MCP của Site. **MCP này chưa nối VPS và không có tool tạo video, voice/audio hoặc đăng bài.**

Đăng nhập Site hoặc thêm MCP không tự cấp quota media. ChatGPT/API có billing riêng; API credit cho thuê bao đủ điều kiện là quyền lợi riêng cần xác minh/kích hoạt. Repo chưa tích hợp quyền dùng thuê bao cho video/audio bên ngoài. Xem [phạm vi MCP và nguồn chính thức](docs/FEATURE_MATRIX.md#mcp-hiện-có-và-hạn-mức-chatgpt).

Bấm **Cập nhật** trên web để nhận kịch bản. **Dựng video** tạo slideshow dọc 720×1280 theo từng ảnh và dòng chữ, không thu âm. Giữ tab ở tiền cảnh. Chọn **Lưu video xuống máy** để chọn hoặc tạo thư mục trong hộp thoại của trình duyệt. Nếu trình duyệt không hỗ trợ hộp thoại này, dùng tùy chọn hỏi vị trí lưu trong cài đặt tải xuống. MP4 hoặc WebM phụ thuộc codec trình duyệt. Các chức năng FFmpeg, dịch Whisper, Muse và đăng đa kênh thuộc backend Python trên máy/VPS, với phụ thuộc và kết nối tương ứng.

### Google Flow · Clip chuyển động

Module **Google Flow** lưu ảnh/prompt và mở dự án ngoài; người dùng tạo clip trong Flow, tải MP4 rồi nhập lại Studio, chuyển sang cắt hoặc lồng tiếng và xem duyệt. Cần nghe kiểm tra audio. Đây là handoff thủ công, chưa tự gửi job hoặc đọc credit Flow. Lần tạo media ngày 08/12/2026 bị “unusual activity”, chưa có clip chuyển động thành công; đã dừng tự thử lại. Xem [VALIDATION](docs/VALIDATION.md).

### Cập nhật bản Studio trên VPS GDATA

VPS kiểm tra nhánh `game-workflow` mỗi hai phút. Các lần push liên tiếp có thể được gộp vào bản mới nhất. Bản mới được đóng gói và chạy kiểm thử với dữ liệu tạm trước khi thay thế bản đang phục vụ. Khi Studio có tác vụ đang xử lý, VPS chờ lượt sau. Trong vài giây chuyển bản, yêu cầu ghi mới nhận mã 503 và có thể gửi lại.

Kiểm tra lịch bằng `systemctl list-timers craftbyte-autodeploy.timer`, xem lịch sử bằng `journalctl -u craftbyte-autodeploy.service` và xem bản đang phục vụ bằng `readlink -f /opt/craftbyte-releases/current`. Để tạm dừng các lượt kế tiếp, dùng `systemctl disable --now craftbyte-autodeploy.timer`. Bật lại bằng `systemctl enable --now craftbyte-autodeploy.timer`.

Bản lỗi kiểm thử hoặc khởi động được đánh dấu theo commit. Khi khởi động bản mới thất bại trong lúc chuyển bản, VPS khôi phục cơ sở dữ liệu từ bản sao ngay trước đó và khởi động lại phiên bản trước. Push bản sửa để VPS thử lại. Các thay đổi thư viện Python hoặc quy tắc tên miền cần người quản trị rà soát trước khi triển khai. Trình cập nhật trên VPS được cài từ một commit đã duyệt và giữ độc lập với mã ứng dụng.

### Story Studio · Explainer Video

Mở `#story` trên Studio có máy chủ. Dùng bảng màu, chọn hình nền, kiểm tra từng thẻ và lưu phiên bản riêng. Mục **Cài Explainer trên VPS** chỉ dành cho chủ Studio, cài một lần trên Linux x86_64 vào thư mục dữ liệu riêng. Không mở thêm cổng. Quá trình tải cần GitHub và npm. Chỉ báo sẵn sàng sau khi bộ xuất vẽ được một ảnh thử. Chọn **Xuất bộ ảnh** để lấy ZIP gồm JPEG 1080×1350 hoặc 1080×1920 và bản chữ. Phần xem trước và tải một thẻ trên trình duyệt hoạt động độc lập.

- Bản cài đặt chứa mã gốc [Explainer Video](https://github.com/doorlessai/explainer-video/tree/ed9397ac0e5b65c9c1f586845cf77d11e664e83c), Three.js, Playwright Core, Node và Canvas. Studio dùng lớp ExplainerStage đã bổ sung 4:5, lớp vẽ ảnh tĩnh và 132 bảng màu. 132 phim demo không tự chuyển thành 132 bố cục ảnh. Bản này không cài trình duyệt hoặc bộ giọng đọc cho video. Bản quyền MIT và ghi công đặt tại `dist/story/engine/LICENSE`.
- Các bản nháp, ảnh và tệp tải nằm dưới `CRAFTBYTE_DATA_DIR/stories`. Tạo lại cùng dữ liệu trả về cùng mã. Thay đổi tạo phiên bản mới. Giữ bảo vệ bằng tài khoản Studio ở reverse proxy cho mọi đường dẫn trừ MCP hiện có.
- Trên `/mcp`, khóa đọc và sửa có `list_story_styles` và `get_story`. Chỉ khóa sửa có `create_story_draft` và `render_story`. Truyền `id` từ bản nháp tới lệnh xuất. Tải kết quả qua giao diện đã đăng nhập. Không gửi ảnh lớn trong MCP. Thêm ảnh bằng giao diện rồi lưu lại. Các thao tác này không đăng lên mạng xã hội.

### Xóa và khôi phục dự án

Trong **Dự án của tôi**, chọn **Xóa dự án** rồi xác nhận. Mở **Thùng rác dự án** để xem giờ hết hạn hoặc khôi phục bản nháp và các tệp xuất. Mỗi phiên bản Story Studio có mã riêng và được xử lý độc lập. Tác vụ đang chạy hoặc bài đăng liên quan đang chờ xử lý phải hoàn tất hoặc được hủy trước.

Máy chủ lưu thời điểm xóa trong SQLite. Thời hạn khôi phục là 360 giờ, tính từ lần xóa đầu tiên. Sau hạn này, dịch vụ dọn bản nháp, lịch nội bộ, dữ liệu tác vụ và thư mục xuất riêng. Dịch vụ kiểm tra khi khởi động và mỗi phút, tự thử lại nếu tệp đang bận. Tài nguyên đã lưu vào thư viện, tệp dùng chung, lịch sử phân phối, bản sao lưu hệ thống và nội dung đã đăng trên nền tảng khác được giữ riêng. Thao tác xóa và khôi phục chỉ có trên giao diện máy chủ đã kết nối.
