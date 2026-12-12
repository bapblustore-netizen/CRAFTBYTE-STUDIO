# craftbyte Studio

Ứng dụng đa studio tiếng Việt, được viết mới sau khi phân tích gói `iCast.rar`. Phong cách giao diện tham khảo Craftbyte: đen ấm, vàng, chữ đậm, viền mảnh và khoảng thở rộng.

**Đây là bản phát triển có 20 màn hình studio và các engine xử lý media cơ bản, không phải bản sao đầy đủ tính năng hoặc mã nguồn khôi phục của iCast.** Các tính năng chưa có đều được ghi rõ; xem [bảng tính năng](docs/FEATURE_MATRIX.md).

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
2. **Video bán hàng**: mỗi cảnh có ảnh riêng. Ưu tiên ChatGPT qua MCP trên Studio web. OpenAI API là lựa chọn bổ sung. Gemini chỉ gọi khi chọn rõ nút tùy chọn.
3. **Tiến trình 7 bước**: Trích xuất → Ảnh nhân vật/sản phẩm → Phân cảnh → Lồng tiếng → Dựng hình → Ghép video → Xuất bản. Trạng thái lấy từ backend; bỏ qua giọng đọc/ảnh AI được ghi rõ.
4. **Muse Studio**: chọn dự án, prompt và tài khoản; tùy chọn đổi tài khoản khi hết quota; theo dõi tạo/tải video. Đây là đường tạo clip AI riêng, chưa tự ghép các clip Muse thành video dài.
5. **Đăng Facebook Page**: chọn video hoàn tất, xem video/caption và lưu nháp; duyệt Page và giờ đăng. Giữ máy bật, studio đang chạy. MP4 đã xuất không đồng nghĩa đã đăng Facebook.

## OpenAI / ChatGPT / Muse / Facebook

Sao chép `.env.example` thành `.env`, điền các kết nối cần dùng và khởi động lại. Không gửi khóa trong chat hoặc lưu vào trình duyệt.

- OpenAI: `OPENAI_API_KEY`, `OPENAI_TEXT_MODEL` (model hỗ trợ Structured Outputs, được cấp cho API organization của bạn). Billing API khác ChatGPT; có thể có ưu đãi theo gói. Không có model/key được tự đặt.
- Không dùng API: nút **Brief cho ChatGPT** tạo nội dung để bạn sao chép; nút **Nhập kịch bản** nhận JSON scenes đã duyệt.
- Muse: tùy chọn `MUSE_PROVIDER=useapi`, `USEAPI_TOKEN`. **useapi.net là dịch vụ bên thứ ba**. Tự đăng ký tài khoản Muse tại provider trước, sau đó thêm email alias trong studio. Prompt và ảnh chỉ gửi khi bạn bấm tạo video. Không nhập mật khẩu/cookie Muse vào app. Chi tiết [MUSE_AUDIT](docs/MUSE_AUDIT.md).
- Facebook: `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_GRAPH_VERSION=v27.0`. Cần Meta app, quyền Page phù hợp (pages_manage_posts, pages_read_engagement; pages_show_list để lấy danh sách Page) và quyền tạo nội dung. App review/quyền truy cập tùy trường hợp. Chưa có OAuth UI; token hết hạn phải cập nhật .env.
- Gemini: `GEMINI_API_KEY` và model vẫn là lựa chọn tạo ảnh/viết nội dung riêng; OpenAI lỗi không tự chuyển sang Gemini.

**Chưa kiểm thử các lời gọi AI/Muse/Facebook bằng tài khoản thật.** Đã kiểm thử offline trạng thái, lỗi mạng/quota, approval, tải lại không tạo video mới. Xem [VALIDATION](docs/VALIDATION.md) và [phân tích kỹ thuật](docs/REVERSE_ENGINEERING.md).

