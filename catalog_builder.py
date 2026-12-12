import json
from pathlib import Path
# Explicit feature definitions; the same catalogue drives the UI and API validation.
items=[
('product','Video bán hàng','Sản phẩm thành câu chuyện.','video','shopping-bag','Tạo video giới thiệu sản phẩm, thẻ giá và lời kêu gọi hành động.',['Tên sản phẩm','Giá hiển thị','Điểm nổi bật','Link sản phẩm','Link affiliate'],'slideshow'),
('batch','Video hàng loạt','Một ý tưởng. Nhiều khả năng.','video','layers','Mỗi dòng là một dự án riêng; theo dõi toàn bộ trong hàng đợi.',['Danh sách ý tưởng'],'batch'),
('muse','Muse · Quảng cáo đời thường','Soạn câu chuyện. Giữ đúng sản phẩm.','video','music','Chuẩn bị prompt, lời thoại và ảnh cho Muse web; nhập MP4 để kiểm tra tiếng và tiếp tục hậu kỳ.',['Tên ý tưởng','Prompt Muse','Lời thoại','Bối cảnh đời thường','URL dự án Muse','Ghi chú lần thử'],'external'),
('workflow','Workflow','Thiết kế cách bạn sáng tạo.','video','workflow','Sắp xếp các cảnh, chỉnh lời dẫn và xuất workflow JSON.',['Tên workflow','Ý tưởng'],'slideshow'),
('game','Dựng game','Quy trình dựng game','creative','workflow','Lên thiết kế, chuẩn bị tài nguyên, theo dõi bản chơi thử và làm trailer.',['Tên game','Ý tưởng và cơ chế chơi','Tài nguyên hình ảnh và âm thanh','Bản dựng và cách chạy','Kết quả chơi thử','Bản phát hành'],'planning'),
('images','Ảnh AI','Biến trí tưởng tượng thành hình ảnh.','creative','image','Viết prompt, chọn phong cách và tạo ảnh bằng Gemini khi có cấu hình.',['Tên bộ ảnh','Mô tả hình ảnh'],'image'),
('characters','Nhân vật','Một diện mạo. Xuyên suốt câu chuyện.','creative','users','Lưu hồ sơ, ảnh tham chiếu và đặc điểm nhận diện của nhân vật.',['Tên nhân vật','Ngoại hình','Tính cách','Giọng nói'],'profile'),
('dharma','Phật pháp & Đạo lý','Nội dung chậm. Giá trị sâu.','video','sun','Biên soạn nội dung suy ngẫm, dùng ảnh và âm thanh của bạn để dựng video.',['Tên bài chia sẻ','Nội dung'],'slideshow'),
('music','NHẠC AI','Tạo bài hát','audio','music','Soạn lời với Muse, ChatGPT hoặc Ollama. Dựng MV và MP3 trên máy chạy Studio.',['Tên bài hát','Phong cách','Lời bài hát','Ngôn ngữ','Thời lượng (giây)'],'music'),
('podcast','Podcast','Câu chuyện bắt đầu từ giọng nói.','audio','mic','Tạo video sóng âm từ bản thu và xuất MP4 theo tỉ lệ bạn chọn.',['Tên tập','Nội dung mô tả'],'waveform'),
('audio-lab','Audio Lab & Phụ đề','Cho âm thanh rõ nét hơn.','audio','sliders','Chuẩn hóa âm lượng, giảm nhiễu cơ bản và xuất WAV. Lưu phụ đề SRT đã nhập.',['Tên bản thu','Phụ đề SRT'],'audio'),
('translate','Dịch video','Dịch video sang tiếng Việt','audio','book','Dịch lời thoại tiếng Trung, Anh, Hàn hoặc Nhật. Xuất MP4 kèm phụ đề và giọng Việt tùy chọn.',['Tên video'],'translate'),
('dubbing','Lồng tiếng video','Một câu chuyện. Một giọng nói mới.','audio','headphones','Thay âm thanh video bằng bản lồng tiếng đã tải lên.',['Tên video','Lời thoại'],'dub'),
('studio','Phòng thu giọng đọc','Viết thành lời. Nghe thành tiếng.','audio','radio','Soạn lời thoại, nghe thử bằng trình duyệt hoặc xuất TTS bằng Edge trên máy.',['Tên bản đọc','Lời thoại'],'tts'),
('autopilot','Xưởng tự động','Lên kế hoạch cho cả chuỗi nội dung.','automation','zap','Tách danh sách ý tưởng thành dự án; dựng lần lượt từ hàng đợi.',['Tên chiến dịch','Danh sách ý tưởng'],'batch'),
('ai','Tin tức → Video','Từ thông tin đến câu chuyện.','video','newspaper','Dán nội dung nguồn, lưu liên kết và biên tập thành các cảnh video.',['Tên bản tin','Nội dung nguồn','Link nguồn'],'slideshow'),
('projects','Truyện → Video','Mang câu chuyện lên màn hình.','video','book','Nhập nội dung truyện, chia thành cảnh và dựng video có lời dẫn.',['Tên truyện','Nội dung truyện'],'slideshow'),
('clip','Cắt video','Giữ lại khoảnh khắc đáng xem.','video','scissors','Cắt chính xác một đoạn video từ thời gian bắt đầu và kết thúc.',['Tên clip','Bắt đầu (giây)','Kết thúc (giây)'],'trim'),
('editor','Trình dựng video','Từng cảnh, theo cách của bạn.','video','film','Biên tập storyboard, thay đổi thứ tự và thời lượng của từng cảnh.',['Tên dự án','Nội dung'],'slideshow'),
('flow','Google Flow · Clip chuyển động','Chuẩn bị cảnh. Nhận lại clip thật.','creative','film','Lưu ảnh và prompt, tạo clip trong tài khoản Google Flow rồi nhập MP4 để tiếp tục hậu kỳ.',['Tên kịch bản','Ý tưởng','Prompt chuyển động','URL dự án Google Flow','Ghi chú lần thử'],'planning'),
('lipsync','Lip Sync','Chuẩn bị lời và hình đồng bộ.','creative','smile','Lưu chân dung, lời thoại và cấu hình dự án lip sync. Cần bổ sung adapter tạo video.',['Tên dự án','Lời thoại'],'external'),
('video-style','Phong cách video','Dấu ấn riêng trên mỗi khung hình.','creative','palette','Lưu màu nhấn, tỉ lệ và phong cách chữ cho dự án mới.',['Tên phong cách','Mô tả'],'style'),
('channels','Kênh & Lịch đăng','Một nơi để lên kế hoạch.','automation','calendar','Lưu kênh, chủ đề và lịch đăng thủ công; xuất lịch ICS.',['Tên kênh','Chủ đề','URL kênh'],'channel')]
a=[]
for id,title,headline,group,icon,desc,fields,engine in items:
 a.append(dict(id=id,title=title,headline=headline,group=group,icon=icon,description=desc,fields=fields,engine=engine))
Path('dist').mkdir(exist_ok=True)
Path('dist/catalog.json').write_text(json.dumps(a,ensure_ascii=False,indent=2),encoding='utf8')
