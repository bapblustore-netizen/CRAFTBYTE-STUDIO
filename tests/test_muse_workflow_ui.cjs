'use strict';
// No browser, providers, model downloads or actual generation requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('dist/muse-workflow.js','utf8');
const fields = ['Tên ý tưởng','Prompt Muse','Lời thoại','Bối cảnh đời thường','URL dự án Muse','Ghi chú lần thử'];
const id='11111111-1111-4111-8111-111111111111',root='22222222-2222-4222-8222-222222222222';
const photo={id:'photo',kind:'image',file:'photo.jpg',url:'/media/assets/photo.jpg',name:'Sản phẩm thật.jpg'};
const video={id:'muse-clip',kind:'video',file:'muse-clip.mp4',url:'/media/assets/muse-clip.mp4',name:'Muse clip.mp4',has_audio:true};
const fixture={id,root_id:root,studio:'muse',title:'Ý tưởng <script>bad</script>',revision:'a'.repeat(64),ratio:'9:16',
  brand:'bapblustore',style:'minimal',voice:'none',image_id:photo.id,video_id:'',
  fields:{[fields[0]]:'Ý tưởng <script>bad</script>','Tên video':'Tiêu đề cũ','Ý tưởng hình ảnh':'Ý tưởng cũ <img src=x onerror=bad()>','Ý tưởng':'Giữ ghi chú cũ.',
    'URL nguồn':'https://shopee.vn/product/1/2','Link sản phẩm':'https://shopee.vn/product/1/2','Link affiliate':'https://s.shopee.vn/approved-affiliate'},
  scenes:[{title:'Cảnh cũ',text:'Lời đã soạn không được mất.',duration:8,image_id:photo.id}],product_data:{shop_id:'1',item_id:'2'}};
const clone=value=>structuredClone(value);
const signal={asset_id:video.id,has_audio:true,status:'signal',mean_dbfs:-20,peak_dbfs:-12,silence_seconds:.5,
  silence_fraction:.0625,analyzed_seconds:8,source_duration:8,complete:true,threshold_dbfs:-50,
  checked_at:'2026-12-09T03:00:00Z',note:'Có tín hiệu không xác nhận lời nói hoặc tiếng Việt.'};

