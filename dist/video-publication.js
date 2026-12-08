let publicationTimer;
let selectedPublicationSource;
const publicationMode = () => current === 'video-short' ? 'short' : 'long';

function sendFinishedVideo(source, id) {
  return button('Đăng đa kênh','open-video-publication','small','data-video-source="'+source+'/'+esc(id)+'"');
}

actions['open-video-publication'] = b => {
  selectedPublicationSource = b.dataset.videoSource;
  navigate('video-short');
};

function videoChannelLabels(mode) {
  const short = mode === 'short';
  const labels = {
    facebook: short ? 'Facebook Page · Reel' : 'Facebook Page · video dài',
    youtube: short ? 'YouTube Shorts' : 'YouTube · video dài',
    tiktok: 'TikTok · hoàn tất trong hộp thư',
    zalo: 'Zalo OA · bài video'
  };
  if (short) labels.zalo_creator = 'Zalo Video · đăng qua Creator Center';
  return labels;
}

function videoSources() {
  const done = rows => rows.filter(j => j.status === 'done' && j.output?.toLowerCase().endsWith('.mp4'));
  return [
    ...done(jobs).filter(j => j.kind === 'video').map(j => ({...j,key:'local/'+j.id, title:j.title, url:j.output})),
    ...done(integrationState.muse_jobs).map(j => ({...j,key:'muse/'+j.id, title:j.title, url:j.output,ai_generated:true})),
    ...assets.filter(a => a.kind === 'video' && a.url?.toLowerCase().endsWith('.mp4'))
      .map(a => ({...a,key:'asset/'+a.id, title:a.title||a.name, url:a.url}))
  ];
}

function publicationCaptionLimit(form) {
  const selected = Array.from(form.querySelectorAll('[name="targets"]')).filter(input=>input.checked).map(input=>input.value);
  return Math.min(5000,...selected.map(channel=>channel==='zalo'?300:channel==='facebook'&&publicationMode()==='short'?2200:5000));
}

function updatePublicationCaption(form, sourceChanged=false) {
  const video = videoSources().find(item=>item.key===form.elements.video.value);
  const field = form.elements.caption, limit = publicationCaptionLimit(form);
  const useDefault = sourceChanged || !field.value || field.value===form.dataset.defaultCaption;
  field.maxLength = limit;
  field.setCustomValidity('');
  const hint = form.querySelector('[data-caption-help]');
  if(hint)hint.textContent='Tối đa '+limit+' ký tự cho các kênh đang chọn. Nội dung đi kèm video giữ nguyên liên kết và ghi chú tiếp thị; bạn có thể chỉnh trước khi gửi.';
  if(video && useDefault){
    if(sourceChanged)field.value='';
    try{
      field.value=fitPublicationCaption(video,limit);
      form.dataset.defaultCaption=field.value;
    }catch(error){field.setCustomValidity(error.message);throw error;}
  }
}

function sourceOptions() {
  return '<option value="">Chọn một MP4</option>'+videoSources().map(v =>
    '<option value="'+esc(v.key)+'">'+esc(v.title)+' · '+esc(v.key.slice(-8))+'</option>').join('');
}

