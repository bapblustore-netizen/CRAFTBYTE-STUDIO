// Muse web preparation is independent of the optional Muse API adapters.
// Saving, templates and copying never submit a generation or provider job.
const MUSE_WEB_HOME = 'https://muse.ai/';
const MUSE_WEB_FIELDS = ['Tên ý tưởng','Prompt Muse','Lời thoại','Bối cảnh đời thường','URL dự án Muse','Ghi chú lần thử'];
let museWebUploading = '';
let museWebAudioPending = null;
const museWebAudioChecks = new Map();

function museWebUrl(value) {
  const raw = String(value || '');
  if (!raw) return MUSE_WEB_HOME;
  if (raw.length > 2048 || /[\s\u0000-\u001f\u007f\\]/.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname !== 'muse.ai' || url.username || url.password ||
        (url.port && url.port !== '443') || url.search || url.hash || /%0[0-9a-f]|%1[0-9a-f]|%7f|%5c/i.test(url.pathname)) return '';
    return url.href;
  } catch { return ''; }
}

function museWebAsset(id, kind) {
  const asset = assets.find(item => item.id === id && item.kind === kind);
  if (!asset || typeof asset.url !== 'string' || !/^\/media\/(?:assets\/[a-z0-9_.-]+|outputs\/[a-z0-9-]+\/[a-z0-9_.-]+)$/i.test(asset.url)) return null;
  if (kind === 'video' && (!/\.mp4$/i.test(asset.url) || !/\.mp4$/i.test(asset.file || asset.url))) return null;
  return asset;
}

function museWebOptions(kind, selected) {
  const choices = assets.filter(item => museWebAsset(item.id, kind));
  return '<option value="">Chưa chọn</option>' + (selected && !choices.some(item => item.id === selected) ?
    '<option selected value="' + esc(selected) + '">Tệp không còn trong thư viện · chọn lại</option>' : '') +
    choices.map(item => '<option value="' + esc(item.id) + '" ' + (item.id === selected ? 'selected' : '') + '>' + esc(item.name) + '</option>').join('');
}

function museWebSourceLink(value, label, affiliate=false) {
  const raw = String(value || '');
  if (!raw) return '';
  let safe = false;
  try { const url = new URL(raw); safe = url.protocol === 'https:' && !url.username && !url.password && !/[\s\u0000-\u001f\\]/.test(raw); } catch {}
  return '<p class="flow-source-link"><strong>' + esc(label) + '</strong><br>' + (safe ?
    '<a href="' + esc(raw) + '" target="_blank" rel="noopener' + (affiliate ? ' sponsored' : '') + '">' + esc(raw) + '</a>' : esc(raw)) + '</p>';
}

function museWebPrepareDraft() {
  if (!draft || draft.studio !== 'muse') {
    // Compatibility with the existing linked-step handoff; no source is saved
    // or replaced here, and a previous Flow MP4 is not a new Muse result.
    const source = typeof museSource === 'string' ? projects.find(item => item.id === museSource) : null;
    const next = makeDraft('muse');
    if (source) {
      next.root_id = source.root_id || source.id;
      next.title = source.title;
      for (const key of ['brand','accent','style','ratio','image_id','scenes','product_data'])
        if (source[key] !== undefined) next[key] = structuredClone(source[key]);
      for (const key of ['URL nguồn','Link sản phẩm','Link affiliate'])
        if (source.fields?.[key]) next.fields[key] = source.fields[key];
      next.fields[MUSE_WEB_FIELDS[0]] = source.title;
      next.video_id = '';
      if (typeof museSource === 'string') museSource = '';
    }
    draft = next;
  }
  draft.fields ||= {};
  // These old fields remain in the project; migration is additive and local.
  draft.fields[MUSE_WEB_FIELDS[0]] ||= draft.fields['Tên video'] || draft.title || '';
  return draft;
}