function harness() {
  const calls=[],notices=[],copied=[],downloads=[],opened=[],events={};
  const form={dataset:{studio:'muse',project:id}};
  const file={files:[{name:'muse.mp4',size:4096}],disabled:false,value:'muse.mp4'};
  const link={href:'',removeAttribute(key){delete this[key];},setAttribute(key,value){this[key]=value;}};
  const nodes={'studio-form':form,'muse-web-file':file,'muse-web-return-status':{textContent:''},
    'muse-web-image':{innerHTML:''},'muse-web-video':{innerHTML:''},'muse-web-audio-result':{innerHTML:''},
    'muse-web-brief':{value:''},'muse-web-open':link,'muse-web-url-error':{textContent:''}};
  const controls={'#studio-form [name="f1"]':{value:''},'#studio-form [name="f2"]':{value:''},'#studio-form [name="f3"]':{value:''},
    '#studio-form [name="video_id"]':{disabled:false,innerHTML:''},'[data-action="muse-web-import"]':{disabled:false}};
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  class FormData { constructor(){this.values=[];} append(...args){this.values.push(args);} }
  const context=vm.createContext({window:{},URL,Date,JSON,Object,Array,String,Number,Boolean,structuredClone,FormData,
    document:{getElementById:id=>nodes[id]||null,querySelector:selector=>controls[selector]||null,addEventListener:(name,fn)=>(events[name]||=[]).push(fn)},
    navigator:{clipboard:{writeText:async text=>copied.push(text)}},assets:[clone(photo)],projects:[clone(fixture)],draft:clone(fixture),
    local:true,museSource:'',actions:{'open-video-publication':button=>opened.push(['publication',button.dataset.videoSource])},
    catalog:[{id:'muse',fields}],syncDraft:()=>{},requireLocal:()=>true,
    makeDraft:studio=>({id:'new-project',studio,title:'Ý tưởng mới',fields:{},ratio:'9:16',image_id:'',video_id:'',scenes:[],voice:'none'}),
    draftSignature:project=>{const {updated,revision,...content}=project;return JSON.stringify(content);},
    heading:(_label,title,description)=>'<h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>',esc:escape,
    button:(label,action,cls='',extra='')=>'<button class="'+cls+'" data-action="'+action+'" '+extra+'>'+label+'</button>',
    museApiPage:()=>'<form id="muse-job-form"><button data-action="create-muse-job">Legacy API action</button></form>',
    projectSteps:project=>'<section id="linked-project-steps">'+escape(project.root_id||project.id)+'</section>',
    toast:text=>notices.push(text),download:(...args)=>downloads.push(args),render:async()=>{},persist:()=>{},sidebar:()=>{},
    openLinkedStep:async(...args)=>opened.push(args)});
  context.api=async(path,method,body)=>{
    calls.push({path,method,body:body instanceof FormData?body:clone(body)});
    if(path==='/assets'&&method==='POST')return clone(video);
    if(path==='/assets')return clone(context.assets);
    if(path==='/projects')return {...clone(body),revision:'b'.repeat(64)};
    if(path==='/assets/'+video.id+'/audio-check')return clone(signal);
    throw Error('Unexpected endpoint '+path);
  };
  context.saveDraft=async()=>{
    const source=clone(context.draft),signature=context.draftSignature(source);
    const saved=await context.api('/projects','POST',source);
    if(context.draft?.id===source.id){
      if(context.draftSignature(context.draft)===signature)context.draft=saved;
      else context.draft.revision=saved.revision;
    }
    const index=context.projects.findIndex(project=>project.id===saved.id);
    if(index<0)context.projects.unshift(clone(saved));else context.projects[index]=clone(saved);
    return saved;
  };
  vm.runInContext(code,context);
  return {context,run:source=>vm.runInContext(source,context),calls,notices,copied,downloads,opened,events,nodes,controls,file,form};
}

