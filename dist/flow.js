// Google Flow is an external, interactive workspace. These actions only save
// preparation data and import finished media; they never submit an AI/render job.
const FLOW_HOME = 'https://flow.google.com/';
const FLOW_PROMPT_FIELD = 'Prompt chuyển động';
const FLOW_URL_FIELD = 'URL dự án Google Flow';
let flowUploadingProject = '';
const flowAudioChecks = new Map();
let flowAudioChecking = null;

function flowProjectUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return FLOW_HOME;
  if (raw.length > 2048 || /[\u0000-\u0020\\]/.test(raw)) return '';
  try {
    const url = new URL(raw);
    const projectPath = /^\/project\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/?$/i;
    if (url.protocol !== 'https:' || url.hostname !== 'flow.google.com' ||
        url.username || url.password || (url.port && url.port !== '443') ||
        url.search || url.hash || (url.pathname !== '/' && !projectPath.test(url.pathname))) return '';
    return url.href;
  } catch { return ''; }
}

function flowMediaUrl(value) {
  if (typeof value !== 'string' || !/^\/media\/(?:assets\/[a-z0-9_.-]+|outputs\/[a-z0-9-]+\/[a-z0-9_.-]+)$/i.test(value)) return '';
  return value;
}

function flowAsset(id, kind) {
  const item = assets.find(asset => asset.id === id && asset.kind === kind);
  if (!item || !flowMediaUrl(item.url)) return null;
  if (kind === 'video' && (!/\.mp4$/i.test(item.url) || !/\.mp4$/i.test(item.file || item.url))) return null;
  return item;
}

function flowAssetOptions(kind, selected) {
  const choices = assets.filter(asset => flowAsset(asset.id, kind));
  const absent = selected && !choices.some(asset => asset.id === selected);
  return '<option value="">Chưa chọn</option>' +
    (absent ? '<option selected value="' + esc(selected) + '">Tệp đã lưu không còn trong thư viện · chọn lại</option>' : '') +
    choices.map(asset => '<option value="' + esc(asset.id) + '" ' + (asset.id === selected ? 'selected' : '') + '>' + esc(asset.name) + '</option>').join('');
}

function flowPurchaseLink(value, label, affiliate=false) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let safe = false;
  try {
    const url = new URL(raw);
    safe = url.protocol === 'https:' && !url.username && !url.password && !/[\u0000-\u0020\\]/.test(raw);
  } catch {}
  return '<p class="flow-source-link"><strong>' + esc(label) + '</strong><br>' +
    (safe ? '<a href="' + esc(raw) + '" target="_blank" rel="noopener' + (affiliate ? ' sponsored' : '') + '">' + esc(raw) + '</a>' : esc(raw)) + '</p>';
}

function flowImagePreview(project) {
  const asset = flowAsset(project.image_id, 'image');
  if (!asset) return '<p class="muted">' + (project.image_id ? 'Ảnh đã chọn không còn trong thư viện. Chọn lại ảnh tham chiếu.' : 'Chọn ảnh sản phẩm thật để dùng làm tham chiếu trong Google Flow.') + '</p>';
  return '<figure class="flow-reference"><img src="' + esc(asset.url) + '" alt="Ảnh tham chiếu ' + esc(asset.name) + '" loading="lazy">' +
    '<figcaption>' + esc(asset.name) + '</figcaption></figure><a class="btn small" href="' + esc(asset.url) + '" download>Tải ảnh tham chiếu</a>';
}

function flowVideoPreview(project) {
  const asset = flowAsset(project.video_id, 'video');
  const saved = projects.find(item => item.id === project.id);
  if (!asset) return '<p class="notice" role="status">' + (project.video_id ? 'MP4 đã gắn không còn sẵn sàng. Chọn lại tệp trước khi tiếp tục.' : 'Chưa nhập MP4. Tạo và tải clip từ Google Flow, sau đó nhập tệp tại đây.') + '</p>';
  const stored = saved?.video_id === asset.id;
  return '<p class="pill" role="status">' + (stored ? 'Đã gắn MP4 vào dự án' : 'MP4 đã chọn · chưa lưu') + '</p>' +
    '<video class="flow-video-preview" controls preload="metadata" src="' + esc(asset.url) + '" aria-label="Xem clip ' + esc(asset.name) + '"></video>' +
    '<p class="muted">' + esc(asset.name) + '</p><div id="flow-audio-status">' + flowAudioStatus(asset) + '</div>' +
    '<div id="flow-audio-check">' + flowAudioCheckPanel(asset) + '</div>' +
    '<a class="btn small" href="' + esc(asset.url) + '" download>Tải MP4 đã nhập</a>';
}