function museWebPrompt(project) {
  const values = project.fields || {};
  const instructions = (values[MUSE_WEB_FIELDS[1]] || '').trim();
  if (!instructions) return '';
  const dialogue = (values[MUSE_WEB_FIELDS[2]] || '').trim();
  return [instructions,
    'BỐI CẢNH ĐÃ DUYỆT:\n' + ((values[MUSE_WEB_FIELDS[3]] || '').trim() || 'Một góc sinh hoạt gia đình gọn gàng, ánh sáng tự nhiên, phù hợp sản phẩm thật trong ảnh.'),
    'LỜI THOẠI TIẾNG VIỆT NGUYÊN VĂN:\n' + (dialogue ? JSON.stringify(dialogue) + '\nChỉ đọc đúng câu trên; không thêm lời hoặc lời khẳng định khác.' : 'Không có lời thoại được cung cấp. Chỉ yêu cầu tiếng môi trường và tiếng hành động; không tự viết lời đọc.'),
    'ĐẦU RA MONG MUỐN:\nMP4 chuyển động thật, bố cục ' + project.ratio + '. Chọn thời lượng và công cụ đang được tài khoản cho phép. Yêu cầu âm thanh gốc đồng bộ; nếu không hỗ trợ, báo rõ trước khi tạo. Không hứa đã có âm thanh khi chưa kiểm tra tệp.'
  ].join('\n\n');
}

function museWebTemplate(project, kind) {
  const pet = kind === 'pet';
  return [
    'KIỂM TRA KHẢ NĂNG TRƯỚC KHI TẠO: Xác nhận công cụ hiện có của tài khoản có thể xuất video chuyển động và âm thanh gốc. Chỉ dùng quyền miễn phí đang có; không tự nâng gói, mua credit hoặc gọi dịch vụ trả phí. Hạn mức token không chứng minh quyền tạo video. Nếu không hỗ trợ, dừng và nói rõ phần chưa làm được.',
    'MỤC TIÊU: Một quảng cáo sản phẩm trong bối cảnh đời sống, tự nhiên và gần gũi. Một cảnh quay liên tục với hành động thật; không slideshow, không chỉ pan/zoom ảnh tĩnh.',
    'SẢN PHẨM: Dùng ảnh thật đính kèm làm tham chiếu. Giữ nguyên hình dáng, tỷ lệ, màu sắc, bao bì, nhãn và thương hiệu. Giữ đúng số lượng sản phẩm đã được xác định trong ảnh tham chiếu, không tự đoán là một bộ hoặc nhân đôi. Nếu ảnh là collage hoặc có nhiều sản phẩm khác nhau, yêu cầu chọn một sản phẩm chính trước khi tạo. Không tự sửa chữ trên bao bì.',
    'HÀNH ĐỘNG: ' + (pet ? 'Một bàn tay đặt bao bì sản phẩm nhẹ nhàng cạnh bát sạch rồi rời khung hình. Giữ bao bì nguyên vẹn; không tự thêm cảnh cho ăn, khẳng định dinh dưỡng hoặc công dụng sức khỏe.' : 'Một bàn tay đặt sản phẩm nhẹ nhàng lên bề mặt sinh hoạt phù hợp rồi rời khung hình. Chỉ thể hiện hành động đặt và quan sát; không tự minh họa tính năng chưa được xác minh.'),
    'MÁY QUAY: Cảnh quay liên tục, máy quay tiến chậm và dịch nhẹ sang bên tạo thay đổi phối cảnh thật. Sản phẩm giữ hình dạng ổn định, nhìn rõ trong ánh sáng tự nhiên mềm. Không cắt cảnh hoặc chuyển sang ảnh tĩnh.',
    'ÂM THANH GỐC: Yêu cầu tiếng phòng và tiếng tiếp xúc vật liệu khớp hành động, nhẹ hơn giọng nói. Nếu có lời thoại ở mục được duyệt bên dưới, yêu cầu một giọng đọc tiếng Việt tự nhiên, rõ chữ, đọc nguyên văn. Không nhạc nền hoặc lời phát sinh. Đây là yêu cầu cần kiểm tra trên MP4 trả về, không phải xác nhận tính năng tài khoản.',
    'GIỚI HẠN NỘI DUNG: Không bịa trải nghiệm sử dụng, giá, giảm giá, thành tích, chứng nhận hoặc lợi ích sản phẩm. Không chèn URL, bảng giá hay chữ quảng cáo lên khung hình. Link sản phẩm/affiliate được giữ riêng trong caption Studio.'
  ].join('\n\n');
}

