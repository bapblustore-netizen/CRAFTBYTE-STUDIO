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
  trim:['video'], translate:['video'], profile:['image'], image:['image'], muse:['image']
};

async function openLinkedStep(targetId, output) {
  const target = catalog.find(item => item.id === targetId);
  if (!target || !draft) return;
  const source = draft.studio === 'translate' ? draft : await saveDraft(true);
  if (!projects.some(item => item.id === source.id)) throw new Error('Hãy lưu bước hiện tại trước.');
  let asset;
  if (output) {
    const [type,id] = output.split('/');
    const job = (type === 'muse' ? integrationState.muse_jobs : jobs).find(item => item.id === id);
    const kind = type === 'muse' ? 'video' : job?.kind;
    if (!job || !inputsByEngine[target.id === 'muse' ? 'muse' : target.engine]?.includes(kind))
      throw new Error('Studio đã chọn không nhận loại thành phẩm này. Hãy chọn bước hoặc đầu vào khác.');
    asset = await api('/linked-assets/' + output,'POST',{});
    if (!assets.some(item => item.id === asset.id)) assets.unshift(asset);
  }
  if (target.id === 'muse' && !asset) {
    museSource = source.id;
    navigate('muse');
    return;
  }
  const next = makeDraft(target.id === 'muse' ? 'images' : target.id);
  const schema = catalog.find(item => item.id === next.studio);
  next.root_id = projectRoot(source);
  next.title = source.title;
  for (const key of ['brand','accent','ratio','image_id','audio_id','video_id','voice','scenes'])
    if (source[key] !== undefined) next[key] = structuredClone(source[key]);
  next.fields = Object.fromEntries(schema.fields.filter(key => key in source.fields).map(key => [key,source.fields[key]]));
  next.fields[schema.fields[0]] ||= source.title;
  if (source.fields['Link affiliate']) next.fields['Link affiliate'] = source.fields['Link affiliate'];
  if (asset) next[asset.kind + '_id'] = asset.id;
  const saved = local ? await api('/projects','POST',next) : next;
  projects.unshift(structuredClone(saved));
  persist();
  draft = saved;
  if (target.id === 'muse') museSource = saved.id;
  navigate(target.id === 'muse' ? 'muse' : 'project/' + saved.id);
}

let museSource = '';
actions['linked-step'] = () => openLinkedStep($('#linked-studio').value,$('#linked-output').value);
actions['game-trailer'] = () => openLinkedStep('clip','');