function flowAudioStatus(asset) {
  if (asset.has_audio === true)
    return '<p class="help-note" role="status">MP4 có track âm thanh. Phát clip để kiểm tra tiếng, âm lượng và nội dung thực tế.</p>';
  if (asset.has_audio === false)
    return '<div class="notice" role="status"><strong>MP4 không có track âm thanh.</strong><p>Clip vẫn được giữ trong dự án. Bạn có thể tải bản có tiếng từ Flow hoặc chọn bản thu đã có để ghép trong Lồng tiếng video.</p>' +
      button('Mở Lồng tiếng video', 'flow-open-dubbing', 'small', 'type="button"') + '</div>';
  return '<p class="help-note" role="status">Chưa xác minh track âm thanh của tệp này. Bấm Lưu MP4 đã chọn để máy chủ kiểm tra, rồi phát clip để nghe thử.</p>';
}

function flowAudioKey(asset) {
  return [asset.id, asset.url, asset.size ?? '', asset.duration ?? ''].join('|');
}

function flowAudioCheckPanel(asset) {
  const cached = flowAudioChecks.get(asset.id);
  const state = cached?.key === flowAudioKey(asset) ? cached : null;
  const result = state?.result;
  const pending = flowAudioChecking?.assetId === asset.id;
  const label = pending ? 'Đang kiểm tra âm thanh…' : result || state?.error ? 'Kiểm tra âm thanh lại' : 'Kiểm tra âm thanh';
  let content = '';
  if (pending) content = '<p role="status">Đang đo âm lượng và khoảng lặng; tối đa 30 giây xử lý.</p>';
  else if (state?.error) content = '<p class="notice" role="status">' + esc(state.error) + '</p>';
  else if (result) {
    const labels = {signal:'Phát hiện tín hiệu âm thanh', silence:'Âm thanh dưới ngưỡng đo', no_audio:'Không có track âm thanh', unknown:'Chưa xác định được âm thanh'};
    content = '<p role="status"><strong>' + labels[result.status] + '</strong></p>';
    if (['signal','silence'].includes(result.status)) {
      const level = value => value === null ? 'không có số đo' : value.toFixed(1) + ' dBFS';
      content += '<p>Âm lượng trung bình: ' + level(result.mean_dbfs) + ' · Đỉnh: ' + level(result.peak_dbfs) +
        '<br>Khoảng lặng: ' + result.silence_seconds.toFixed(2) + ' giây (' + (result.silence_fraction * 100).toFixed(1) + '%), ngưỡng ' + result.threshold_dbfs.toFixed(0) + ' dBFS.</p>' +
        '<p>Đã đo ' + result.analyzed_seconds.toFixed(2) + ' giây của track đầu tiên; clip dài ' + result.source_duration.toFixed(2) + ' giây.' +
        (result.complete ? '' : ' <strong>Kết quả chưa bao phủ toàn bộ clip.</strong>') + '</p>';
    }
    content += '<p class="help-note">' + esc(result.note) + '</p><p class="muted">Kiểm tra lúc ' + esc(new Date(result.checked_at).toLocaleString('vi-VN')) + '.</p>';
  }
  return '<div class="buttons">' + button(label, 'flow-check-audio', 'small', 'type="button" ' + (flowAudioChecking ? 'disabled' : '')) + '</div>' +
    (flowAudioChecking && !pending ? '<p class="help-note">Đang kiểm tra một tệp khác. Chờ hoàn tất để kiểm tra tệp này.</p>' : '') +
    '<div aria-live="polite">' + content + '</div>' +
    '<p class="help-note">Đo cục bộ bằng FFmpeg, tối đa 60 giây đầu của track âm thanh đầu tiên. Có tín hiệu không xác nhận có lời nói, ngôn ngữ hay chất lượng nghe; hãy phát clip để nghe thử.</p>';
}

