'use strict';
// Exercise the shared UI as loaded together: event listeners, new projects,
// portable imports, and publication captions must preserve the user's work.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const listeners={};
const nodes={};
let activeElement;
function node(extra={}){
 const attributes=new Map(),classes=new Set();
 return {disabled:false,dataset:{},innerHTML:'',hidden:false,
  insertAdjacentHTML(position,html){this.innerHTML=position==='afterbegin'?html+this.innerHTML:this.innerHTML+html;},remove(){},showModal(){this.open=true;},close(){this.open=false;},
  setAttribute:(name,value)=>attributes.set(name,String(value)),getAttribute:name=>attributes.get(name),removeAttribute:name=>attributes.delete(name),
  classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name),toggle(name,force){const on=force??!classes.has(name);if(on)classes.add(name);else classes.delete(name);return on;}},
  focus(){activeElement=this;},querySelector:()=>null,querySelectorAll:()=>[],...extra};
}
for(const id of ['#sidebar','#menu-button','#nav-backdrop','#skip-content','#theme-button','#main','#toast','#mode-badge','#modal','#modal-body','#breadcrumb','#scenes'])nodes[id]=node();
const firstLink=node(),lastLink=node();
nodes['#sidebar'].querySelector=()=>firstLink;
nodes['#sidebar'].querySelectorAll=()=>[firstLink,lastLink];
const media={matches:false,addEventListener(){}};
const document={body:node(),documentElement:{dataset:{}},get activeElement(){return activeElement;},querySelector:selector=>nodes[selector]||null,querySelectorAll:()=>[],addEventListener(name,handler){(listeners[name]??=[]).push(handler);}};
class FormDataFixture{constructor(form){this.values=form?.values||{};}get(key){return this.values[key]??null;}has(key){return key in this.values;}append(key,value){this.values[key]=value;}}
const context=vm.createContext({document,crypto,structuredClone,TextEncoder,URL,Intl,FormData:FormDataFixture,
 window:{matchMedia:()=>media,addEventListener(){},scrollTo(){}},location:{hash:'#home'},history:{replaceState(){}},
 localStorage:{getItem:()=>null,setItem(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},
 navigator:{clipboard:{writeText:async()=>{}}},speechSynthesis:{cancel(){},speak(){}},SpeechSynthesisUtterance:class{},
});
vm.runInContext(fs.readFileSync('dist/app.js','utf8'),context);
vm.runInContext(fs.readFileSync('dist/connections.js','utf8'),context);
const run=code=>vm.runInContext(code,context);
const originalApi=run('api');
const plain=value=>JSON.parse(JSON.stringify(value));
run("catalog=[{id:'product',title:'Video bán hàng',group:'video',engine:'slideshow',fields:['Tên sản phẩm','Link sản phẩm','Link affiliate']},{id:'flow',title:'Google Flow',group:'creative',engine:'planning',fields:['Tên kịch bản','Ý tưởng']}];navigate=id=>{current=id;};toast=message=>messages.push(message);");
context.messages=[];

(async()=>{
 // New must never reuse a saved product's UUID, including from the library.
 run("draft={...makeDraft('product'),id:'original',title:'Sản phẩm gốc',revision:'a'.repeat(64),fields:{'Tên sản phẩm':'Sản phẩm gốc'}};projects=[structuredClone(draft)];");
 await run('actions.new()');
 assert.notEqual(run('draft.id'),'original');
 assert.equal(run('draft.title'),'');
 assert.equal(run("'revision' in draft"),false,'new IDs must not inherit an old revision');
 assert.equal(run('projects[0].title'),'Sản phẩm gốc');
 // Starting a new project from an editor keeps the work already typed.
 nodes['#studio-form']=node({dataset:{studio:'product',project:'original'},values:{f0:'Nội dung vừa sửa',f1:'https://shopee.vn/product/1/2',f2:'https://s.shopee.vn/example'}});
 run("draft=structuredClone(projects[0]);");
 await run('actions.new()');
 assert.equal(run('projects.find(p=>p.id==="original").title'),'Nội dung vừa sửa');
 assert.notEqual(run('draft.id'),'original');
 delete nodes['#studio-form'];

 // Import creates a copy, keeps non-catalog fields and metadata, and only keeps
 // media references that still resolve to the right kind in this library.
 context.exported={format:'craftbyte-project-v1',project:{id:'old-id',root_id:'root',studio:'product',title:'Bản xuất',fields:{'Tên sản phẩm':'Sản phẩm','URL nguồn':'https://shopee.vn/product/1/2','Link sản phẩm':'https://shopee.vn/product/1/2','Link affiliate':'https://s.shopee.vn/exact?sub_id=x','Ghi chú ngoài catalog':'Giữ nguyên'},brand:'bapblustore',accent:'#f4c85f',ratio:'16:9',style:'Đã chọn',voice:'elevenlabs:voice-1',image_id:'image',audio_id:'audio',video_id:'absent',scenes:[{title:'Cảnh 1',text:'Lời đã duyệt',duration:7.5,image_id:'image'},{title:'Cảnh 2',text:'Giữ lời',duration:8,image_id:'video'}],product_data:{price:null,source_url:'https://shopee.vn/product/1/2',variants:[{name:'Màu xanh',price:120000}]}}};
 run("assets=[{id:'image',kind:'image'},{id:'audio',kind:'audio'},{id:'video',kind:'video'}];projects.push({id:'root'});");
 context.exported.project.revision='a'.repeat(64);
 const imported=plain(run('importedProject(exported)'));
 assert.notEqual(imported.project.id,'old-id');
 assert.equal('revision' in imported.project,false,'an imported copy must not carry the original revision');
 assert.deepEqual(imported.project.fields,context.exported.project.fields);
 assert.deepEqual(imported.project.product_data,context.exported.project.product_data);
 for(const field of ['brand','accent','ratio','style','voice','root_id','image_id','audio_id'])assert.equal(imported.project[field],context.exported.project[field]);
 assert.equal(imported.project.scenes[0].duration,7.5);
 assert.equal(imported.project.scenes[0].image_id,'image');
 assert.equal(imported.project.scenes[1].image_id,'');
 assert.equal(imported.project.video_id,'');
 assert.equal(imported.missingAssets,2);
 assert.throws(()=>run('importedProject({...exported,project:{...exported.project,fields:{bad:[]}}})'),/trường nội dung/);
 assert.throws(()=>run('importedProject({...exported,project:{...exported.project,voice:"unknown-provider"}})'),/Giọng đọc/);
 assert.throws(()=>run('importedProject({...exported,project:{...exported.project,scenes:[{title:"A",text:"B",duration:0}]}})'),/thời lượng/);

 // A different delegated listener must not unlock an in-flight core action.
 let finish,calls=0;
 context.pendingSave=()=>{calls++;return new Promise(resolve=>{finish=resolve;});};
 run('actions.save=pendingSave;');
 const button=node({dataset:{action:'save'},closest(){return this;}});
 const event={target:button,preventDefault(){}};
 const pending=Promise.all(listeners.click.map(handler=>handler(event)));
 assert.equal(button.disabled,true);
 assert.equal(button.getAttribute('aria-busy'),'true');
 await Promise.all(listeners.click.map(handler=>handler(event)));
 assert.equal(calls,1,'duplicate clicks must not call the action again');
 finish();await pending;
 assert.equal(button.disabled,false);assert.equal(button.getAttribute('aria-busy'),undefined);
 context.pendingSave=async()=>{throw new Error('Lỗi máy chủ');};run('actions.save=pendingSave;');
 await Promise.all(listeners.click.map(handler=>handler(event)));
 assert.equal(button.disabled,false);assert.equal(context.messages.at(-1),'Lỗi máy chủ');

 // Caption sizing keeps the immutable affiliate URL/disclosure in full.
 context.captionItem={caption_body:'Nội dung dài '.repeat(400),caption_footer:'https://s.shopee.vn/exact?sub_id=bapblustore\nCó liên kết tiếp thị; người đăng có thể nhận hoa hồng.'};
 const caption=run('fitPublicationCaption(captionItem,2200)');
 assert(caption.length<=2200);assert(caption.endsWith(context.captionItem.caption_footer));
 const emojiCaption=run("fitPublicationCaption({caption_body:'A😀rest',caption_footer:'x'},6)");
 assert.equal(emojiCaption,'A…\n\nx','truncation must not split an emoji into an unpaired UTF-16 surrogate');
 assert.equal(Buffer.from(emojiCaption,'utf8').toString('utf8'),emojiCaption,'the caption must survive UTF-8 encoding unchanged');
 assert.equal(run('fitPublicationCaption({caption:"Caption đã duyệt"},2200)'),'Caption đã duyệt');
 assert.throws(()=>run('fitPublicationCaption({caption:"x".repeat(2201)},2200)'),/giữ nguyên link/);
 assert.throws(()=>run('fitPublicationCaption({caption_body:"A",caption_footer:"x".repeat(2201)},2200)'),/vượt giới hạn/);

 // A save finishing after navigation updates the saved record, not the new draft.
 let finishSave,sentProject;
 context.api=(path,method,payload)=>{assert.equal(path,'/projects');sentProject=structuredClone(payload);return new Promise(resolve=>{finishSave=resolve;});};
 run("local=true;draft={...makeDraft('product'),id:'save-source',title:'Dự án A',revision:'a'.repeat(64),fields:{'Tên sản phẩm':'Dự án A'}};projects=[];");
 assert.equal(run("draftSignature(draft)"),run("draftSignature({...draft,updated:'later',revision:'b'.repeat(64)})"),'server metadata must not count as content edits');
 const saving=run('saveDraft(true)');
 assert.equal(sentProject.revision,'a'.repeat(64),'save must send the revision the draft was based on');
 run("draft={...makeDraft('product'),id:'other-draft',title:'Dự án B',revision:'c'.repeat(64),fields:{'Tên sản phẩm':'Dự án B'}};");
 finishSave({...sentProject,revision:'b'.repeat(64)});await saving;
 assert.equal(run('draft.id'),'other-draft');assert.equal(run('projects[0].id'),'save-source');
 assert.equal(run('draft.revision'),'c'.repeat(64));assert.equal(run('projects[0].revision'),'b'.repeat(64));
 // Later edits in the same draft also survive the save response.
 run("draft={...makeDraft('product'),id:'save-source',title:'Dự án A',revision:'b'.repeat(64),fields:{'Tên sản phẩm':'Dự án A'}};");
 const savingEdited=run('saveDraft(true)');
 run("draft.fields['Ghi chú']='Sửa sau khi bấm lưu';");
 finishSave({...sentProject,revision:'c'.repeat(64)});await savingEdited;
 assert.equal(run("draft.fields['Ghi chú']"),'Sửa sau khi bấm lưu');
 assert.equal(run('draft.revision'),'c'.repeat(64),'new local edits must inherit the successful save revision');
 assert.equal(run("projects.find(p=>p.id==='save-source').fields['Ghi chú']"),undefined);
 const saveNewEdits=run('saveDraft(true)');
 assert.equal(sentProject.revision,'c'.repeat(64),'the next save must use the refreshed revision');
 finishSave({...sentProject,revision:'d'.repeat(64)});await saveNewEdits;

 // A real API 409 keeps the unsaved draft/cache and displays the backend guidance.
 context.originalTestApi=originalApi;
 const conflictMessage='Dự án đã thay đổi. Tải lại và đối chiếu trước khi lưu.';
 let conflictPayload;
 context.fetch=async(_url,options)=>{conflictPayload=JSON.parse(options.body);return {ok:false,status:409,json:async()=>({detail:conflictMessage})};};
 run("api=originalTestApi;actions.save=()=>saveDraft();draft.fields['Ghi chú']='Bản sửa cần giữ khi có xung đột';");
 const conflictSignature=run('draftSignature(draft)'),beforeConflictCache=plain(run('projects'));
 await Promise.all(listeners.click.map(handler=>handler(event)));
 assert.equal(conflictPayload.revision,'d'.repeat(64));
 assert.equal(run('draftSignature(draft)'),conflictSignature);
 assert.equal(run('draft.revision'),'d'.repeat(64));
 assert.deepEqual(plain(run('projects')),beforeConflictCache);
 assert.equal(context.messages.at(-1),conflictMessage);

 // AI responses stay with the request's project. Navigating during the initial
 // save must not cause the following /script request to use the new draft ID.
 let finishScript,scriptRequest;
 context.api=(path,method,payload)=>{
  if(path==='/projects'){sentProject=structuredClone(payload);return new Promise(resolve=>{finishSave=resolve;});}
  assert.equal(path,'/script');scriptRequest=payload;return new Promise(resolve=>{finishScript=resolve;});
 };
 run("health={openai_text:true,gemini_text:true};current='product';draft={...makeDraft('product'),id:'ai-source',title:'Kịch bản A',fields:{'Tên sản phẩm':'A'},scenes:[{title:'Cũ',text:'Nội dung gốc',duration:5}]};pendingScriptResults.clear();");
 const aiAfterSave=run('actions["ai-script"]()');
 run("navigationRevision++;draft={...makeDraft('product'),id:'ai-other',title:'Kịch bản B',fields:{'Tên sản phẩm':'B'},scenes:[{title:'B',text:'Đang sửa B',duration:5}]};");
 finishSave({...sentProject,revision:'e'.repeat(64)});
 for(let i=0;i<8&&!finishScript;i++)await Promise.resolve();
 assert.equal(scriptRequest.project_id,'ai-source');
 assert.equal(scriptRequest.expected_revision,'e'.repeat(64),'AI generation must bind to the saved project revision');
 const generated=[{title:'AI',text:'Kịch bản trả về',duration:8}];
 finishScript({scenes:generated});await aiAfterSave;
 assert.equal(run('draft.id'),'ai-other');assert.equal(run('draft.scenes[0].text'),'Đang sửa B');
 assert.equal(run('pendingScriptResults.size'),1);
 const retainedId=run('[...pendingScriptResults.keys()][0]');
 assert.equal(run('[...pendingScriptResults.values()][0].project_id'),'ai-source');
 context.resultButton={dataset:{scriptResult:retainedId}};
 assert.throws(()=>run('actions["apply-script-result"](resultButton)'),/Mở đúng dự án/);
 run("draft=structuredClone(projects.find(p=>p.id==='ai-source'));current='product';");
 run('actions["apply-script-result"](resultButton)');
 assert.equal(run('draft.scenes[0].text'),'Kịch bản trả về');assert.equal(run('pendingScriptResults.size'),0);

 // Editing during generation keeps the edited text and offers recovery. Gemini
 // uses the same path; an unchanged project can still receive its result normally.
 context.api=async(path,method,payload)=>{
  if(path==='/projects')return structuredClone(payload);
  scriptRequest=payload;return new Promise(resolve=>{finishScript=resolve;});
 };
 finishScript=null;const editedAi=run('actions["gemini-script"]()');
 for(let i=0;i<8&&!finishScript;i++)await Promise.resolve();
 assert.equal(scriptRequest.provider,'gemini');
 run("draft.scenes[0].text='Lời tự sửa khi đang chờ';");
 finishScript({scenes:generated});await editedAi;
 assert.equal(run('draft.scenes[0].text'),'Lời tự sửa khi đang chờ');assert.equal(run('pendingScriptResults.size'),1);
 run('pendingScriptResults.clear();');finishScript=null;
 const unchangedAi=run('actions["ai-script"]()');
 for(let i=0;i<8&&!finishScript;i++)await Promise.resolve();
 finishScript({scenes:generated});await unchangedAi;
 assert.equal(run('draft.scenes[0].text'),'Kịch bản trả về');assert.equal(run('pendingScriptResults.size'),0);

 // Planning is a save-only route. Legacy Flow scenes must never enqueue media.
 let savedPlanning=0;
 context.savePlanning=async()=>{savedPlanning++;return run('draft');};
 context.api=async()=>{throw new Error('Planning must not call media APIs');};
 run("draft={...makeDraft('flow'),title:'Flow nháp',scenes:[{title:'Cũ',text:'Cũ',duration:5}]};saveDraft=savePlanning;window.flowPage=studio=>'flow:'+studio.id;");
 assert.equal(run("studioPage(catalog.find(s=>s.id==='flow'))"),'flow:flow');
 await run('actions.run()');assert.equal(savedPlanning,1);

 // Closed mobile navigation is not keyboard focusable; Escape restores focus.
 media.matches=true;run('setSidebarOpen(false)');
 assert.equal(nodes['#sidebar'].inert,true);
 run('setSidebarOpen(true)');assert.equal(nodes['#sidebar'].inert,false);
 assert.equal(nodes['#menu-button'].getAttribute('aria-expanded'),'true');
 assert.equal(nodes['#nav-backdrop'].hidden,false);
 for(const handler of listeners.keydown)handler({key:'Escape',preventDefault(){}});
 assert.equal(nodes['#sidebar'].inert,true);assert.equal(nodes['#nav-backdrop'].hidden,true);
 assert.equal(activeElement,nodes['#menu-button']);

 // Expected-backend failures stay unavailable with a retry, never local preview.
 // The deploy host patch must still make the production origin expect a server.
 const appSource=fs.readFileSync('dist/app.js','utf8');
 const patchedSource=appSource.replace('&&!window.CRAFTBYTE_LOCAL',"&&!window.CRAFTBYTE_LOCAL&&location.origin!=='https://studio.craftbyte.asia'");
 const expectedExpression=patchedSource.match(/^ backendExpected=(.+);$/m)[1];
 assert.equal(vm.runInNewContext(expectedExpression,{window:{},location:{hostname:'studio.craftbyte.asia',origin:'https://studio.craftbyte.asia'}}),true);
 assert.equal(vm.runInNewContext(expectedExpression,{window:{},location:{hostname:'preview.example',origin:'https://preview.example'}}),false);
 const realCatalog=JSON.parse(fs.readFileSync('dist/catalog.json','utf8'));
 const fetches=[];let healthFails=true;
 context.AbortSignal={timeout:ms=>{assert.equal(ms,8000);return {};}};
 context.studioHelp={};context.videoPublicationPage=()=>'';context.campaignPage=()=>'';context.guide=()=>'';
 context.api=originalApi;context.window.CRAFTBYTE_LOCAL=true;
 context.location.hostname='studio.craftbyte.asia';context.location.origin='https://studio.craftbyte.asia';context.location.hash='#home';
 context.fetch=async path=>{
  fetches.push(path);
  if(path==='/api/health'&&healthFails)throw new Error('Timeout');
  const payload=path==='catalog.json'?realCatalog:path==='/api/health'?{app:'craftbyte-studio'}:path==='/api/integrations'?{accounts:[],muse_jobs:[],publish_jobs:[]}:path==='/api/projects'?[{id:'server-record',studio:'product',title:'Trên máy chủ',updated:'2026-12-08T00:00:00Z',scenes:[]}]:[];
  return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>payload};
 };
 run("projects=[{id:'keep-until-reconnected'}];saved.projects=[{id:'preview-record'}];");
 await run('boot()');
 assert.equal(run('startupUnavailable'),true);assert.equal(run('projects[0].id'),'keep-until-reconnected');
 assert(nodes['#main'].innerHTML.includes('retry-connection'));
 assert.equal(nodes['#mode-badge'].textContent,'Chưa kết nối máy chủ');
 await run("current='product';render();");assert(nodes['#main'].innerHTML.includes('Máy chủ chưa sẵn sàng'));
 healthFails=false;await run('actions["retry-connection"]()');
 assert.equal(run('startupUnavailable'),false,run('startupError'));assert.equal(run('local'),true);assert.equal(run('projects[0].id'),'server-record');
 assert.equal(nodes['#mode-badge'].textContent,'Máy chủ đã kết nối');
 context.window.CRAFTBYTE_LOCAL=false;context.location.hostname='preview.example';context.location.origin='https://preview.example';fetches.length=0;
 await run('boot()');
 assert.equal(run('local'),false);assert.equal(run('startupUnavailable'),false);assert(!fetches.includes('/api/health'));
 assert.equal(nodes['#mode-badge'].textContent,'BẢN XEM THỬ');
 assert.equal(fs.readFileSync('dist/app.js','utf8').split('&&!window.CRAFTBYTE_LOCAL').length-1,1,'deployment HOST_RULES needle must remain unique');
 // Soft-delete and restore go through the VPS. Cancelling must not write anything.
 nodes['#project-search']=node({value:''});
 nodes['#project-results']=node();
 nodes['#project-recovery']=node({isConnected:true});
 const trashCalls=[];
 context.confirm=()=>false;
 context.api=async(path,method,body)=>{
   if(path==='/story/drafts')return [{id:'a'.repeat(32),title:'Tấm gương',count:7,ratio:'4:5',created:new Date().toISOString()}];
   if(path==='/project-trash')return [{id:'trashed',title:'<script>',deleted_at:10,purge_at:1296010,expired:false}];
   trashCalls.push({path,method,body:plain(body)});
   return {purge_at:1296010};
 };
 run("current='library';local=true;projects=[{id:'test-id',title:'Gốc',studio:'product',revision:'test-revision'}];draft=projects[0];reloadData=async()=>{};render=async()=>{};");
 await run("loadProjectTrash()");
 assert.equal(run('projectCount()'),2);
 assert.equal((nodes['#project-results'].innerHTML.match(/data-action="trash-project"/g)||[]).length,2);
 assert(nodes['#project-recovery'].innerHTML.includes('&lt;script&gt;'));
 assert(nodes['#project-recovery'].innerHTML.includes('15 ngày'));
 await run("actions['trash-project']({dataset:{project:'test-id'}})");
 assert.equal(trashCalls.length,0);
 context.confirm=question=>question.includes('15 ngày')&&question.includes('Gốc');
 await run("actions['trash-project']({dataset:{project:'test-id'}})");
 assert.equal(run('draft'),null);
 await run("actions['restore-project']({dataset:{project:'trashed'}})");
 assert.deepEqual(trashCalls,[
   {path:'/projects/test-id/trash',method:'POST',body:{revision:'test-revision'}},
   {path:'/projects/trashed/restore',method:'POST',body:{}}
 ]);
 console.log('Studio UI regressions passed: new project/import, busy state, captions, save/AI races with recovery, backend retry vs preview, Flow planning, mobile navigation.');
})().catch(error=>{console.error(error);process.exitCode=1;});