async function main() {
  const configured=JSON.parse(fs.readFileSync('dist/catalog.json','utf8')).find(item=>item.id==='muse');
  assert.deepEqual(configured.fields,fields,'form field indexes must match the shared catalog');
  assert.equal(configured.engine,'external','preparation must not become a slideshow/render job');
  let h=harness(),html=h.context.window.museWorkflowPage();
  for(let i=0;i<6;i++)assert(html.includes('name="f'+i+'"'));
  assert(html.includes('data-studio="muse"')&&html.includes('data-project="'+id+'"'));
  assert(html.includes('Ý tưởng cũ &lt;img')&&!html.includes('<script>bad'));
  assert(html.includes('Lời đã soạn không được mất.'));
  assert(html.includes('số token hiển thị không chứng minh video được miễn phí'));
  assert(html.includes('Chưa nhập MP4')&&!html.includes('Đã gắn MP4 vào dự án'));
  assert(html.includes('<details class="panel"><summary>Tích hợp API Muse'));
  assert.equal((html.match(/id="linked-project-steps"/g)||[]).length,1,'linked project navigation renders exactly once');
  assert(!html.includes('<details open')&&!html.includes('data-action="run"'));
  assert.equal(h.calls.length,0,'page load must not contact providers or analyze audio');
  assert.equal(h.context.draft.fields['Tên video'],fixture.fields['Tên video']);

  for(const value of ['https://muse.ai/','https://muse.ai:443/project/123','https://muse.ai/chat/abc']){
    h.context.testValue=value;assert(h.run('museWebUrl(testValue)'));
  }
  assert.equal(h.run('museWebUrl("")'),'https://muse.ai/');
  for(const value of ['http://muse.ai/','https://muse.ai.evil.test/','https://evil.test/','https://user:pass@muse.ai/',
    'https://muse.ai:444/','https://muse.ai/?token=secret','https://muse.ai/#chat',' https://muse.ai/',
    'https://muse.ai/\\evil','https://muse.ai/%0a','javascript:alert(1)']){
    h.context.testValue=value;assert.equal(h.run('museWebUrl(testValue)'),'','accepted unsafe URL '+value);
  }
  h.context.assets.push({...video,url:'https://evil.test/video.mp4'});
  h.context.draft.video_id=video.id;
  assert(h.context.window.museWorkflowPage().includes('MP4 đã chọn không còn'));

  h=harness();
  h.context.draft.fields[fields[2]]='Câu tiếng Việt đã được chủ duyệt.';
  h.context.draft.fields[fields[3]]='Góc phòng do chủ chọn.';
  h.context.actions['muse-web-home-template']();
  const template=h.context.draft.fields[fields[1]];
  assert(template.includes('Một cảnh quay liên tục')&&template.includes('ÂM THANH GỐC'));
  assert(template.includes('collage')&&template.includes('không tự đoán là một bộ'));
  assert(template.includes('Không bịa trải nghiệm')&&template.includes('không tự nâng gói'));
  assert.equal(h.context.draft.fields[fields[2]],'Câu tiếng Việt đã được chủ duyệt.');
  assert.equal(h.context.draft.fields[fields[3]],'Góc phòng do chủ chọn.');
  assert.throws(()=>h.context.actions['muse-web-pet-template'](),/Prompt đang có nội dung/);
  h.context.draft.fields[fields[2]]='Câu mới nhất để đọc.';
  await h.context.actions['muse-web-copy']();
  assert(h.copied[0].includes('Câu mới nhất để đọc.')&&!h.copied[0].includes('Câu tiếng Việt đã được chủ duyệt.'));
  assert(h.copied[0].includes('Góc phòng do chủ chọn.'));
  assert(!h.copied[0].includes(fixture.fields['Link affiliate']),'affiliate belongs in caption, not generation prompt');
  assert.equal(h.calls.length,0,'templates and copy must not save or generate');
  await h.context.actions['muse-web-export']();
  assert.deepEqual(h.calls.map(call=>call.path),['/projects']);
  const exported=JSON.parse(h.downloads[0][1]).project;
  assert.equal(exported.root_id,root);assert.equal(exported.fields['Link affiliate'],fixture.fields['Link affiliate']);
  assert.deepEqual(exported.scenes,fixture.scenes);assert.deepEqual(exported.product_data,fixture.product_data);
  assert.equal(exported.fields['Ý tưởng hình ảnh'],fixture.fields['Ý tưởng hình ảnh']);
  h=harness();h.context.actions['muse-web-pet-template']();
  assert(h.context.draft.fields[fields[1]].includes('không tự thêm cảnh cho ăn'));

  // Existing linked-step handoff is additive and never treats an old Flow clip
  // as a newly generated Muse output.
  h=harness();
  const source={...clone(fixture),studio:'product',video_id:'old-flow-clip'};
  h.context.projects=[source];h.context.draft=source;h.context.museSource=source.id;
  html=h.context.window.museWorkflowPage();
  assert.equal(h.context.draft.studio,'muse');assert.equal(h.context.draft.root_id,root);
  assert.equal(h.context.draft.image_id,photo.id);assert.equal(h.context.draft.video_id,'');
  assert.equal(h.context.draft.fields['Link affiliate'],fixture.fields['Link affiliate']);
  assert.deepEqual(h.context.draft.product_data,fixture.product_data);assert.equal(source.video_id,'old-flow-clip');
  assert.equal(h.calls.length,0,'preparing a linked draft must not save over its source');

  h=harness();
  await h.context.actions['muse-web-import']();
  assert.deepEqual(h.calls.map(call=>call.path),['/assets','/projects','/assets']);
  const saved=h.calls.find(call=>call.path==='/projects').body;
  assert.equal(saved.revision,'a'.repeat(64));assert.equal(saved.video_id,video.id);
  assert.equal(saved.root_id,root);assert.deepEqual(saved.fields,fixture.fields);assert.deepEqual(saved.scenes,fixture.scenes);
  assert.equal(h.context.draft.revision,'b'.repeat(64));
  assert.equal(h.context.assets.find(item=>item.id===video.id).ai_generated,true);
  assert.equal(h.file.disabled,false);assert.equal(h.controls['#studio-form [name="video_id"]'].disabled,false);
  html=h.context.window.museWorkflowPage();assert(html.includes('Đã gắn MP4 vào dự án')&&html.includes('có track âm thanh'));
  await h.context.actions['muse-web-clip']();await h.context.actions['muse-web-dubbing']();
  assert.deepEqual(h.opened,[['clip',''],['dubbing','']]);
  await h.context.actions['muse-web-publication']();
  assert.deepEqual(h.opened[2],['publication','asset/'+video.id]);
  assert(h.calls.every(call=>['/assets','/projects'].includes(call.path)),'handoffs must not render, generate or publish');

  h=harness();h.file.files=[{name:'invalid.jpg',size:8}];
  await assert.rejects(h.context.actions['muse-web-import'](),/Chọn MP4/);assert.equal(h.calls.length,0);
  h=harness();h.context.api=async(path,method)=>{h.calls.push({path,method});if(path==='/assets')return clone(video);throw Error('Dự án đã thay đổi (409).');};
  await assert.rejects(h.context.actions['muse-web-import'](),/chưa xác nhận gắn/);
  assert.equal(h.context.draft.video_id,'');assert.equal(h.context.draft.revision,'a'.repeat(64));
  assert(h.context.assets.some(item=>item.id===video.id),'uploaded video must stay available after revision conflict');
  assert(!h.notices.some(text=>text.includes('Đã nhập MP4 và gắn')));

  h=harness();let finishUpload;
  h.context.api=(path)=>{h.calls.push({path});return new Promise(resolve=>{finishUpload=resolve;});};
  const uploading=h.context.actions['muse-web-import']();
  await h.context.actions['muse-web-import']();assert.equal(h.calls.length,1,'double upload blocked');
  h.context.draft={...clone(fixture),id:'another-project'};h.form.dataset.project='another-project';
  finishUpload(clone(video));await uploading;
  assert.deepEqual(h.calls.map(call=>call.path),['/assets']);assert.equal(h.context.draft.video_id,'');
  assert(h.notices.some(text=>text.includes('ý tưởng Muse ban đầu')));

  h=harness();let finishSave;
  h.context.api=async(path,method,body)=>{
    h.calls.push({path,method});
    if(path==='/assets'&&method==='POST')return clone(video);
    if(path==='/assets')return clone(h.context.assets);
    return new Promise(resolve=>{finishSave=()=>resolve({...clone(body),revision:'b'.repeat(64)});});
  };
  const attaching=h.context.actions['muse-web-import']();await new Promise(resolve=>setImmediate(resolve));
  h.context.draft.fields[fields[2]]='Lời mới khi đang lưu';finishSave();await attaching;
  assert.equal(h.context.draft.fields[fields[2]],'Lời mới khi đang lưu');assert.equal(h.context.draft.revision,'b'.repeat(64));
  assert.equal(h.context.draft.video_id,video.id);assert(h.notices.some(text=>text.includes('chỉnh sửa vừa nhập')));

  h=harness();h.context.assets.push(clone(video));h.context.draft.video_id=video.id;
  await h.context.actions['muse-web-audio']();
  assert.deepEqual(h.calls.map(call=>call.path),['/assets/muse-clip/audio-check']);
  html=h.context.window.museWorkflowPage();assert(html.includes('Phát hiện tín hiệu âm thanh')&&html.includes('không xác nhận'));
  h.context.api=async()=>({...signal,status:'silence',mean_dbfs:-91,peak_dbfs:-91,silence_seconds:8,silence_fraction:1,note:'<script>bad</script>'});
  await h.context.actions['muse-web-audio']();html=h.context.window.museWorkflowPage();
  assert(html.includes('Âm thanh dưới ngưỡng đo')&&html.includes('&lt;script&gt;bad&lt;/script&gt;'));
  assert(!html.includes('<script>bad'));
  h.context.api=async()=>({...signal,analyzed_seconds:60,source_duration:90,complete:false});
  await h.context.actions['muse-web-audio']();assert(h.context.window.museWorkflowPage().includes('Chưa kiểm tra toàn bộ clip'));
  for(const status of ['no_audio','unknown']){
    h.context.api=async()=>({...signal,status,has_audio:status==='no_audio'?false:null,mean_dbfs:null,peak_dbfs:null,
      silence_seconds:null,silence_fraction:null,analyzed_seconds:0,complete:status==='no_audio'});
    await h.context.actions['muse-web-audio']();html=h.context.window.museWorkflowPage();
    assert(html.includes(status==='no_audio'?'Không có track âm thanh':'Chưa xác định được âm thanh'));
    assert(!html.includes('Phát hiện tín hiệu âm thanh'));
  }

  h=harness();h.context.assets.push(clone(video));h.context.draft.video_id=video.id;let finishAudio;
  h.context.api=path=>{h.calls.push({path});return new Promise(resolve=>{finishAudio=resolve;});};
  const checking=h.context.actions['muse-web-audio']();await h.context.actions['muse-web-audio']();assert.equal(h.calls.length,1);
  const other={...video,id:'other-video',file:'other.mp4',url:'/media/assets/other.mp4'};
  h.context.assets.push(other);h.context.draft.video_id=other.id;finishAudio(clone(signal));await checking;
  assert(!h.nodes['muse-web-audio-result'].innerHTML.includes('Phát hiện tín hiệu âm thanh'));
  assert.equal(h.context.draft.video_id,other.id);
  h.context.api=async()=>{throw Error('/private/file.mp4');};await h.context.actions['muse-web-audio']();
  html=h.context.window.museWorkflowPage();assert(html.includes('Chưa nhận được kết quả')&&!html.includes('/private/file.mp4'));
  h.context.api=async()=>({...signal,asset_id:video.id});await h.context.actions['muse-web-audio']();
  assert(!h.context.window.museWorkflowPage().includes('Phát hiện tín hiệu âm thanh'),'response for a different asset must be rejected');

  h=harness();h.context.assets.push(clone(video));h.context.draft.video_id=video.id;
  h.context.api=async(path,method,body)=>{if(path==='/projects')return {...clone(body),revision:'b'.repeat(64)};throw Error('Asset refresh failed');};
  await h.context.actions['muse-web-save']();
  assert.equal(h.context.assets.find(asset=>asset.id===video.id).ai_generated,true,'confirmed save preserves the AI disclosure flag if metadata refresh fails');
  assert.equal(h.context.assets.find(asset=>asset.id===photo.id).name,photo.name);

  h=harness();h.context.assets.push(clone(video));h.context.draft.video_id=video.id;
  h.context.api=async(path,method,body)=>path==='/projects'?new Promise(resolve=>{finishSave=()=>resolve({...clone(body),revision:'b'.repeat(64)});}):clone(h.context.assets);
  const preparing=h.context.actions['muse-web-publication']();
  h.context.draft={...clone(fixture),id:'another-project'};h.form.dataset.project='another-project';
  finishSave();await preparing;
  assert.equal(h.opened.length,0,'late save must not navigate away from a different project to publication');

  // Provider API remains a deliberate, closed optional section; fallback still
  // works if the new module fails to load.
  const connections=fs.readFileSync('dist/connections.js','utf8');
  const hook=connections.match(/function musePage\(\)\{[^\n]+\}/)[0];
  const fallback=vm.createContext({window:{},museApiPage:()=> 'legacy'});
  vm.runInContext(hook,fallback);assert.equal(fallback.musePage(),'legacy');
  fallback.window.museWorkflowPage=()=> 'web';assert.equal(fallback.musePage(),'web');
  console.log('Muse web UI passed: truthful capability state, safe URLs, drafts/prompts, real MP4 return, revision/navigation races and audio checks.');
}
main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