function flowAudioResult(value, assetId) {
  const number = (input, min, max, nullable=false) => (nullable && input === null) || (typeof input === 'number' && Number.isFinite(input) && input >= min && input <= max);
  if (!value || value.asset_id !== assetId || !['signal','silence','no_audio','unknown'].includes(value.status) ||
      ![true,false,null].includes(value.has_audio) || typeof value.complete !== 'boolean' ||
      !number(value.mean_dbfs,-300,0,true) || !number(value.peak_dbfs,-300,0,true) ||
      !number(value.silence_seconds,0,60,true) || !number(value.silence_fraction,0,1,true) ||
      !number(value.analyzed_seconds,0,60.001) || !number(value.source_duration,0,3600,true) ||
      !number(value.threshold_dbfs,-120,0) || typeof value.note !== 'string' || value.note.length > 2000 ||
      typeof value.checked_at !== 'string' || !Number.isFinite(Date.parse(value.checked_at))) throw new Error('Thiếu kết quả kiểm tra hợp lệ.');
  if ((value.status === 'no_audio' && value.has_audio !== false) ||
      (['signal','silence'].includes(value.status) && (value.has_audio !== true || !value.source_duration ||
        !value.analyzed_seconds || value.silence_seconds === null || value.silence_fraction === null))) throw new Error('Kết quả kiểm tra chưa đầy đủ.');
  return value;
}

function flowUpdateAudioPanel(projectId, assetId) {
  const form = document.getElementById('studio-form');
  if (draft?.studio !== 'flow' || draft.id !== projectId || draft.video_id !== assetId ||
      form?.dataset.studio !== 'flow' || form.dataset.project !== projectId) return;
  const asset = flowAsset(assetId, 'video');
  if (!asset) return;
  const status = document.getElementById('flow-audio-status');
  const panel = document.getElementById('flow-audio-check');
  if (status) status.innerHTML = flowAudioStatus(asset);
  if (panel) panel.innerHTML = flowAudioCheckPanel(asset);
}

async function flowCheckAudio() {
  if (!requireLocal()) return;
  // One explicit check at a time, including double clicks and route changes.
  if (flowAudioChecking) return;
  const project = flowCurrentProject();
  const asset = flowAsset(project.video_id, 'video');
  if (!asset) throw new Error('Chọn MP4 còn trong thư viện trước khi kiểm tra âm thanh.');
  const request = {projectId:project.id, assetId:asset.id, key:flowAudioKey(asset)};
  flowAudioChecking = request;
  const state = {key:request.key, result:null, error:''};
  flowAudioChecks.set(asset.id, state);
  flowUpdateAudioPanel(request.projectId, request.assetId);
  try {
    const result = flowAudioResult(await api('/assets/' + encodeURIComponent(asset.id) + '/audio-check', 'POST'), asset.id);
    // The response is scoped to the original immutable asset, never the newly
    // selected clip or another project's form. Unsaved draft fields stay intact.
    const currentAsset = flowAsset(asset.id, 'video');
    if (currentAsset && flowAudioKey(currentAsset) === request.key) {
      state.result = result;
      if (typeof result.has_audio === 'boolean') currentAsset.has_audio = result.has_audio;
    }
  } catch {
    state.error = 'Chưa nhận được kết quả kiểm tra âm thanh. Tệp vẫn giữ nguyên; bạn có thể nghe thử hoặc kiểm tra lại.';
  } finally {
    if (flowAudioChecking === request) flowAudioChecking = null;
    flowUpdateAudioPanel(request.projectId, request.assetId);
    // A different Flow clip may now be visible. Only refresh its own cached
    // status/buttons; do not show the old asset's result or reset its preview.
    if (draft?.studio === 'flow' && (draft.id !== request.projectId || draft.video_id !== request.assetId))
      flowUpdateAudioPanel(draft.id, draft.video_id);
  }
}

function flowLegacyScenes(project) {
  if (!project.scenes?.length) return '';
  return '<details class="flow-legacy"><summary>Kịch bản đã lưu · ' + project.scenes.length + ' cảnh</summary><ol>' +
    project.scenes.map(scene => '<li><strong>' + esc(scene.title) + '</strong><p>' + esc(scene.text) + '</p></li>').join('') +
    '</ol><p class="muted">Nội dung này được giữ cùng dự án để tham khảo và chuẩn bị caption.</p></details>';
}

