function projectRoot(project) {
  return project.root_id || project.id;
}

function relatedProjects(project) {
  return projects.filter(item => projectRoot(item) === projectRoot(project));
}

function projectSteps(project) {
  const siblings = relatedProjects(project).filter(item => item.id !== project.id);
  const options = catalog.filter(item => item.id !== project.studio)
    .map(item => '<option value="' + item.id + '">' + esc(item.title) + '</option>').join('');
  const ids = new Set([project.id, ...siblings.map(item => item.id)]);
  const results = [...jobs.map(job => ({...job, source:'jobs'})),
    ...integrationState.muse_jobs.map(job => ({...job, source:'muse', kind:'video'}))]
    .filter(job => ids.has(job.project_id) && job.status === 'done' && job.output);
  return '<section class="panel"><h3>Các bước của dự án</h3><div class="buttons">' +
    siblings.map(item => '<button class="btn small" data-edit="' + esc(item.id) + '">' +
      esc(catalog.find(s => s.id === item.studio)?.title || item.studio) + ' · ' + esc(item.title) + '</button>').join('') +
    '</div><div class="form-grid"><label class="field"><span>Bước mới</span><select id="linked-studio">' + options +
    '</select></label><label class="field"><span>Đầu vào</span><select id="linked-output"><option value="">Dùng dữ liệu của bước hiện tại</option>' +
    results.map(job => '<option value="' + job.source + '/' + esc(job.id) + '">' + esc(job.title) + ' · ' + esc(job.kind) + ' · ' +
      esc(job.id.slice(0,8)) + '</option>').join('') + '</select></label></div>' +
    button('Tiếp tục trong studio khác','linked-step','primary') + '</section>';
}

const inputsByEngine = {
  slideshow:['image','audio'], waveform:['audio'], audio:['audio'], dub:['video','audio'],
  trim:['video'], translate:['video'], profile:['image'], image:['image'], muse:['image'], flow:['image','video']
};

async function openLinkedStep(targetId, output) {
  const target = catalog.find(item => item.id === targetId);
  if (!target || !draft) return;
  const revision = navigationRevision;
  const source = structuredClone(draft.studio === 'translate' ? draft : await saveDraft(true));
  const signature = draftSignature(source);
  const canOpen = () => {
    if (draft?.id !== source.id || navigationRevision !== revision) return false;
    syncDraft();
    return draftSignature(draft) === signature;
  };
  if (!projects.some(item => item.id === source.id)) throw new Error('Hãy lưu bước hiện tại trước.');
  let asset;
  if (output) {
    const [type,id] = output.split('/');
    const job = (type === 'muse' ? integrationState.muse_jobs : jobs).find(item => item.id === id);
    const kind = type === 'muse' ? 'video' : job?.kind;
    const inputEngine = ['muse','flow'].includes(target.id) ? target.id : target.engine;
    if (!job || !inputsByEngine[inputEngine]?.includes(kind))
      throw new Error('Studio đã chọn không nhận loại thành phẩm này. Hãy chọn bước hoặc đầu vào khác.');
    asset = await api('/linked-assets/' + output,'POST',{});
    if (!assets.some(item => item.id === asset.id)) assets.unshift(asset);
  }
  const next = makeDraft(target.id);
  const schema = catalog.find(item => item.id === next.studio);
  next.root_id = projectRoot(source);
  next.title = source.title;
  for (const key of ['brand','accent','style','ratio','image_id','audio_id','video_id','voice','scenes','product_data'])
    if (source[key] !== undefined) next[key] = structuredClone(source[key]);
  if (next.studio === 'muse') {
    // A sibling's media is not a returned Muse result; keep it on the source step.
    next.video_id = '';
    next.audio_id = '';
    next.voice = 'none';
  }
  next.fields = Object.fromEntries(schema.fields.filter(key => key in source.fields).map(key => [key,source.fields[key]]));
  next.fields[schema.fields[0]] ||= source.title;
  if (next.studio === 'muse' && 'Ý tưởng hình ảnh' in source.fields)
    next.fields['Ý tưởng hình ảnh'] = source.fields['Ý tưởng hình ảnh'];
  for (const key of ['URL nguồn','Link sản phẩm','Link affiliate'])
    if (source.fields[key]) next.fields[key] = source.fields[key];
  if (asset) next[asset.kind + '_id'] = asset.id;
  if (next.studio === 'clip' && next.video_id) {
    const video = assets.find(item => item.id === next.video_id && item.kind === 'video');
    if (Number.isFinite(Number(video?.duration)) && Number(video.duration) > 0) {
      next.fields['Bắt đầu (giây)'] = '0';
      next.fields['Kết thúc (giây)'] = String(Number(video.duration));
    }
  }
  const saved = local ? await api('/projects','POST',next) : next;
  projects.unshift(structuredClone(saved));
  persist();
  if (!canOpen()) {
    toast('Đã tạo bước ' + target.title + ' trong Dự án của tôi. Nội dung đang chỉnh được giữ nguyên.');
    return;
  }
  draft = saved;
  if (target.id === 'muse') museSource = saved.id;
  navigate('project/' + saved.id);
}

let museSource = '';
actions['linked-step'] = () => openLinkedStep($('#linked-studio').value,$('#linked-output').value);
actions['game-trailer'] = () => openLinkedStep('clip','');