function museWebImage(project) {
  const image = museWebAsset(project.image_id, 'image');
  return image ? '<figure class="flow-reference"><img src="' + esc(image.url) + '" alt="Ảnh sản phẩm ' + esc(image.name) + '"><figcaption>' + esc(image.name) + '</figcaption></figure><a class="btn small" href="' + esc(image.url) + '" download>Tải ảnh tham chiếu</a>' :
    '<p class="notice">Chọn ảnh sản phẩm thật trước khi gửi sang Muse. Nếu là ảnh ghép nhiều sản phẩm, xác định một sản phẩm chính; Studio không tự suy đoán số lượng.</p>';
}

function museWebAudioKey(asset) { return [asset.id,asset.url,asset.size ?? '',asset.duration ?? ''].join('|'); }

function museWebAudioPanel(asset) {
  let html = '<p class="help-note">' + (asset.has_audio === true ? 'MP4 có track âm thanh; cần nghe lại để kiểm tra nội dung.' : asset.has_audio === false ? 'MP4 không có track âm thanh. Clip vẫn được giữ; có thể ghép bản thu đã có trong Lồng tiếng video.' : 'Chưa xác minh track âm thanh. Lưu MP4 đã chọn để cập nhật thông tin.') + '</p>';
  const cached = museWebAudioChecks.get(asset.id);
  const result = cached?.key === museWebAudioKey(asset) ? cached.result : null;
  const busy = museWebAudioPending?.assetId === asset.id;
  html += '<div class="buttons">' + button(busy ? 'Đang kiểm tra…' : result ? 'Kiểm tra âm thanh lại' : 'Kiểm tra âm thanh', 'muse-web-audio', 'small', 'type="button" ' + (museWebAudioPending ? 'disabled' : '')) + '</div>';
  if (museWebAudioPending) html += '<p role="status">' + (busy ? 'Đang đo âm lượng và khoảng lặng, tối đa 30 giây xử lý.' : 'Đang kiểm tra một tệp khác; chờ hoàn tất.') + '</p>';
  else if (cached?.key === museWebAudioKey(asset) && cached.error) html += '<p class="notice" role="status">' + esc(cached.error) + '</p>';
  else if (result) {
    const label = {signal:'Phát hiện tín hiệu âm thanh',silence:'Âm thanh dưới ngưỡng đo',no_audio:'Không có track âm thanh',unknown:'Chưa xác định được âm thanh'}[result.status];
    html += '<p role="status"><strong>' + label + '</strong></p>';
    if (['signal','silence'].includes(result.status)) {
      const db = number => number === null ? 'chưa có số đo' : number.toFixed(1) + ' dBFS';
      html += '<p>Trung bình: ' + db(result.mean_dbfs) + ' · Đỉnh: ' + db(result.peak_dbfs) + '<br>Khoảng lặng: ' + result.silence_seconds.toFixed(2) + ' giây (' + (result.silence_fraction*100).toFixed(1) + '%), ngưỡng ' + result.threshold_dbfs.toFixed(0) + ' dBFS.<br>Đã đo ' + result.analyzed_seconds.toFixed(2) + ' giây của track đầu tiên; clip dài ' + result.source_duration.toFixed(2) + ' giây.' + (result.complete ? '' : ' <strong>Chưa kiểm tra toàn bộ clip.</strong>') + '</p>';
    }
    html += '<p class="help-note">' + esc(result.note) + '</p><p class="muted">Kiểm tra lúc ' + esc(new Date(result.checked_at).toLocaleString('vi-VN')) + '.</p>';
  }
  return html + '<p class="help-note">Đo cục bộ bằng FFmpeg, tối đa 60 giây đầu. Có tín hiệu không xác nhận có lời nói, tiếng Việt hoặc chất lượng nghe. Không tự chép lời hay gọi provider.</p>';
}

function museWebVideo(project) {
  const asset = museWebAsset(project.video_id, 'video');
  if (!asset) return '<p class="notice">' + (project.video_id ? 'MP4 đã chọn không còn trong thư viện. Chọn lại tệp.' : 'Chưa nhập MP4. Bản nháp và prompt chưa phải video hoàn tất.') + '</p>';
  const stored = projects.find(item => item.id === project.id)?.video_id === asset.id;
  return '<p class="pill">' + (stored ? 'Đã gắn MP4 vào dự án' : 'MP4 đã chọn · chưa lưu') + '</p><video class="flow-video-preview" controls preload="metadata" src="' + esc(asset.url) + '" aria-label="Nghe và xem ' + esc(asset.name) + '"></video><p>' + esc(asset.name) + '</p><div id="muse-web-audio-result" aria-live="polite">' + museWebAudioPanel(asset) + '</div><a class="btn small" href="' + esc(asset.url) + '" download>Tải MP4 đã nhập</a>';
}