window.flowPage = function flowPage(studio) {
  const values = draft.fields || {};
  const url = flowProjectUrl(values[FLOW_URL_FIELD]);
  const source = values['Link sản phẩm'] || values['URL nguồn'] || '';
  const affiliate = values['Link affiliate'] || '';
  const busy = flowUploadingProject === draft.id;
  return `${heading('GOOGLE FLOW', studio.headline, studio.description)}
    <p class="notice">Tạo clip trực tiếp trong Google Flow bằng hạn mức tài khoản của bạn. Bước này lưu nội dung và nhận MP4; không cần API key.</p>
    <form id="studio-form" class="flow-workspace" data-studio="flow" data-project="${esc(draft.id)}">
      <div class="editor-layout"><section class="panel">
        <h3>1. Chuẩn bị ảnh và prompt</h3>
        <div class="form-grid">
          <label class="field full"><span>Tên kịch bản</span><input name="f0" maxlength="150" required value="${esc(values['Tên kịch bản'] || draft.title || '')}"></label>
          <label class="field"><span>Tỷ lệ dự kiến</span><select name="ratio">${['9:16','16:9','1:1'].map(ratio => `<option value="${ratio}" ${draft.ratio === ratio ? 'selected' : ''}>${ratio}</option>`).join('')}</select></label>
          <label class="field"><span>Ảnh tham chiếu</span><select name="image_id">${flowAssetOptions('image', draft.image_id)}</select></label>
          <label class="field full"><span>Prompt chuyển động</span><textarea name="f2" rows="12" maxlength="20000" placeholder="Chủ thể và ảnh tham chiếu, chuyển động, máy quay, chi tiết cần giữ, điều không thêm…">${esc(values[FLOW_PROMPT_FIELD] || '')}</textarea></label>
        </div>
        <div class="buttons">${button('Điền mẫu prompt', 'flow-template-prompt', 'small', 'type="button"')}${button('Sao chép prompt', 'flow-copy-prompt', 'small', 'type="button"')}${button('Tải ảnh lên Studio', 'upload', 'small', 'type="button"')}</div>
        <p class="help-note">Kiểm tra prompt trước khi dán vào Flow. Nếu cần lời thoại, thêm câu tiếng Việt nguyên văn vào prompt. Chọn lại tỷ lệ, model và số kết quả trong giao diện Google Flow.</p>
        <details class="flow-legacy"><summary>Ý tưởng và nội dung đã lưu</summary><label class="field"><span>Ý tưởng</span><textarea name="f1" rows="8" maxlength="20000">${esc(values['Ý tưởng'] || '')}</textarea></label></details>
        ${flowLegacyScenes(draft)}
        <div class="buttons flow-save-actions">${button('Lưu bản nháp', 'flow-save', 'primary', 'type="button"')}${button('Xuất brief', 'flow-export-brief', 'small', 'type="button"')}${button('Xuất JSON', 'flow-export-json', 'small', 'type="button"')}</div>
      </section><aside class="panel">
        <div id="flow-image-preview">${flowImagePreview(draft)}</div>
        <h3>2. Tạo clip trong Google Flow</h3>
        <label class="field"><span>URL dự án Google Flow</span><input name="f3" type="url" maxlength="2048" value="${esc(values[FLOW_URL_FIELD] || '')}" placeholder="https://flow.google.com/project/…"></label>
        <p class="help-note">Lưu địa chỉ dự án Flow để quay lại đúng phiên làm việc. Trạng thái tác vụ và credit được kiểm tra trong Google Flow; Studio chưa đồng bộ các thông tin này qua API.</p>
        <a id="flow-open-google" class="btn" ${url ? `href="${esc(url)}"` : 'aria-disabled="true" tabindex="-1"'} target="_blank" rel="noopener">${values[FLOW_URL_FIELD] ? 'Mở dự án Google Flow' : 'Mở Google Flow'}</a>
        <p id="flow-url-error" class="help-note" role="status">${url ? '' : 'Dùng URL HTTPS của flow.google.com, không kèm tham số hoặc thông tin đăng nhập.'}</p>
        <label class="field flow-notes"><span>Ghi chú lần thử</span><textarea name="f4" rows="4" maxlength="20000" placeholder="Ghi kết quả hoặc thông báo lỗi đã quan sát trong Flow…">${esc(values['Ghi chú lần thử'] || '')}</textarea></label>
        <details class="flow-legacy"><summary>Khi Flow báo chặn yêu cầu hoặc hoạt động bất thường</summary><p class="muted">Giữ bản nháp, kiểm tra thông báo chính xác và số credit trong Flow. Kiểm tra trình duyệt rồi thử lại thủ công theo hướng dẫn của Flow. Thông báo có thể nhắc đến tiện ích, nhưng chưa đủ để xác định nguyên nhân. Studio không tự thử lại hoặc đổi gói.</p></details>
        ${flowPurchaseLink(source, 'Link sản phẩm đã lưu')}${flowPurchaseLink(affiliate, 'Link affiliate đã lưu', true)}
      </aside></div>
      <section class="panel flow-return-panel">
        <h3>3. Nhận MP4 và tiếp tục hậu kỳ</h3>
        <p class="muted">Sau khi tải clip từ Google Flow, nhập MP4 vào đúng dự án này. Tệp được kiểm tra trước khi gắn.</p>
        <div class="form-grid">
          <label class="field"><span>Chọn MP4 từ máy · tối đa 100 MB, 60 phút</span><input id="flow-return-file" type="file" accept=".mp4,video/mp4" ${busy ? 'disabled' : ''}></label>
          <label class="field"><span>Hoặc chọn MP4 đã có trong thư viện</span><select name="video_id" ${busy ? 'disabled' : ''}>${flowAssetOptions('video', draft.video_id)}</select></label>
        </div>
        <div class="buttons">${button('Nhập và gắn MP4', 'flow-import-video', 'primary', 'type="button" ' + (busy ? 'disabled' : ''))}${button('Lưu MP4 đã chọn', 'flow-save', 'small', 'type="button"')}${button('Mở Cắt video', 'flow-open-clip', 'small', 'type="button"')}</div>
        <p id="flow-return-status" class="help-note" role="status" aria-live="polite">${busy ? 'Đang tải MP4…' : ''}</p>
        <div id="flow-video-preview">${flowVideoPreview(draft)}</div>
        <p class="help-note">Cắt video giữ hình chuyển động của MP4. Bước hậu kỳ thuộc cùng nhóm sản phẩm và giữ các liên kết đã lưu.</p>
      </section>
    </form>`;
};

