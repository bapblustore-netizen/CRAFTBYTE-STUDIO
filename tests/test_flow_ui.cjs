'use strict';
// Exercise the external Flow boundary and async MP4 attachment without opening a
// browser, invoking a provider, or issuing a rendering/publication request.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('dist/flow.js', 'utf8');
const catalog = JSON.parse(fs.readFileSync('dist/catalog.json', 'utf8'));
const studio = catalog.find(item => item.id === 'flow');
const projectId = '11111111-1111-4111-8111-111111111111';
const rootId = '22222222-2222-4222-8222-222222222222';
const flowUrl = 'https://flow.google.com/project/c2ba6aa2-0ce5-462d-aa4d-810e69e1c75e';
const photo = {id:'photo', kind:'image', name:'Sản phẩm thật.jpg', file:'photo.jpg', url:'/media/assets/photo.jpg'};
const clip = {id:'flow-clip', kind:'video', name:'Flow clip.mp4', file:'flow-clip.mp4', url:'/media/assets/flow-clip.mp4', has_audio:true};
const fixture = {
  id:projectId, root_id:rootId, studio:'flow', title:'Bản nháp <script>bad</script>', revision:'a'.repeat(64), ratio:'9:16', image_id:photo.id, video_id:'',
  fields:{'Tên kịch bản':'Bản nháp <script>bad</script>', 'Ý tưởng':'Nội dung cũ <img src=x onerror=bad()>',
    'Link sản phẩm':'https://shopee.vn/product/1/2', 'URL nguồn':'https://shopee.vn/product/1/2',
    'Link affiliate':'https://s.shopee.vn/real-affiliate', 'URL dự án Google Flow':flowUrl},
  scenes:[{title:'Cảnh cũ', text:'Lời đã duyệt vẫn được giữ.', duration:8, image_id:photo.id}],
  product_data:{shop_id:'1',item_id:'2'}
};

function harness() {
  const events = {}, calls = [], notices = [], downloads = [], copied = [], opened = [];
  const form = {dataset:{studio:'flow',project:projectId}};
  const input = {files:[{name:'flow.mp4',size:4096}], disabled:false, value:'flow.mp4'};
  const nodes = {'studio-form':form, 'flow-return-file':input, 'flow-return-status':{textContent:''},
    'flow-open-google':{}, 'flow-url-error':{textContent:''}, 'flow-image-preview':{innerHTML:''}, 'flow-video-preview':{innerHTML:''},
    'flow-audio-check':{innerHTML:''}, 'flow-audio-status':{innerHTML:''}};
  const controls = {'#studio-form [name="f2"]':{value:''}, '#studio-form [name="video_id"]':{innerHTML:''}, '[data-action="flow-import-video"]':{disabled:false}};
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  class FormData { constructor(){ this.values=[]; } append(...args){ this.values.push(args); } }
  const context = vm.createContext({window:{}, URL, Date, JSON, Object, Array, String, Number, Boolean, structuredClone,
    location:{origin:'http://localhost:8080'}, FormData,
    document:{getElementById:id=>nodes[id] || null, querySelector:query=>controls[query] || null,
      addEventListener:(name,handler)=>{(events[name] ||= []).push(handler);}},
    navigator:{clipboard:{writeText:async text=>copied.push(text)}},
    catalog, assets:[structuredClone(photo)], projects:[structuredClone(fixture)], draft:structuredClone(fixture), current:'flow', local:true,
    actions:{}, syncDraft:()=>{}, requireLocal:()=>true,
    esc:escape, heading:(_label,title,description)=>'<h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>',
    button:(label,action,cls='',extra='')=>'<button class="'+cls+'" data-action="'+action+'" '+extra+'>'+label+'</button>',
    toast:text=>notices.push(text), download:(...args)=>downloads.push(args), render:async()=>{}, sidebar:()=>{}, persist:()=>{},
    openLinkedStep:async(...args)=>opened.push(args)
  });
  context.api = async(path,method,body)=>{
    calls.push({path,method,body:body instanceof FormData ? body : structuredClone(body)});
    if(path==='/assets' && method==='POST') return structuredClone(clip);
    if(path==='/assets') return structuredClone(context.assets);
    if(path==='/projects') return {...structuredClone(body),revision:'b'.repeat(64)};
    throw Error('Unexpected API request: '+path);
  };
  context.saveDraft = async()=>{
    const saved = await context.api('/projects','POST',context.draft);
    context.draft=saved;
    const index=context.projects.findIndex(item=>item.id===saved.id);
    if(index<0)context.projects.unshift(structuredClone(saved));else context.projects[index]=structuredClone(saved);
    return saved;
  };
  vm.runInContext(code,context);
  return {context, run:source=>vm.runInContext(source,context), calls, notices, downloads, copied, opened, nodes, controls, input, form, events};
}