function videoPublicationPage() {
  const short = publicationMode() === 'short';
  const tabs = '<nav class="buttons" aria-label="Định dạng video">'+
    ['short','long'].map(mode => '<a class="btn '+(publicationMode()===mode?'primary':'')+'" '+
      (publicationMode()===mode?'aria-current="page" ':'')+'href="#video-'+mode+'">'+
      (mode==='short'?'Reels / Shorts':'Video dài')+'</a>').join('')+'</nav>';
  const header = heading('Phân phối','Đăng video đa kênh','Gửi cùng một thành phẩm đến các kênh bạn chọn và theo dõi kết quả từng nơi.');
  if (!local) return header+tabs+'<p class="notice">Mở Studio đã kết nối máy chủ để gửi video.</p>';
  const choices = Object.entries(videoChannelLabels(publicationMode())).map(([key,label]) =>
    '<label class="check-row"><input type="checkbox" name="targets" value="'+key+'">'+esc(label)+' <small data-channel-ready="'+key+'"></small></label>').join('');
  return header+tabs+'<section class="panel"><h2>'+(short?'Reels / Shorts':'Video dài')+'</h2>'+
    '<form id="video-publication"><div class="form-grid"><label class="field"><span>Video trong Studio</span>'+
    '<select name="video" required>'+sourceOptions()+'</select></label><label class="field"><span>Hoặc tải MP4 từ máy (tối đa 100 MB, 60 phút)</span>'+
    '<input type="file" id="publication-upload" accept=".mp4,video/mp4"></label></div>'+
    '<video controls preload="metadata" id="publication-preview" style="max-width:100%;max-height:300px" hidden></video>'+
    '<label class="field"><span>Tiêu đề</span><input name="title" maxlength="100" required></label>'+
    '<label class="field"><span>Mô tả / caption</span><textarea name="caption" maxlength="5000"></textarea></label><p class="help-note" data-caption-help></p>'+
    '<h3>Kênh nhận</h3>'+choices+'<p><a href="#settings">Cài đặt kết nối kênh</a></p>'+
    '<label class="field" data-youtube-visibility hidden><span>Hiển thị trên YouTube</span><select name="visibility">'+
    '<option value="private">Riêng tư</option><option value="unlisted">Không công khai</option><option value="public">Công khai</option></select></label>'+
    '<label class="check-row"><input name="ai_generated" type="checkbox">Video có nội dung chân thực được tạo hoặc chỉnh sửa bằng AI</label>'+
    '<p class="help-note">'+(short?'YouTube Shorts nhận video dọc hoặc vuông dài tối đa 3 phút. Với Facebook Reel, Studio kiểm tra tệp dọc 9:16 từ 3–90 giây. ':
      'Với YouTube, chọn video ngang hoặc video dài hơn 3 phút. ')+'Zalo OA nhận tệp tối đa 50 MB và mô tả tối đa 300 ký tự. TikTok nhận video vào hộp thư để bạn thêm caption và hoàn tất đăng.</p>'+
    button('Gửi đến các kênh đã chọn','send-video-publication','primary','type="button"')+
    '</form></section><div class="section-header"><h2>Lịch sử gửi</h2></div><div id="campaign-history"></div>';
}

function selectPublicationSource(form) {
  selectedPublicationSource = form.elements.video.value;
  const video = videoSources().find(v => v.key === form.elements.video.value);
  const preview = form.querySelector('video');
  if (video) {
    preview.src = video.url;
    const sourceChanged = form.dataset.captionSource !== video.key;
    if (sourceChanged || !form.elements.title.value || form.elements.title.value === form.dataset.defaultTitle) {
      form.elements.title.value = video.title.replace(/\.mp4$/i,'').slice(0,100);
    }
    form.dataset.defaultTitle = video.title.replace(/\.mp4$/i,'').slice(0,100);
    if(sourceChanged)form.elements.ai_generated.checked=Boolean(video.ai_generated);
    updatePublicationCaption(form,sourceChanged);
    form.dataset.captionSource=video.key;
  } else {
    preview.removeAttribute('src');
    preview.load();
    delete form.dataset.captionSource;
    delete form.dataset.defaultCaption;
  }
  preview.hidden = !video;
}

document.addEventListener('change',async event => {
  const input = event.target;
  const form = input.closest('#video-publication');
  if (!form) return;
  try {
    if (input.name === 'video') selectPublicationSource(form);
    if (input.name === 'targets') {
      form.querySelector('[data-youtube-visibility]').hidden = !form.querySelector('[value="youtube"]').checked;
      updatePublicationCaption(form);
    }
  } catch(error) { toast(error.message); return; }
  if (input.id !== 'publication-upload' || !input.files.length) return;
  const submit = form.querySelector('[data-action="send-video-publication"]');
  submit.disabled = true;
  input.disabled = true;
  try {
    const file = input.files[0];
    if (!/\.mp4$/i.test(file.name) || file.size > 100*1048576) throw new Error('Chọn MP4 tối đa 100 MB.');
    const data = new FormData();
    data.append('file', file);
    const asset = await api('/assets','POST',data);
    assets = [asset, ...assets.filter(a => a.id !== asset.id)];
    form.elements.video.innerHTML = sourceOptions();
    form.elements.video.value = 'asset/'+asset.id;
    selectPublicationSource(form);
    toast('Đã tải MP4 vào Studio.');
  } catch (error) { toast(error.message); }
  finally { input.value=''; input.disabled=false; submit.disabled=false; }
});