function flowCurrentProject() {
  if (!draft || draft.studio !== 'flow') throw new Error('Mở dự án Google Flow trước.');
  syncDraft();
  return draft;
}

function flowValidate(project, {requireVideo=false, skipVideo=false}={}) {
  if (!(project.fields['Tên kịch bản'] || '').trim()) throw new Error('Đặt tên kịch bản trước khi lưu.');
  if (!flowProjectUrl(project.fields[FLOW_URL_FIELD])) throw new Error('URL dự án cần là HTTPS trên flow.google.com, không kèm tham số hoặc thông tin đăng nhập.');
  if (project.image_id && !flowAsset(project.image_id, 'image')) throw new Error('Chọn lại ảnh tham chiếu còn trong thư viện.');
  if (!skipVideo && ((requireVideo && !project.video_id) || (project.video_id && !flowAsset(project.video_id, 'video'))))
    throw new Error('Chọn một MP4 hợp lệ trong thư viện trước khi tiếp tục.');
}

async function flowSave(silent=false) {
  const project = flowCurrentProject();
  flowValidate(project);
  const saved = await saveDraft(silent);
  await flowRefreshAssets(saved);
  return saved;
}

async function flowRefreshAssets(project) {
  if (!local || !project.video_id) return;
  // A successful Flow save confirms the server marked this returned clip as AI
  // generated. Keep that flag accurate even if the metadata refresh is delayed.
  assets = assets.map(asset => asset.id === project.video_id ? {...asset, ai_generated:true} : asset);
  try {
    const updated = await api('/assets');
    if (!Array.isArray(updated)) throw new Error('Thiếu danh sách tài nguyên.');
    const attached = updated.find(asset => asset.id === project.video_id);
    if (!attached) throw new Error('Chưa tìm thấy MP4 đã gắn.');
    const index = assets.findIndex(asset => asset.id === attached.id);
    if (index < 0) assets.unshift(attached);
    else assets[index] = attached;
  } catch {
    toast('Dự án đã lưu. Chưa cập nhật được thông tin âm thanh; mở lại thư viện để cập nhật tài nguyên.');
  }
}