async function main() {
  assert.equal(catalog.length,22);
  assert.equal(studio.engine,'planning','Flow must never resolve to the slideshow engine');
  assert.deepEqual(studio.fields.slice(0,2),['Tên kịch bản','Ý tưởng'],'legacy field names must remain stable');
  let h=harness();
  let html=h.context.window.flowPage(studio);
  assert(html.includes('Nội dung cũ &lt;img'));
  assert(!html.includes('<script>bad'));
  assert(html.includes('Lời đã duyệt vẫn được giữ.'));
  assert(html.includes('Chưa nhập MP4'));
  assert(!html.includes('Đã gắn MP4 vào dự án'));
  for(const action of ['run','ai-script','gemini-script','launch-campaign','send-video-publication'])
    assert(!html.includes('data-action="'+action+'"'),'Flow must not expose paid/render/publish action '+action);
  assert(html.includes('chưa đủ để xác định nguyên nhân'),'unusual activity help must not claim a proven extension cause');
  assert(html.includes('Studio không tự thử lại hoặc đổi gói'));
  assert(html.includes('chưa đồng bộ các thông tin này qua API'));

  assert.equal(h.run('flowProjectUrl("")'),'https://flow.google.com/');
  h.context.value=flowUrl;
  assert.equal(h.run('flowProjectUrl(value)'),flowUrl);
  for(const value of ['http://flow.google.com/','https://flow.google.com@evil.example/','https://evil.example/',
    'https://flow.google.com:444/','https://user:pass@flow.google.com/','https://flow.google.com/?token=secret',
    flowUrl+'#fragment','javascript:alert(1)','https://flow.google.com/not-a-project','https://flow.google.com/\\evil']) {
    h.context.value=value;
    assert.equal(h.run('flowProjectUrl(value)'),'','unsafe/non-project URL accepted: '+value);
  }
  h.context.value='https://external.example/clip.mp4';
  assert.equal(h.run('flowMediaUrl(value)'),'');
  h.context.draft.video_id='missing';
  assert(h.context.window.flowPage(studio).includes('MP4 đã gắn không còn sẵn sàng'));
  h.context.assets.push({...clip, id:'mov', file:'movie.mov', url:'/media/assets/movie.mov'});
  assert.equal(h.run('flowAsset("mov","video")'),null);

  h=harness();
  await h.context.actions['flow-template-prompt']();
  const prompt=h.context.draft.fields['Prompt chuyển động'];
  assert(prompt.includes('REFERENCE:')&&prompt.includes('MOTION:')&&prompt.includes('AUDIO:')&&prompt.includes('AVOID:'));
  assert(prompt.includes('exact Vietnamese dialogue line')&&prompt.includes('speak only that line verbatim'));
  assert(prompt.includes('without narration')&&!prompt.includes('No spoken narration.'),'ambient audio must not conflict with optional exact dialogue');
  assert.equal(h.context.draft.fields['Ý tưởng'],fixture.fields['Ý tưởng']);
  assert.throws(()=>h.context.actions['flow-template-prompt'](),/Prompt đang có nội dung/);
  assert.equal(h.context.draft.fields['Prompt chuyển động'],prompt);
  await h.context.actions['flow-copy-prompt']();
  assert.equal(h.copied[0],prompt);
  assert.equal(h.calls.length,0,'prompt work must not invoke a server/provider');
  await h.context.actions['flow-export-json']();
  assert.deepEqual(h.calls.map(call=>call.path),['/projects']);
  const exported=JSON.parse(h.downloads[0][1]).project;
  assert.equal(exported.root_id,rootId);
  assert.equal(exported.fields['Link affiliate'],fixture.fields['Link affiliate']);
  assert.deepEqual(exported.scenes,fixture.scenes);

  h=harness();
  await h.context.actions['flow-import-video']();
  assert.deepEqual(h.calls.map(call=>call.path),['/assets','/projects','/assets']);
  assert.equal(h.calls.find(call=>call.path==='/projects').body.revision,fixture.revision);
  assert.equal(h.context.draft.video_id,clip.id);
  assert.equal(h.context.draft.revision,'b'.repeat(64));
  assert.equal(h.context.projects[0].revision,'b'.repeat(64));
  assert.equal(h.context.draft.root_id,rootId);
  assert.deepEqual(h.context.draft.fields,fixture.fields);
  assert.deepEqual(h.context.draft.product_data,fixture.product_data);
  assert.equal(h.input.disabled,false);
  assert.equal(h.nodes['flow-return-status'].textContent,'');
  assert(h.context.window.flowPage(studio).includes('Đã gắn MP4 vào dự án'));
  assert(h.context.window.flowPage(studio).includes('MP4 có track âm thanh'));
  assert(h.context.window.flowPage(studio).includes('Phát clip để kiểm tra tiếng'));
  await h.context.actions['flow-open-clip']();
  assert.deepEqual(h.opened,[['clip','']]);
  assert(h.calls.every(call=>['/assets','/projects'].includes(call.path)));

  h=harness();
  h.context.assets.push({...clip,has_audio:false});
  h.context.draft.video_id=clip.id;
  h.context.projects[0].video_id=clip.id;
  html=h.context.window.flowPage(studio);
  assert(html.includes('MP4 không có track âm thanh'));
  assert(html.includes('data-action="flow-open-dubbing"'));
  assert(html.includes('Đã gắn MP4 vào dự án'),'a silent clip must remain a valid attached video');
  await h.context.actions['flow-open-dubbing']();
  assert.deepEqual(h.opened,[['dubbing','']]);
  assert.equal(h.calls.length,0,'opening the dubbing handoff must not synthesize audio or render');
  delete h.context.assets.find(asset=>asset.id===clip.id).has_audio;
  html=h.context.window.flowPage(studio);
  assert(html.includes('Chưa xác minh track âm thanh'));
  assert(!html.includes('MP4 có track âm thanh')&&!html.includes('MP4 không có track âm thanh'));
  h.context.api=async(path,method,body)=>{
    h.calls.push({path,method});
    if(path==='/projects')return structuredClone(body);
    if(path==='/assets')return [{...photo,name:'Unrelated change from another request'}, {...clip,has_audio:false,ai_generated:true}];
    throw Error('Unexpected API request: '+path);
  };
  await h.context.actions['flow-save']();
  assert(h.context.window.flowPage(studio).includes('MP4 không có track âm thanh'));
  assert.equal(h.context.assets.find(asset=>asset.id===clip.id).ai_generated,true,'saved Flow metadata must be refreshed for downstream publication');
  assert.equal(h.context.assets.find(asset=>asset.id===photo.id).name,photo.name,'refresh must only update the attached Flow asset');
  h.context.assets.find(asset=>asset.id===clip.id).ai_generated=false;
  h.context.api=async(path,method,body)=>{if(path==='/projects')return structuredClone(body);throw Error('Metadata unavailable');};
  await h.context.actions['flow-save']();
  assert.equal(h.context.assets.find(asset=>asset.id===clip.id).ai_generated,true,'confirmed save must keep AI disclosure accurate even if refresh fails');

  h=harness();
  h.input.files=[{name:'image.jpg',size:2048}];
  await assert.rejects(h.context.actions['flow-import-video'](),/Chọn tệp MP4/);
  assert.equal(h.calls.length,0);
  h.input.files=[{name:'big.mp4',size:100*1048576+1}];
  await assert.rejects(h.context.actions['flow-import-video'](),/Chọn tệp MP4/);
  assert.equal(h.calls.length,0);
  h.context.draft.fields['URL dự án Google Flow']='https://evil.example/';
  await assert.rejects(h.context.actions['flow-save'](),/URL dự án cần/);
  assert.equal(h.calls.length,0);

  h=harness();
  h.context.api=async(path)=>{h.calls.push({path});if(path==='/assets')return structuredClone(clip);throw Error('Save unavailable');};
  await assert.rejects(h.context.actions['flow-import-video'](),/chưa xác nhận việc gắn/);
  assert.equal(h.context.draft.video_id,'','failed project save must not claim attachment');
  assert.equal(h.context.projects[0].video_id,'');
  assert(h.context.assets.some(item=>item.id===clip.id),'uploaded asset should remain available for retry');
  assert(!h.notices.some(text=>text.includes('Đã nhập MP4 và gắn')));

  h=harness();
  h.context.draft.fields['Ý tưởng']='Unsaved text must survive a stale-revision conflict';
  const conflictDraft=structuredClone(h.context.draft),conflictSaved=structuredClone(h.context.projects);
  const conflictMessage='Dự án đã thay đổi. Tải lại và đối chiếu trước khi lưu.';
  h.context.api=async(path,method,body)=>{
    h.calls.push({path,method,body:body instanceof h.context.FormData?body:structuredClone(body)});
    if(path==='/assets'&&method==='POST')return structuredClone(clip);
    assert.equal(body.revision,fixture.revision);
    throw Error(conflictMessage);
  };
  await assert.rejects(h.context.actions['flow-import-video'](),error=>error.message.includes(conflictMessage));
  assert.deepEqual(h.context.draft,conflictDraft,'a rejected attachment must preserve local edits and old revision');
  assert.deepEqual(h.context.projects,conflictSaved,'a rejected attachment must not replace the saved project cache');
  assert(h.context.assets.some(asset=>asset.id===clip.id),'the uploaded file must remain available after409');
  assert.equal(h.input.disabled,false);

  h=harness();
  let finishUpload;
  h.context.api=(path)=>{h.calls.push({path});return new Promise(resolve=>{finishUpload=resolve;});};
  const pending=h.context.actions['flow-import-video']();
  assert.equal(h.controls['#studio-form [name="video_id"]'].disabled,true,'video selection stays fixed while an import is pending');
  h.context.draft={...structuredClone(fixture),id:'another-project'};
  h.form.dataset.project='another-project';
  finishUpload(structuredClone(clip));
  await pending;
  assert.equal(h.controls['#studio-form [name="video_id"]'].disabled,false,'video selection is restored after import');
  assert.deepEqual(h.calls.map(call=>call.path),['/assets'],'navigation during upload must not save into a different project');
  assert.equal(h.context.draft.video_id,'');
  assert(h.notices.some(text=>text.includes('Mở lại dự án Google Flow ban đầu')));

  h=harness();
  let finishSave;
  h.context.api=async(path,method,body)=>{
    h.calls.push({path,body:structuredClone(body)});
    if(path==='/assets'&&method==='POST')return structuredClone(clip);
    if(path==='/assets')return structuredClone(h.context.assets);
    return new Promise(resolve=>{finishSave=()=>resolve({...structuredClone(body),revision:'b'.repeat(64)});});
  };
  const saving=h.context.actions['flow-import-video']();
  await new Promise(resolve=>setImmediate(resolve));
  assert(finishSave,'attachment save should have started');
  h.context.draft.fields['Ý tưởng']='New edit while saving';
  finishSave();
  await saving;
  assert.equal(h.context.draft.fields['Ý tưởng'],'New edit while saving');
  assert.equal(h.context.draft.video_id,clip.id);
  assert.equal(h.context.draft.revision,'b'.repeat(64),'the local edits must use the successful attachment revision on next save');
  assert.equal(h.context.projects[0].revision,'b'.repeat(64));
  assert.equal(h.context.projects[0].fields['Ý tưởng'],fixture.fields['Ý tưởng']);
  assert(h.notices.some(text=>text.includes('chỉnh sửa vừa nhập')));

  // Audio checks are explicit read-only measurements, scoped to the asset.
  const signal = {asset_id:clip.id,has_audio:true,status:'signal',mean_dbfs:-22.3,peak_dbfs:-12.5,
    silence_seconds:0.5,silence_fraction:0.0625,analyzed_seconds:8,source_duration:8,complete:true,
    threshold_dbfs:-50,checked_at:'2026-12-09T02:00:00+00:00',
    note:'Có tín hiệu không xác nhận có lời nói, ngôn ngữ hoặc chất lượng nghe.'};
  function withAudio() {
    const ctx=harness();
    ctx.context.assets.push(structuredClone(clip));
    ctx.context.draft.video_id=clip.id;
    ctx.context.projects[0].video_id=clip.id;
    return ctx;
  }
  h=withAudio();
  html=h.context.window.flowPage(studio);
  assert(html.includes('data-action="flow-check-audio"'));
  assert.equal(h.calls.length,0,'rendering a page must never automatically analyze the file');
  const draftBefore=JSON.stringify(h.context.draft);
  h.context.api=async(path,method)=>{h.calls.push({path,method});return structuredClone(signal);};
  await h.context.actions['flow-check-audio']();
  assert.deepEqual(h.calls,[{path:'/assets/flow-clip/audio-check',method:'POST'}]);
  assert.equal(JSON.stringify(h.context.draft),draftBefore,'checking audio must not save or alter draft/affiliate fields');
  assert.equal(h.opened.length,0,'checking must not open a rendering or dubbing step');
  html=h.context.window.flowPage(studio);
  assert(html.includes('Phát hiện tín hiệu âm thanh')&&html.includes('-22.3 dBFS'));
  assert(html.includes('không xác nhận có lời nói, ngôn ngữ'));
  assert(!html.includes('Kết quả chưa bao phủ toàn bộ clip'));

  h=withAudio();
  h.context.api=async()=>({...signal,analyzed_seconds:60,source_duration:90,complete:false,
    note:'<img src=x onerror=bad()> Kiểm tra phần clip đã đo.'});
  await h.context.actions['flow-check-audio']();
  html=h.context.window.flowPage(studio);
  assert(html.includes('Kết quả chưa bao phủ toàn bộ clip'));
  assert(html.includes('&lt;img src=x onerror=bad()&gt;')&&!html.includes('<img src=x onerror=bad()>'));

  for (const status of ['silence','no_audio','unknown']) {
    h=withAudio();
    const result={...signal,status};
    if(status==='silence') Object.assign(result,{peak_dbfs:-91,mean_dbfs:-91,silence_seconds:8,silence_fraction:1});
    else Object.assign(result,{has_audio:status==='no_audio'?false:null,mean_dbfs:null,peak_dbfs:null,
      silence_seconds:null,silence_fraction:null,analyzed_seconds:0,complete:status==='no_audio'});
    h.context.api=async()=>result;
    await h.context.actions['flow-check-audio']();
    html=h.context.window.flowPage(studio);
    assert(!html.includes('Phát hiện tín hiệu âm thanh'));
    assert(html.includes({silence:'Âm thanh dưới ngưỡng đo',no_audio:'Không có track âm thanh',unknown:'Chưa xác định được âm thanh'}[status]));
    if(status==='no_audio') assert(h.nodes['flow-audio-status'].innerHTML.includes('Mở Lồng tiếng video'));
  }

  h=withAudio();
  let finishAudio;
  h.context.api=(path,method)=>{h.calls.push({path,method});return new Promise(resolve=>{finishAudio=resolve;});};
  const checking=h.context.actions['flow-check-audio']();
  await h.context.actions['flow-check-audio']();
  assert.equal(h.calls.length,1,'double click must not launch another server process');
  assert(h.nodes['flow-audio-check'].innerHTML.includes('disabled'));
  const another={...clip,id:'another-clip',file:'another.mp4',url:'/media/assets/another.mp4'};
  h.context.assets.push(another);
  h.context.draft={...structuredClone(fixture),id:'another-project',video_id:another.id};
  h.form.dataset.project='another-project';
  h.context.draft.fields['Ý tưởng']='New unsaved edits';
  finishAudio(structuredClone(signal));
  await checking;
  assert.equal(h.context.draft.id,'another-project');
  assert.equal(h.context.draft.video_id,another.id);
  assert.equal(h.context.draft.fields['Ý tưởng'],'New unsaved edits');
  assert(!h.nodes['flow-audio-check'].innerHTML.includes('Phát hiện tín hiệu âm thanh'),'old response must not appear under another clip');
  assert(!h.nodes['flow-audio-check'].innerHTML.includes('disabled'),'new clip check should be available once previous request ends');
  h.context.draft={...structuredClone(fixture),video_id:clip.id};
  h.form.dataset.project=projectId;
  assert(h.context.window.flowPage(studio).includes('Phát hiện tín hiệu âm thanh'),'returning to the checked asset may reuse its own result');
  assert.equal(h.calls.length,1,'navigation must not automatically request another check');

  h=withAudio();
  h.context.api=()=>new Promise(resolve=>{finishAudio=resolve;});
  const leaving=h.context.actions['flow-check-audio']();
  h.context.draft={id:'clip-project',studio:'clip',video_id:clip.id};
  h.form.dataset={studio:'clip',project:'clip-project'};
  h.nodes['flow-audio-check'].innerHTML='Unrelated page content';
  finishAudio(structuredClone(signal));
  await leaving;
  assert.equal(h.nodes['flow-audio-check'].innerHTML,'Unrelated page content','a late reply must not update a different studio');

  h=withAudio();
  h.context.api=async(path)=>{h.calls.push({path});throw Error('private server path /storage/private.mp4');};
  await h.context.actions['flow-check-audio']();
  html=h.context.window.flowPage(studio);
  assert(html.includes('Chưa nhận được kết quả kiểm tra âm thanh'));
  assert(!html.includes('/storage/private.mp4')&&!html.includes('Phát hiện tín hiệu âm thanh'));
  assert(!h.nodes['flow-audio-check'].innerHTML.includes('disabled'));
  h.context.api=async(path)=>{h.calls.push({path});return {...signal,asset_id:'wrong-asset'};};
  await h.context.actions['flow-check-audio']();
  assert.equal(h.calls.length,2,'retry happens only after another explicit click');
  assert(!h.context.window.flowPage(studio).includes('Phát hiện tín hiệu âm thanh'),'a mismatched asset response must be rejected');

  process.stdout.write('Flow UI: boundaries, legacy content, MP4 attachment, local audio checks and stale async guards passed.\n');
}
main().catch(error=>{process.stderr.write(String(error.stack||error)+'\n');process.exitCode=1;});