window.museWorkflowPage = function museWorkflowPage() {
  const project = museWebPrepareDraft(), values = project.fields;
  const busy = museWebUploading === project.id, url = museWebUrl(values[MUSE_WEB_FIELDS[4]]);
  const legacy = ['Tên video','Ý tưởng hình ảnh','Ý tưởng'].filter(key => values[key]);
  return `${heading('MUSE WEB','Sản phẩm trong đời sống. Video chuyển động thật.','Chuẩn bị ảnh, bối cảnh và lời thoại; nhận MP4 từ phiên Muse web của bạn.')}
    <p class="notice">Quyền tạo video và âm thanh trên muse.ai đang cần xác minh. Gói Free và số token hiển thị không chứng minh video được miễn phí. Studio lưu ý tưởng; việc tạo diễn ra trong Muse và chưa được đồng bộ qua API.</p>
    <form id="studio-form" data-studio="muse" data-project="${esc(project.id)}">
      <div class="editor-layout"><section class="panel">
        <h3>1. Soạn ý tưởng quảng cáo đời thường</h3><div class="form-grid">
          <label class="field full"><span>Tên ý tưởng</span><input name="f0" maxlength="150" required value="${esc(values[MUSE_WEB_FIELDS[0]])}"></label>
          <label class="field"><span>Khung hình dự kiến</span><select name="ratio">${['9:16','16:9','1:1'].map(ratio => `<option ${project.ratio===ratio?'selected':''}>${ratio}</option>`).join('')}</select></label>
          <label class="field"><span>Ảnh sản phẩm thật</span><select name="image_id">${museWebOptions('image',project.image_id)}</select></label>
          <label class="field full"><span>Bối cảnh đời thường</span><textarea name="f3" rows="3" maxlength="20000">${esc(values[MUSE_WEB_FIELDS[3]] || '')}</textarea></label>
          <label class="field full"><span>Lời thoại tiếng Việt · đọc nguyên văn nếu Muse hỗ trợ</span><textarea name="f2" rows="3" maxlength="20000" placeholder="Câu ngắn đã duyệt; để trống nếu chỉ cần âm thanh môi trường.">${esc(values[MUSE_WEB_FIELDS[2]] || '')}</textarea></label>
          <label class="field full"><span>Prompt Muse · chỉ dẫn hình ảnh và âm thanh</span><textarea name="f1" rows="12" maxlength="20000">${esc(values[MUSE_WEB_FIELDS[1]] || '')}</textarea></label>
        </div><div class="buttons">${button('Mẫu đồ gia dụng','muse-web-home-template','small','type="button"')}${button('Mẫu chó mèo','muse-web-pet-template','small','type="button"')}${button('Tải ảnh lên Studio','upload','small','type="button"')}</div>
        <p class="help-note">Mẫu mặc định một cảnh quay liên tục, với âm thanh môi trường và lời thoại được yêu cầu rõ. Bạn có thể soạn storyboard trong prompt; khả năng tạo và ghép cảnh vẫn cần kiểm tra trong Muse. Mẫu không tự ghi đè prompt đang có.</p>
        <details class="flow-legacy"><summary>Xem prompt đầy đủ để gửi</summary><label class="field"><span>Gồm chỉ dẫn, bối cảnh và lời thoại mới nhất</span><textarea id="muse-web-brief" readonly rows="12">${esc(museWebPrompt(project))}</textarea></label></details>
        <div class="buttons flow-save-actions">${button('Lưu ý tưởng','muse-web-save','primary','type="button"')}${button('Sao chép prompt đầy đủ','muse-web-copy','small','type="button"')}${button('Xuất JSON','muse-web-export','small','type="button"')}</div>
        ${legacy.length || project.scenes?.length ? '<details class="flow-legacy"><summary>Nội dung đã lưu trước đây</summary>' + legacy.map(key => '<p><strong>'+esc(key)+'</strong><br>'+esc(values[key])+'</p>').join('') + (project.scenes || []).map(scene => '<p><strong>'+esc(scene.title)+'</strong><br>'+esc(scene.text)+'</p>').join('') + '<p class="help-note">Nội dung này được giữ nguyên để tham khảo, không xác nhận đã có clip mới.</p></details>' : ''}
      </section><aside class="panel"><h3>2. Làm việc trong Muse web</h3><div id="muse-web-image">${museWebImage(project)}</div>
        <label class="field"><span>URL dự án Muse</span><input name="f4" type="url" maxlength="2048" value="${esc(values[MUSE_WEB_FIELDS[4]] || '')}" placeholder="https://muse.ai/"></label>
        <a id="muse-web-open" class="btn" ${url ? 'href="'+esc(url)+'"' : 'aria-disabled="true" tabindex="-1"'} target="_blank" rel="noopener">Mở Muse web</a><p id="muse-web-url-error" class="help-note" role="status">${url ? '' : 'Dùng HTTPS trên muse.ai, không tham số, fragment hoặc thông tin đăng nhập.'}</p>
        <p class="help-note">Dán prompt và đính kèm ảnh thật. Kiểm tra quyền tạo video có âm thanh trước khi chạy; không tự nâng gói hoặc mua thêm. Nếu Muse chỉ hỗ trợ phần khác, ghi lại kết quả tại đây.</p>
        <label class="field"><span>Ghi chú lần thử</span><textarea name="f5" rows="5" maxlength="20000">${esc(values[MUSE_WEB_FIELDS[5]] || '')}</textarea></label>
        ${museWebSourceLink(values['Link sản phẩm'] || values['URL nguồn'],'Link sản phẩm đã lưu')}${museWebSourceLink(values['Link affiliate'],'Link affiliate đã lưu',true)}
      </aside></div>
      <section class="panel flow-return-panel"><h3>3. Nhận MP4, nghe kiểm tra và tiếp tục</h3><p class="muted">Nhập tệp thực tế sau khi Muse tạo xong. Không tạo lại clip bằng slideshow tại bước này.</p><div class="form-grid">
        <label class="field"><span>MP4 từ máy · tối đa 100 MB, 60 phút</span><input id="muse-web-file" type="file" accept=".mp4,video/mp4" ${busy?'disabled':''}></label>
        <label class="field"><span>Hoặc chọn MP4 đã có</span><select name="video_id" ${busy?'disabled':''}>${museWebOptions('video',project.video_id)}</select></label></div>
        <div class="buttons">${button('Nhập và gắn MP4','muse-web-import','primary','type="button" '+(busy?'disabled':''))}${button('Lưu MP4 đã chọn','muse-web-save','small','type="button"')}${button('Mở Cắt video','muse-web-clip','small','type="button"')}${button('Mở Lồng tiếng video','muse-web-dubbing','small','type="button"')}${button('Soạn bài đa kênh','muse-web-publication','small','type="button"')}</div>
        <p id="muse-web-return-status" class="help-note" role="status">${busy?'Đang tải MP4…':''}</p><div id="muse-web-video">${museWebVideo(project)}</div>
        <p class="help-note">Cắt video giữ chuyển động và track âm thanh có sẵn. Lồng tiếng dùng bản thu bạn chọn. Các bước giữ liên kết sản phẩm; mở soạn bài chưa đăng nội dung.</p>
      </section>
    </form>
    ${typeof projectSteps === 'function' ? projectSteps(project) : ''}
    <details class="panel"><summary>Tích hợp API Muse đã có · lựa chọn riêng</summary><p class="notice">Phần dưới dùng useapi/muse2api đã cấu hình, không dùng phiên đăng nhập muse.ai. Dịch vụ có thể có phí hoặc hạn mức riêng. Chỉ mở và gửi khi bạn chủ động chọn luồng này.</p>${typeof museApiPage === 'function' ? museApiPage() : '<p>Chưa tải giao diện API.</p>'}</details>`;
};