document.addEventListener('input',event=>{
  if(event.target.name==='caption' && event.target.closest('#video-publication'))event.target.setCustomValidity('');
});

async function loadVideoHistory() {
  clearTimeout(publicationTimer);
  const form = $('#video-publication');
  if (!form) return;
  const mode = publicationMode();
  if (!form.dataset.initialized) {
    form.dataset.initialized = 'true';
    if (selectedPublicationSource) {
      form.elements.video.value = selectedPublicationSource;
      selectPublicationSource(form);
    }
  }
  try {
    const data = await api('/campaigns?publication='+mode);
    if (!form.isConnected) return;
    showRuns(data.runs);
    for (const hint of form.querySelectorAll('[data-channel-ready]')) {
      const key = hint.dataset.channelReady;
      const missing = data.missing[key] || [];
      hint.textContent = key==='zalo_creator'?'Thủ công':missing.length?'Cần kết nối':'Đã cấu hình';
      form.querySelector('input[value="'+key+'"]').disabled = missing.length > 0;
    }
  } finally {
    if (form.isConnected) publicationTimer = setTimeout(()=>loadVideoHistory().catch(()=>{}),7000);
  }
}

actions['send-video-publication'] = async () => {
  const form = $('#video-publication');
  if (!form || !form.reportValidity()) return;
  const data = new FormData(form);
  const [source,job_id] = data.get('video').split('/');
  const targets=Array.from(form.querySelectorAll('[name="targets"]')).filter(input=>input.checked);
  if(targets.some(input=>input.disabled))throw new Error('Một kênh đã chọn chưa có cấu hình. Kết nối kênh hoặc bỏ chọn trước khi gửi.');
  const body = {source, job_id, mode:publicationMode(), targets:targets.map(input=>input.value),
    title:data.get('title').trim(), caption:data.get('caption'), visibility:data.get('visibility'), ai_generated:data.has('ai_generated')};
  if (!body.targets.length) throw new Error('Chọn ít nhất một kênh nhận.');
  const limit=publicationCaptionLimit(form);
  if(body.caption.length>limit)throw new Error('Caption vượt '+limit+' ký tự. Rút gọn mô tả và giữ nguyên liên kết trước khi gửi.');
  const key = 'craftbyte-pending-publication-'+body.mode;
  let pending;
  try {pending = JSON.parse(sessionStorage.getItem(key));} catch {}
  const signature = JSON.stringify(body);
  if (!pending || pending.signature !== signature) pending = {signature, request_id:uid()};
  sessionStorage.setItem(key, JSON.stringify(pending));
  await api('/video-publications','POST',{...body, request_id:pending.request_id});
  sessionStorage.removeItem(key);
  form.reset();
  selectPublicationSource(form);
  form.querySelector('[data-youtube-visibility]').hidden = true;
  await loadVideoHistory();
  toast('Đã xếp hàng gửi video. Xem kết quả riêng của từng kênh trong lịch sử.');
};

actions['copy-publication'] = async b => {
  await navigator.clipboard.writeText(b.dataset.copyText);
  toast('Đã sao chép tiêu đề và mô tả.');
};
actions['check-publication'] = async b => {
  await api('/campaigns/'+b.dataset.run+'/channels/'+b.dataset.channel+'/check','POST');
  await refreshRunHistory();
  toast('Đã cập nhật yêu cầu kiểm tra.');
};