Để xuất giọng Edge TTS:

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
```

Cần mạng và dịch vụ Edge khả dụng. Có giọng Hoài My/Nam Minh. “Nghe thử lời thoại” sử dụng SpeechSynthesis của trình duyệt; giọng này khác file Edge TTS xuất ra. Không có kiểm thử dịch vụ Edge trực tiếp trong môi trường xây dựng này. Khi dựng video bằng TTS, cảnh tự kéo dài để không cắt mất lời đọc; SRT dùng thời gian thực đó.

## Studio xử lý media thực tế

- **Podcast:** chọn audio → video sóng âm. **Muse Studio** dùng adapter tạo clip từ prompt/ảnh; chưa dựng MV dài hoặc bảo đảm nhân vật nhất quán.
- **Audio Lab:** high-pass, giảm nhiễu FFmpeg cơ bản và chuẩn hóa âm lượng → WAV; có thể lưu SRT do người dùng nhập. Chưa tự chép lời/tách vocal.
- **Lồng tiếng:** tải video + audio mới → MP4 thay track âm thanh. Chưa dịch lời hay khớp môi.
- **Cắt video:** nhập mốc bắt đầu/kết thúc (giây) → clip MP4.
- **Video hàng loạt / Xưởng tự động:** mỗi dòng tạo một bản nháp. Duyệt và dựng từng dự án; một worker xử lý tuần tự. Chưa tự thu thập nội dung đang hot hoặc chạy theo lịch.
- **Workflow:** storyboard tuyến tính có nút lên/xuống, xuất JSON; chưa có canvas node kéo-thả hoặc nhánh điều kiện.

## Bản web xem thử và bản trên máy

Bản hosted chỉ phục vụ frontend tĩnh: tạo, lưu, tìm, nhập/xuất JSON; chỉnh storyboard, thiết lập và lịch kế hoạch. Dữ liệu được lưu trong localStorage của trình duyệt hiện tại, không đồng bộ giữa máy. Tải file media, gọi AI và render chỉ hoạt động trên backend Python.

Bản local dùng SQLite và thư mục `storage/`. Không có máy chủ Python nào chạy trên hosting tĩnh. Không nhập khóa vào trình duyệt; cấu hình khóa trong `.env` trên máy.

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

Test sử dụng `httpx` trong requirements và FFmpeg/FFprobe trên PATH. Node chỉ cần cho kiểm tra cú pháp frontend, không cần để chạy ứng dụng. Các bộ test chạy riêng tiến trình để mỗi bộ có server/database tạm độc lập. Kết quả: 29 kiểm thử Python và bộ fixture extension qua trên Linux/Python 3.12; gồm MP4 thật và mock provider. Windows launcher chưa được chạy trên máy Windows; cần kiểm tra cài đặt trên máy đích.

## Giới hạn và dữ liệu

- Một người dùng, chỉ bind `127.0.0.1`; không triển khai trực tiếp lên internet. Chưa có đăng nhập, phân quyền hay hệ thống nhiều người dùng.
- 100 MB mỗi upload; media tối đa 60 phút, podcast tối đa 10 phút, tối đa 20 cảnh/dự án và 30 tác vụ trong hàng đợi.
- File video/audio cần codec FFmpeg đọc được. PNG/JPG/WebP được kiểm tra và chuyển lại sang JPEG.
- Tác vụ giữ snapshot của dự án tại lúc xếp hàng. Sửa bản nháp không thay đổi tác vụ đang chạy.
- Tắt ứng dụng khi đang dựng: lần mở sau đánh dấu “Bị gián đoạn”; bấm thử lại để dựng từ đầu, không resume từng bước.
- Chưa có hủy tác vụ render đang chạy, xóa dự án, backup GUI hay dự toán phí. Muse hiển thị quota snapshot của provider, không theo dõi realtime mọi phiên khác.
- Lịch kế hoạch vẫn thủ công/ICS. Màn hình Đăng Facebook Page có scheduler riêng cho Reel đã duyệt. Chưa OAuth GUI, YouTube/TikTok publish hoặc status text/album Facebook. Nếu tắt máy, Reel chờ đến khi mở lại.
- Sao lưu `storage/` khi ứng dụng đã tắt. `.env` chứa khóa cá nhân; không chia sẻ hoặc đưa lên Git. Video, caption và liên kết affiliate do bạn nhập nằm trong gói xuất.
- Font: mặc định Arial trên Windows, DejaVu trên Linux. Đặt `STUDIO_FONT` nếu không tìm thấy font có tiếng Việt.

## Tài liệu API và thiết kế tham khảo

- Gemini API: https://ai.google.dev/api/generate-content
- Phong cách giao diện: https://craftbyte.asia/en
- Phân tích chức năng: README và metadata có trong `iCast.rar` do người dùng cung cấp.

Mã ứng dụng được viết mới. Không kèm `.pyd`, runtime, asset, logo hoặc JavaScript build của iCast/Craftbyte.

## Một link · Đa nền tảng (v0.3)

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


## Mẫu bán hàng và kết nối Muse

Trong Video bán hàng hoặc trang Shopee, mở **18 mẫu kịch bản và prompt**. Chọn góc kể, thời lượng 15, 30 hay 60 giây, tên ngắn và đặc điểm đã xác nhận. Duyệt lời dẫn rồi áp dụng hoặc sao chép prompt. Trang Shopee dựng ảnh và chữ, thời lượng theo mẫu chỉ áp dụng khi lời còn nguyên trong tab. Sau khi sửa hoặc tải lại, mỗi cảnh kéo dài 3 giây.

Điểm kết nối công khai cho Muse là [https://bapblu-creator-studio.workspace-914891.chatgpt.site/muse/mcp](https://bapblu-creator-studio.workspace-914891.chatgpt.site/muse/mcp). Dùng Streamable HTTP, không cần khóa. GET trong trình duyệt mở trang kiểm tra. Các lệnh POST JSON-RPC chỉ xử lý dữ liệu gửi kèm và mẫu tĩnh.

- `list_sales_templates` liệt kê các góc kể chuyện.
- `prepare_sales_video` nhận `name`, `angle` và tùy chọn `seconds`, `feature`, `price`.
- `prepare_music` tạo thông số nhạc nền không lời cho [Nhạc AI trên VPS](https://studio.craftbyte.asia/#music). Chọn `acoustic`, `pop`, `calm`, `modern` hoặc `playful` và 30, 60, 90, 120 hay 180 giây. Chép thông số sang Studio để dùng.

Không gửi khóa, dữ liệu cá nhân hoặc dự án riêng vào công cụ mẫu. Điểm kết nối này không dùng kho tài khoản, không gửi lệnh sang VPS và không chạy fal.ai. Chạy `node tests/test_muse_templates.mjs` để kiểm tra.

## Viết kịch bản qua MCP tùy chỉnh

Trong **Cài đặt**, chọn **Kiểm tra MCP** để kiểm tra danh sách công cụ và quyền đọc thư viện. Mở ứng dụng craftbyte Studio trong ChatGPT bằng cùng tài khoản. Phép thử trên web chỉ xác minh máy chủ và quyền đọc, không kiểm tra trạng thái cài ứng dụng trong từng cuộc trò chuyện.

- **Sản phẩm Shopee** — chọn sản phẩm, sao chép yêu cầu, gửi trong ChatGPT và chọn **Nhận kịch bản**. Khi lưu, gửi kèm `version` đã đọc để tránh ghi đè bản mới.
- **Trình soạn cảnh** — chọn **Viết với ChatGPT · MCP**, xem kỹ dữ liệu trong yêu cầu trước khi sao chép, gửi qua ứng dụng rồi quay lại cùng tab. Chọn **Nhận kịch bản**, xem trước rồi áp dụng và lưu. Mỗi mã chỉ nhận một bản nháp cho đúng tài khoản và có hiệu lực trong 24 giờ. Máy chủ lưu kết quả riêng, không tự sửa dự án.
- **Máy chủ Python** — mở Studio web qua liên kết MCP hoặc dùng chức năng nhập JSON. Kho web không tự đồng bộ dự án cục bộ. API bổ sung chỉ chạy khi được chọn. Lỗi MCP không kích hoạt dịch vụ khác.

Chạy `node tests/test_mcp_first.mjs` và `node tests/test_web.mjs` để kiểm tra bằng dữ liệu thử.

## Studio web · Shopee và ChatGPT

Mở https://bapblu-creator-studio.workspace-914891.chatgpt.site/web và đăng nhập bằng tài khoản ChatGPT được cấp quyền. Bản web lưu sản phẩm, ảnh và kịch bản riêng cho từng người dùng. Tải extension mới tại trang này, giải nén rồi nạp thư mục ở chrome://extensions trong chế độ nhà phát triển. Để tab Studio mở cùng cửa sổ Chrome với Shopee. Tại trang sản phẩm, đọc sản phẩm, chọn ảnh rồi bấm **Gửi vào Studio web**. Chỉ cấp quyền cho tên miền Studio và máy chủ ảnh đã chọn. Gửi vào studio trên máy vẫn dùng mã ghép nối cũ.

Trong ChatGPT, mở ứng dụng craftbyte Studio và yêu cầu “Liệt kê sản phẩm của tôi, viết kịch bản ba cảnh cho sản phẩm X rồi lưu vào Studio”. Công cụ MCP đọc và lưu theo danh tính của người gọi. Không cần nhập API key hoặc cấu hình OAuth riêng cho MCP của Site. Hạn mức ChatGPT khi tương tác trong chat tuân theo gói; phiên đăng nhập web không tự cấp quyền sử dụng gói để thực hiện yêu cầu AI nền.

Bấm **Cập nhật** trên web để nhận kịch bản. **Dựng video** tạo slideshow dọc 720×1280 theo từng ảnh và dòng chữ, không thu âm. Giữ tab ở tiền cảnh. Chọn **Lưu video xuống máy** để chọn hoặc tạo thư mục trong hộp thoại của trình duyệt. Nếu trình duyệt không hỗ trợ hộp thoại này, dùng tùy chọn hỏi vị trí lưu trong cài đặt tải xuống. MP4 hoặc WebM phụ thuộc codec trình duyệt. Các chức năng dựng bằng FFmpeg, dịch Whisper, Muse và đăng đa kênh hiện có trong bản Windows.


## NHAC AI Music Studio — Cloud MVP

The authenticated browser studio includes a cloud music-generation workflow powered by fal.ai's ACE-Step endpoint. Add the `FAL_KEY` secret to the deployed Worker environment (never to browser storage or Git). The worker submits asynchronous jobs, checks provider status, downloads the completed audio into the authenticated user's R2 namespace, and serves it only through that user's authenticated session.

- Open `/music` after signing in.
- Submit original lyrics or select instrumental, choose Vietnamese, Mandarin Chinese, Korean, or English, add genre/style tags, and choose 30–180 seconds.
- The initial provider is `fal-ai/ace-step`; the adapter is isolated so a later Local ACE-Step worker can replace it.
- The Cloudflare Worker needs the existing `BUCKET` R2 binding and a secret named `FAL_KEY`.
- Generation is metered by fal.ai. The UI does not promise viral performance or guaranteed commercial rights; verify the provider/model terms and rights for all inputs before publication.
- The Cloudflare Worker change must be deployed after the secret is configured. A GitHub merge alone does not deploy the production site.