function museWebCurrent() {
  const form = document.getElementById('studio-form');
  if (draft?.studio !== 'muse' || form?.dataset.studio !== 'muse' || form.dataset.project !== draft.id) throw new Error('Mở đúng ý tưởng Muse trước.');
  syncDraft();
  return draft;
}

function museWebValidate(project, requireVideo=false, skipVideo=false) {
  if (!(project.fields[MUSE_WEB_FIELDS[0]] || '').trim()) throw new Error('Đặt tên ý tưởng trước khi lưu.');
  if (!museWebUrl(project.fields[MUSE_WEB_FIELDS[4]])) throw new Error('URL cần là HTTPS trên muse.ai, không tham số, fragment hoặc thông tin đăng nhập.');
  if (project.image_id && !museWebAsset(project.image_id,'image')) throw new Error('Chọn lại ảnh sản phẩm còn trong thư viện.');
  if (!skipVideo && ((requireVideo && !project.video_id) || (project.video_id && !museWebAsset(project.video_id,'video')))) throw new Error('Chọn MP4 còn trong thư viện trước khi tiếp tục.');
}

async function museWebRefreshAsset(project) {
  if (!local || !project.video_id) return;
  assets = assets.map(asset => asset.id === project.video_id ? {...asset,ai_generated:true} : asset);
  try {
    const list = await api('/assets');
    const attached = Array.isArray(list) && list.find(asset => asset.id === project.video_id && asset.kind === 'video');
    if (!attached) throw new Error();
    assets = assets.map(asset => asset.id === attached.id ? attached : asset);
  } catch { toast('Dự án đã lưu. Chưa cập nhật được metadata MP4; mở lại thư viện để kiểm tra thông tin âm thanh.'); }
}