function flowDefaultPrompt(project) {
  return [
    'REFERENCE: Use the attached real product photo as the identity reference. Preserve the exact product shape, proportions, packaging, colors, label and original branding.',
    'SCENE: A clean neutral tabletop with soft natural side lighting. Keep the product clearly visible and in focus.',
    'MOTION: One continuous shot with a slow camera dolly and a subtle lateral orbit, realistic three-dimensional parallax and natural changing shadows. Keep the product geometry stable.',
    'AUDIO: Generate natural room ambience and realistic product sounds that match the visible action. If the user supplies an exact Vietnamese dialogue line in this prompt, speak only that line verbatim; otherwise use ambient sound without narration. Do not invent claims, endorsements, prices or product benefits.',
    'FORMAT: Frame composition matching ' + project.ratio + '. Choose the supported duration and model in Google Flow.',
    'AVOID: No slideshow, flat-image pan or zoom, cuts, extra product copies, people or hands. Do not invent product features, demonstrate unverified uses, alter the label, or add captions, prices or promotional graphics.'
  ].join('\n\n');
}

function flowBrief(project) {
  const values = project.fields;
  const lines = ['# ' + project.title.replace(/[\r\n]+/g, ' '), '',
    '## Google Flow', flowProjectUrl(values[FLOW_URL_FIELD]), '',
    '## Prompt chuyển động', values[FLOW_PROMPT_FIELD] || 'Chưa có prompt.', '',
    '## Ý tưởng đã lưu', values['Ý tưởng'] || 'Chưa có ghi chú.', '',
    '## Lần thử', values['Ghi chú lần thử'] || 'Chưa ghi kết quả.', '',
    '## Dự án nguồn', project.root_id || project.id, '',
    '## Link sản phẩm', values['Link sản phẩm'] || values['URL nguồn'] || 'Chưa lưu.', '',
    '## Link affiliate', values['Link affiliate'] || 'Chưa có link affiliate.', ''];
  const video = flowAsset(project.video_id, 'video');
  lines.push('## MP4', video ? video.name : 'Chưa nhập MP4.');
  return lines.join('\n') + '\n';
}

