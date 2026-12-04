const translationLanguages = {auto:'Tự nhận diện', zh:'Tiếng Trung', en:'Tiếng Anh', ko:'Tiếng Hàn', ja:'Tiếng Nhật'};
const translationEngines = {ollama:'Ollama trên máy', openai:'OpenAI API', gemini:'Gemini API'};
function translationSelect(label, name, options, value) {
  return `<label class="field"><span>${label}</span><select name="${name}">${Object.entries(options).map(([key, text]) =>
    `<option value="${key}" ${value === key ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
}
function translationPage() {
  const previous = draft?.studio === 'translate' ? draft : null;
  const options = previous ? {...previous.fields,voice:previous.voice} : (prefs.translation || {});
  return `${heading('Âm thanh & hậu kỳ','Dịch video sang tiếng Việt','Chọn video, dịch lời thoại và xuất MP4 có phụ đề theo đúng mốc thời gian.')}
  <div class="editor-layout"><section class="panel"><form id="translate-form">
  <h3>${icon('film')} Video nguồn</h3>
  <label class="field"><span>Chọn tệp trên máy · MP4, MOV, WebM · tối đa 100 MB</span>
    <input name="file" type="file" accept=".mp4,.mov,.webm"></label>
  ${translationSelect('Hoặc dùng video trong thư viện','asset',Object.fromEntries([['','Chọn video đã tải'],...assets.filter(x=>x.kind==='video').map(x=>[x.id,esc(x.name)])]), previous?.video_id)}
  <div class="form-grid">${translationSelect('Ngôn ngữ gốc','language',translationLanguages,options.language || 'auto')}
  ${translationSelect('Lấy lời gốc từ','source_mode',{dialogue:'Phụ đề có sẵn hoặc giọng nói',ocr:'Chữ dính trên hình · OCR'},options.source_mode || 'dialogue')}
  ${translationSelect('Bộ dịch sang tiếng Việt','translator',translationEngines,options.translator || 'ollama')}
  ${voicePicker('Âm thanh đầu ra',options.voice || 'none','Chỉ phụ đề · giữ âm thanh gốc')}</div>
  <p class="help-note">Studio ghi nhớ lựa chọn cho video kế tiếp. Phụ đề tiếng Việt được gắn trực tiếp lên hình.</p>
  ${button(icon('play')+' Dịch sang tiếng Việt','start-translation','primary','type="button" '+(local?'':'disabled'))}
  <p class="muted" role="status" id="translation-status">${local?'':'Để dịch video, chạy start.bat trên máy Windows.'}</p></form></section>
  <aside class="panel"><h3>Bộ dịch và giọng đọc</h3><p>Chọn model và kết nối dịch vụ một lần trong <a href="#settings">Cài đặt</a>. Quản trị viên cài các thành phần nhận dạng trên máy chủ. Sau khi dịch, mở Hàng đợi để tải MP4 và phụ đề.</p><p class="help-note">Whisper nhận dạng trên máy. OCR cần Tesseract cùng gói ngôn ngữ nguồn và đọc chữ ở 40% dưới khung hình. Khi chọn Gemini hoặc OpenAI, Studio gửi lời thoại hoặc phụ đề dạng văn bản đến bộ dịch đã chọn. Giọng Edge và ElevenLabs cần Internet. Khi chọn ElevenLabs, lời Việt được gửi đến dịch vụ và sử dụng credit tài khoản.</p></aside></div>`;
}
actions['start-translation'] = async () => {
  if (!requireLocal()) return;
  const form = $('#translate-form');
  const {file, asset, language, source_mode, translator, voice} = form.elements;
  const selected = file.files[0];
  if (!selected && !asset.value) throw new Error('Chọn một tệp video hoặc video trong thư viện.');
  if (selected && selected.size > 100 * 1048576) throw new Error('Video vượt giới hạn 100 MB.');
  if (source_mode.value === 'ocr' && language.value === 'auto') throw new Error('Chọn ngôn ngữ cụ thể để OCR đọc đúng chữ trên hình.');
  if (translator.value === 'gemini' && !health.gemini_text) throw new Error('Lưu khóa và model văn bản trong Cài đặt → Gemini.');
  if (translator.value === 'openai' && !health.openai_text) throw new Error('Lưu khóa và model OpenAI trong Cài đặt.');
  if (voice.value.startsWith('elevenlabs:') && !health.elevenlabs) throw new Error('Lưu khóa ElevenLabs trong Cài đặt.');
  if (voice.value.startsWith('vi-VN-') && !health.edge_tts) throw new Error('Chạy setup-translation.bat hoặc chọn chỉ phụ đề.');
  const status = $('#translation-status');
  let source = assets.find(a => a.id === asset.value);
  if (selected) {
    status.textContent = 'Đang nhập video…';
    const body = new FormData();
    body.append('file', selected);
    source = await api('/assets','POST',body);
    assets.unshift(source);
    asset.add(new Option(source.name,source.id,true,true));
    file.value = '';
  }
  const fields = {language:language.value, source_mode:source_mode.value, translator:translator.value};
  prefs.translation = {...fields,voice:voice.value};
  persist();
  const sameSource = draft?.studio === 'translate' && (draft.video_id === source.id || draft.root_id);
  const project = {...(sameSource ? draft : makeDraft('translate')), title:source.name.slice(0,150),
    fields:{...(sameSource ? draft.fields : {}), ...fields}, voice:voice.value, video_id:source.id};
  status.textContent = 'Đang xếp hàng dịch…';
  try {
    draft = await api('/projects','POST',project);
    await api('/jobs','POST',{project_id:draft.id});
    await reloadData();
    navigate('queue');
  } finally {
    status.textContent = '';
  }
};