async function museWebSave(silent=false) {
  if (museWebUploading) throw new Error('Chờ MP4 đang tải hoàn tất trước khi lưu tiếp. Nội dung đang soạn vẫn được giữ.');
  const project = museWebCurrent();
  museWebValidate(project);
  const saved = await saveDraft(silent);
  await museWebRefreshAsset(saved);
  return saved;
}

function museWebActive(projectId) {
  const form = document.getElementById('studio-form');
  return draft?.studio === 'muse' && draft.id === projectId && form?.dataset.studio === 'muse' && form.dataset.project === projectId;
}

async function museWebImport() {
  if (!requireLocal()) return;
  if (museWebUploading) return;
  const project = museWebCurrent();
  museWebValidate(project,false,true);
  const input = document.getElementById('muse-web-file'), file = input?.files?.[0];
  if (!file || !/\.mp4$/i.test(file.name) || !file.size || file.size > 100*1048576) throw new Error('Chọn MP4 hợp lệ, tối đa 100 MB.');
  const projectId = project.id, select = document.querySelector('#studio-form [name="video_id"]');
  const status = document.getElementById('muse-web-return-status');
  let uploaded = false, attached = false;
  museWebUploading = projectId;
  input.disabled = true;
  if (select) select.disabled = true;
  if (status) status.textContent = 'Đang tải và kiểm tra MP4…';
  try {
    const body = new FormData(); body.append('file',file);
    const asset = await api('/assets','POST',body);
    if (!asset || typeof asset.id !== 'string') throw new Error('Máy chủ chưa xác nhận tệp tải lên.');
    assets = [asset,...assets.filter(item => item.id !== asset.id)];
    if (!museWebAsset(asset.id,'video')) throw new Error('Máy chủ chưa trả MP4 hợp lệ. Kiểm tra tệp trong thư viện.');
    uploaded = true;
    if (!museWebActive(projectId)) { toast('MP4 đã vào thư viện. Mở lại ý tưởng Muse ban đầu để chọn và gắn tệp.'); return; }
    syncDraft();
    const candidate = structuredClone(draft); candidate.video_id = asset.id;
    const saved = await api('/projects','POST',candidate);
    if (saved?.id !== projectId || saved.studio !== 'muse' || saved.video_id !== asset.id) throw new Error('Máy chủ chưa xác nhận MP4 gắn đúng dự án.');
    attached = true;
    const index = projects.findIndex(item => item.id === saved.id);
    if (index < 0) projects.unshift(structuredClone(saved)); else projects[index] = structuredClone(saved);
    await museWebRefreshAsset(saved);
    let newerEdits = false;
    if (museWebActive(projectId)) {
      syncDraft();
      newerEdits = draftSignature({...draft,video_id:asset.id}) !== draftSignature(candidate);
      draft = newerEdits ? {...draft,video_id:asset.id,revision:saved.revision} : saved;
      await render();
    }
    persist(); sidebar();
    toast(newerEdits ? 'Đã gắn MP4. Những chỉnh sửa vừa nhập vẫn được giữ và cần lưu thêm.' : 'Đã nhập MP4 và gắn vào ý tưởng Muse.');
  } catch (error) {
    if (uploaded && !attached) {
      const activeSelect = document.querySelector('#studio-form [name="video_id"]');
      if (museWebActive(projectId) && activeSelect) activeSelect.innerHTML = museWebOptions('video',draft.video_id);
      throw new Error('MP4 đã vào thư viện nhưng chưa xác nhận gắn vào ý tưởng. Đọc lại dự án nếu có xung đột rồi chọn tệp đã tải. ' + (error.message || ''));
    }
    throw error;
  } finally {
    museWebUploading = '';
    input.disabled = false; input.value = '';
    if (select) select.disabled = false;
    if (status) status.textContent = '';
    if (museWebActive(projectId)) {
      const fileInput = document.getElementById('muse-web-file'); if (fileInput) fileInput.disabled = false;
      const activeSelect = document.querySelector('#studio-form [name="video_id"]'); if (activeSelect) activeSelect.disabled = false;
      const activeStatus = document.getElementById('muse-web-return-status'); if (activeStatus) activeStatus.textContent = '';
      const activeButton = document.querySelector('[data-action="muse-web-import"]'); if (activeButton) activeButton.disabled = false;
    }
  }
}