Object.assign(actions, {
  'flow-check-audio': flowCheckAudio,
  'flow-save': async () => { await flowSave(); await render(); },
  'flow-template-prompt': () => {
    const project = flowCurrentProject();
    if ((project.fields[FLOW_PROMPT_FIELD] || '').trim()) throw new Error('Prompt đang có nội dung. Chỉnh trực tiếp hoặc xóa nội dung trước khi điền mẫu.');
    project.fields[FLOW_PROMPT_FIELD] = flowDefaultPrompt(project);
    const input = document.querySelector('#studio-form [name="f2"]');
    if (input) input.value = project.fields[FLOW_PROMPT_FIELD];
    toast('Đã điền mẫu prompt. Kiểm tra nội dung rồi lưu bản nháp.');
  },
  'flow-copy-prompt': async () => {
    const prompt = (flowCurrentProject().fields[FLOW_PROMPT_FIELD] || '').trim();
    if (!prompt) throw new Error('Nhập prompt hoặc điền mẫu trước khi sao chép.');
    await navigator.clipboard.writeText(prompt);
    toast('Đã sao chép prompt để dán vào Google Flow.');
  },
  'flow-export-brief': async () => {
    const project = await flowSave(true);
    download('craftbyte-flow-brief.md', flowBrief(project), 'text/markdown;charset=utf-8');
  },
  'flow-export-json': async () => {
    const project = await flowSave(true);
    download('craftbyte-flow-project.json', JSON.stringify({format:'craftbyte-project-v1',project},null,2));
  },
  'flow-open-clip': async () => {
    const project = flowCurrentProject();
    flowValidate(project, {requireVideo:true});
    await openLinkedStep('clip', '');
  },
  'flow-open-dubbing': async () => {
    const project = flowCurrentProject();
    flowValidate(project, {requireVideo:true});
    await openLinkedStep('dubbing', '');
  },
  'flow-import-video': async () => {
    if (!requireLocal()) return;
    if (flowUploadingProject) throw new Error('Đang tải một MP4. Chờ hoàn tất trước khi nhập tệp tiếp theo.');
    const project = flowCurrentProject();
    flowValidate(project, {skipVideo:true});
    const input = document.getElementById('flow-return-file');
    const file = input?.files?.[0];
    if (!file || !/\.mp4$/i.test(file.name) || !file.size || file.size > 100*1048576) throw new Error('Chọn tệp MP4 hợp lệ, tối đa 100 MB.');
    const projectId = project.id;
    const status = document.getElementById('flow-return-status');
    let uploaded = false;
    let attached = false;
    flowUploadingProject = projectId;
    input.disabled = true;
    const videoSelect = document.querySelector('#studio-form [name="video_id"]');
    if (videoSelect) videoSelect.disabled = true;
    if (status) status.textContent = 'Đang tải và kiểm tra MP4…';
    try {
      const data = new FormData();
      data.append('file', file);
      const asset = await api('/assets', 'POST', data);
      assets = [asset, ...assets.filter(item => item.id !== asset.id)];
      if (!flowAsset(asset.id, 'video')) throw new Error('Máy chủ chưa trả một MP4 hợp lệ. Kiểm tra tệp trong thư viện.');
      uploaded = true;
      const form = document.getElementById('studio-form');
      if (draft?.id !== projectId || draft.studio !== 'flow' || form?.dataset.project !== projectId) {
        toast('MP4 đã vào thư viện. Mở lại dự án Google Flow ban đầu để chọn và gắn tệp.');
        return;
      }
      syncDraft();
      const candidate = structuredClone(draft);
      candidate.video_id = asset.id;
      const saved = await api('/projects', 'POST', candidate);
      attached = true;
      await flowRefreshAssets(saved);
      const index = projects.findIndex(item => item.id === saved.id);
      if (index < 0) projects.unshift(structuredClone(saved));
      else projects[index] = structuredClone(saved);
      let hasNewEdits = false;
      if (draft?.id === saved.id && document.getElementById('studio-form')?.dataset.project === saved.id) {
        syncDraft();
        hasNewEdits = JSON.stringify(draft.fields) !== JSON.stringify(candidate.fields) ||
          draft.image_id !== candidate.image_id || draft.ratio !== candidate.ratio;
        draft = hasNewEdits ? {...draft, video_id:asset.id, revision:saved.revision} : saved;
        await render();
      }
      persist();
      sidebar();
      toast(hasNewEdits ? 'Đã gắn MP4. Những chỉnh sửa vừa nhập cần được lưu thêm.' : 'Đã nhập MP4 và gắn vào dự án Google Flow.');
    } catch (error) {
      if (uploaded && !attached) {
        const select = document.querySelector('#studio-form [name="video_id"]');
        if (draft?.id === projectId && select) select.innerHTML = flowAssetOptions('video', draft.video_id);
        throw new Error('MP4 đã vào thư viện nhưng chưa xác nhận việc gắn vào dự án. Cập nhật dự án, rồi chọn tệp và lưu lại nếu cần. ' + (error.message || ''));
      }
      throw error;
    } finally {
      flowUploadingProject = '';
      input.disabled = false;
      input.value = '';
      if (videoSelect) videoSelect.disabled = false;
      if (status) status.textContent = '';
      const activeInput = document.getElementById('flow-return-file');
      if (activeInput) activeInput.disabled = false;
      const activeSelect = document.querySelector('#studio-form [name="video_id"]');
      if (activeSelect) activeSelect.disabled = false;
      const activeStatus = document.getElementById('flow-return-status');
      if (activeStatus) activeStatus.textContent = '';
      const activeButton = document.querySelector('[data-action="flow-import-video"]');
      if (activeButton) activeButton.disabled = false;
    }
  }
});

document.addEventListener('input', event => {
  const form = event.target.closest?.('#studio-form');
  if (form?.dataset.studio !== 'flow' || event.target.name !== 'f3') return;
  const url = flowProjectUrl(event.target.value);
  const link = document.getElementById('flow-open-google');
  const error = document.getElementById('flow-url-error');
  if (link) {
    if (url) { link.href = url; link.removeAttribute('aria-disabled'); link.removeAttribute('tabindex'); }
    else { link.removeAttribute('href'); link.setAttribute('aria-disabled','true'); link.setAttribute('tabindex','-1'); }
    link.textContent = event.target.value.trim() ? 'Mở dự án Google Flow' : 'Mở Google Flow';
  }
  if (error) error.textContent = url ? '' : 'Dùng URL HTTPS của flow.google.com, không kèm tham số hoặc thông tin đăng nhập.';
});

document.addEventListener('change', event => {
  const form = event.target.closest?.('#studio-form');
  if (form?.dataset.studio !== 'flow' || !['image_id','video_id'].includes(event.target.name)) return;
  if (draft?.id !== form.dataset.project) return;
  syncDraft();
  const element = document.getElementById(event.target.name === 'image_id' ? 'flow-image-preview' : 'flow-video-preview');
  if (element) element.innerHTML = event.target.name === 'image_id' ? flowImagePreview(draft) : flowVideoPreview(draft);
});
