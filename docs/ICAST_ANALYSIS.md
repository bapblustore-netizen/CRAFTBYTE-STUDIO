# Phân tích gói iCast được cung cấp

## Bằng chứng từ tệp

- File: `iCast.rar`, định dạng RAR v5, khoảng 415 MiB theo hệ thống.
- Liệt kê được 21.682 mục, tổng kích thước khai báo sau giải nén 1.549.945.299 byte.
- Backend chính: `backend/icast.cp313-win_amd64.pyd` (18.447.360 byte), mô-đun Python 3.13 Windows đã biên dịch.
- `backend/icast_server.py` là launcher nhỏ gọi `uvicorn.run('icast.main:app', ...)`, không chứa logic nghiệp vụ.
- `backend/pyproject.toml` mô tả FastAPI, Tortoise ORM, Pillow, httpx, Edge TTS và nhiều thư viện media/AI.
- Frontend: `web/.next/standalone/.next/`, các bundle và trang đã build. Không thấy cây nguồn Next.js `web/app` tương ứng trong gói này.
- Gói kèm Python Windows, Node Windows, FFmpeg Windows và FreeCut đã build. README mô tả cả quy trình Mac và mã nguồn, nhưng cấu trúc được mô tả trong README không đồng nghĩa nguồn đó có trong bản RAR.
- Không chạy launcher, executable hay backend nhị phân của gói gốc. Đã liệt kê archive và đọc các tài liệu/cấu hình cần thiết.

## Kết luận kỹ thuật

Có thể đọc chức năng công bố và định tuyến UI để thiết kế sản phẩm tương tự. Không có cơ sở nói đã phục hồi toàn bộ nguồn backend hoặc đã chạy được iCast gốc trên môi trường Linux. Bản craftbyte là implementation mới, không tái đóng gói các nhị phân hoặc asset của iCast.

## Những phần đã tham khảo

- README: các studio, pipeline media, thư viện, hàng đợi, gói đăng bài, lịch/kênh.
- pyproject: stack Python và các loại provider.
- Launcher: cách mở backend local.
- Tên route frontend: product, batch, muse, workflow, images, characters, dharma, podcast, audio-lab, dubbing, autopilot, ai, library, video-style, channels, accounts, projects, editor, clip, flow, lipsync, studio, settings, guide.
- THIRD_PARTY_NOTICES: có FreeCut và nhiều mô hình bên thứ ba; bản craftbyte không sao chép các thành phần đó.

UI tham khảo trang Craftbyte do người dùng chỉ định: nền gần đen, vàng ấm, kiểu chữ lớn đậm, viền mảnh, các thẻ nổi. craftbyte sử dụng tên, logo chữ và nội dung riêng.