function museWebAudioResult(result, assetId) {
  const number = (value,min,max,nullable=false) => (nullable && value === null) || (typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max);
  if (!result || result.asset_id !== assetId || !['signal','silence','no_audio','unknown'].includes(result.status) ||
      ![true,false,null].includes(result.has_audio) || typeof result.complete !== 'boolean' ||
      !number(result.mean_dbfs,-300,0,true) || !number(result.peak_dbfs,-300,0,true) ||
      !number(result.silence_seconds,0,60,true) || !number(result.silence_fraction,0,1,true) ||
      !number(result.analyzed_seconds,0,60.001) || !number(result.source_duration,0,3600,true) ||
      !number(result.threshold_dbfs,-120,0) || typeof result.note !== 'string' || result.note.length > 2000 ||
      typeof result.checked_at !== 'string' || !Number.isFinite(Date.parse(result.checked_at)) ||
      (result.status === 'no_audio' && result.has_audio !== false) ||
      (['signal','silence'].includes(result.status) && (result.has_audio !== true || !result.source_duration || !result.analyzed_seconds || result.silence_seconds === null || result.silence_fraction === null))) throw new Error('Kết quả âm thanh chưa hợp lệ.');
  return result;
}

function museWebRefreshAudio(projectId, assetId) {
  if (!museWebActive(projectId) || draft.video_id !== assetId) return;
  const asset = museWebAsset(assetId,'video'), panel = document.getElementById('muse-web-audio-result');
  if (asset && panel) panel.innerHTML = museWebAudioPanel(asset);
}

async function museWebAudio() {
  if (!requireLocal() || museWebAudioPending) return;
  const project = museWebCurrent(), asset = museWebAsset(project.video_id,'video');
  if (!asset) throw new Error('Chọn MP4 trước khi kiểm tra âm thanh.');
  const request = {projectId:project.id,assetId:asset.id,key:museWebAudioKey(asset)};
  const state = {key:request.key,result:null,error:''};
  museWebAudioPending = request; museWebAudioChecks.set(asset.id,state);
  museWebRefreshAudio(request.projectId,asset.id);
  try {
    const result = museWebAudioResult(await api('/assets/'+encodeURIComponent(asset.id)+'/audio-check','POST'),asset.id);
    const currentAsset = museWebAsset(asset.id,'video');
    if (currentAsset && museWebAudioKey(currentAsset) === request.key) {
      state.result = result;
      if (typeof result.has_audio === 'boolean') currentAsset.has_audio = result.has_audio;
    }
  } catch { state.error = 'Chưa nhận được kết quả kiểm tra âm thanh. Tệp vẫn được giữ; bạn có thể nghe thử hoặc kiểm tra lại.'; }
  finally {
    if (museWebAudioPending === request) museWebAudioPending = null;
    if (draft?.studio === 'muse') museWebRefreshAudio(draft.id,draft.video_id);
  }
}

function museWebFill(kind) {
  const project = museWebCurrent();
  if ((project.fields[MUSE_WEB_FIELDS[1]] || '').trim()) throw new Error('Prompt đang có nội dung. Chỉnh trực tiếp hoặc xóa phần prompt trước khi điền mẫu.');
  project.fields[MUSE_WEB_FIELDS[1]] = museWebTemplate(project,kind);
  project.fields[MUSE_WEB_FIELDS[2]] ||= 'Bạn muốn xem kỹ sản phẩm? Mình để đường dẫn ở phần mô tả.';
  project.fields[MUSE_WEB_FIELDS[3]] ||= kind === 'pet' ? 'Góc chăm sóc chó mèo trong nhà, nền gọn, bát sạch và ánh sáng tự nhiên. Giữ bao bì sản phẩm nguyên vẹn.' : 'Góc sinh hoạt gia đình gọn gàng, bề mặt phù hợp với sản phẩm trong ảnh, ánh sáng cửa sổ mềm và cảm giác đời thường.';
  for (const index of [1,2,3]) { const input = document.querySelector('#studio-form [name="f'+index+'"]'); if (input) input.value = project.fields[MUSE_WEB_FIELDS[index]]; }
  const preview = document.getElementById('muse-web-brief'); if (preview) preview.value = museWebPrompt(project);
  toast('Đã điền mẫu. Kiểm tra bối cảnh, lời thoại và ảnh thật trước khi gửi sang Muse.');
}

Object.assign(actions, {
  'muse-web-home-template': () => museWebFill('home'),
  'muse-web-pet-template': () => museWebFill('pet'),
  'muse-web-save': async () => { await museWebSave(); await render(); },
  'muse-web-copy': async () => { const prompt = museWebPrompt(museWebCurrent()); if (!prompt) throw new Error('Soạn prompt hoặc chọn mẫu trước khi sao chép.'); await navigator.clipboard.writeText(prompt); toast('Đã sao chép prompt đầy đủ, gồm bối cảnh và lời thoại mới nhất.'); },
  'muse-web-export': async () => { const project = await museWebSave(true); download('craftbyte-muse-project.json',JSON.stringify({format:'craftbyte-project-v1',project},null,2)); },
  'muse-web-import': museWebImport,
  'muse-web-audio': museWebAudio,
  'muse-web-clip': async () => { museWebValidate(museWebCurrent(),true); await openLinkedStep('clip',''); },
  'muse-web-dubbing': async () => { museWebValidate(museWebCurrent(),true); await openLinkedStep('dubbing',''); },
  'muse-web-publication': async () => {
    const project = museWebCurrent(); museWebValidate(project,true);
    const projectId = project.id, saved = await museWebSave(true);
    if (!museWebActive(projectId)) { toast('Ý tưởng đã lưu. Mở lại dự án để tiếp tục soạn bài từ MP4.'); return; }
    syncDraft();
    if (draftSignature(draft) !== draftSignature(saved)) { toast('Nội dung vừa chỉnh vẫn được giữ. Lưu các thay đổi trước khi tiếp tục soạn bài.'); return; }
    actions['open-video-publication']({dataset:{videoSource:'asset/'+saved.video_id}});
  }
});

document.addEventListener('input', event => {
  const form = event.target.closest?.('#studio-form');
  if (form?.dataset.studio !== 'muse' || !museWebActive(form.dataset.project)) return;
  if (event.target.name === 'f4') {
    const url = museWebUrl(event.target.value), link = document.getElementById('muse-web-open'), error = document.getElementById('muse-web-url-error');
    if (link) { if (url) { link.href=url;link.removeAttribute('aria-disabled');link.removeAttribute('tabindex'); } else { link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.setAttribute('tabindex','-1'); } }
    if (error) error.textContent = url ? '' : 'Dùng HTTPS trên muse.ai, không tham số, fragment hoặc thông tin đăng nhập.';
  }
  if (['f1','f2','f3'].includes(event.target.name)) { syncDraft(); const preview=document.getElementById('muse-web-brief'); if (preview) preview.value=museWebPrompt(draft); }
});

document.addEventListener('change', event => {
  const form = event.target.closest?.('#studio-form');
  if (form?.dataset.studio !== 'muse' || !museWebActive(form.dataset.project) || !['image_id','video_id','ratio'].includes(event.target.name)) return;
  syncDraft();
  const image=document.getElementById('muse-web-image'), video=document.getElementById('muse-web-video'), preview=document.getElementById('muse-web-brief');
  if (event.target.name==='image_id' && image) image.innerHTML=museWebImage(draft);
  if (event.target.name==='video_id' && video) video.innerHTML=museWebVideo(draft);
  if (preview) preview.value=museWebPrompt(draft);
});
