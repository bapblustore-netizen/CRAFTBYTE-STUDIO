'use strict';
// A public product page can supply arbitrary text and image URLs. Exercise the
// review UI boundary, missing metadata, and URL changes during asynchronous work.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('dist/campaigns.js','utf8');
const listeners={};
const nodes={
 '#campaign-product-feedback':{innerHTML:''},
 '#campaign-summary':{textContent:''},
 '#campaign-history':{innerHTML:''},
 '#campaign-launch-error':{hidden:true,textContent:''},
};
const controls={
 '[data-action="preview-campaign-product"]':{disabled:false,textContent:''},
 '[data-action="launch-campaign"]':{disabled:false},
};
const form={elements:{url:{value:'https://shopee.vn/product/1/2',disabled:false}},reportValidity:()=>true,querySelector:selector=>controls[selector]};
nodes['#launch-campaign']=form;
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const context=vm.createContext({URL,Intl,Date,Number,Object,Array,JSON,Boolean,String,structuredClone,setTimeout,clearTimeout,
 location:{origin:'http://localhost:8080'},document:{addEventListener:(name,handler)=>{listeners[name]=handler;}},
 $:selector=>nodes[selector]||null,esc:escapeHtml,icon:()=>'<svg></svg>',button:(label,action,cls,extra)=>`<button data-action="${action}" ${extra||''}>${label}</button>`,
 actions:{},local:true,current:'campaigns',projects:[],assets:[],requireLocal:()=>true,
 sidebar:()=>{},navigate:()=>{},toast:()=>{},uid:()=> 'id',api:async()=>({}),
 heading:()=>'',voicePicker:()=>'',field:()=>'',integrationState:{accounts:[]},
});
vm.runInContext(source,context);
const run=code=>vm.runInContext(code,context);
const fixture={title:'Tên <img src=x onerror=alert(1)>',description:'Mô tả <script>alert(1)</script>',images:['https://cf.shopee.vn/file/real','javascript:alert(1)','https://attacker.example/track'],currency:'VND',price:null,price_min:199000,price_max:250000,source:'public_metadata',source_url:'https://shopee.vn/product/1/2',fetched_at:'2026-12-08T01:02:03Z',variants:[{name:'Màu <b>đỏ</b>',price:null,currency:'VND',options:{'Màu sắc':'<svg onload=alert(1)>'},sku:'SKU<1>'}],missing_fields:[],warnings:['Không có <b>khuyến mãi</b>']};
context.fixture=fixture;
run('campaignProductState={url:fixture.source_url,product:fixture,project:null,error:null,warnings:[],busy:""}');
let html=run('campaignProductPreview()');
assert(html.includes('Tên &lt;img'));
assert(!html.includes('<script>'));
assert(!html.includes('src="javascript:'));
assert(!html.includes('attacker.example'));
assert(html.includes('199.000 VND – 250.000 VND'));
assert(html.includes('Màu &lt;b&gt;đỏ&lt;/b&gt;'));
assert(html.includes('Nguồn công khai chưa cung cấp giá'));
assert(html.includes('data-action="import-campaign-product"'));
assert.equal(run('campaignProductUrl("https://shopee.vn@evil.example/product/1/2")'),'');
assert.equal(run('campaignProductUrl("javascript:alert(1)")'),'');
assert.equal(run('campaignProductUrl("/media/assets/photo.jpg",true)'),'http://localhost:8080/media/assets/photo.jpg');
assert.equal(run('campaignProductPrice({price:null,price_min:null,price_max:null,currency:"VND"})'),'Nguồn công khai chưa cung cấp giá');
assert.equal(run('campaignProductPrice({price:0,currency:"VND"})'),'0 VND');
assert.equal(run('campaignProductPrice({price:123,currency:""})'),'123 (chưa có đơn vị tiền)');
context.blockedError=new Error(JSON.stringify({code:'metadata_unavailable',message:'Shopee yêu cầu đăng nhập <script>bad</script>',product:{...fixture,images:[]},missing_fields:['images']}));
run('campaignProductState.error=campaignProductError(blockedError);campaignProductState.product=campaignProductState.error.product');
html=run('campaignProductPreview()');
assert(html.includes('Shopee yêu cầu đăng nhập &lt;script&gt;'));
assert(html.includes('Chỉ dữ liệu xuất hiện trên trang công khai'));
assert(!html.includes('data-action="import-campaign-product"'));
(async()=>{
 let finish;
 context.api=()=>new Promise(resolve=>{finish=resolve;});
 const pending=run('actions["preview-campaign-product"]()');
 assert.equal(form.elements.url.disabled,true);
 assert.equal(controls['[data-action="launch-campaign"]'].disabled,true);
 listeners.input({target:{id:'campaign-product-url',value:'https://shopee.vn/product/3/4'}});
 finish({product:fixture});
 await pending;
 assert.equal(run('campaignProductState.url'),'https://shopee.vn/product/3/4');
 assert.equal(run('campaignProductState.product'),null,'stale preview must not overwrite a new URL');
 assert.equal(form.elements.url.disabled,false);
 let calls=[];
 const savedProject={id:'project-1',studio:'product',title:'Sản phẩm đã nhập',fields:{'URL nguồn':fixture.source_url},scenes:[]};
 context.api=async(path,method,data)=>{calls.push({path,method,data});if(path==='/products/import')return {project:savedProject,product:fixture,reused:false,warnings:[]};if(path==='/assets')return [{id:'image-1'}];throw new Error('Unexpected API request: '+path);};
 run('campaignProductState={url:fixture.source_url,product:fixture,project:null,error:null,warnings:[],busy:""}');
 await run('actions["import-campaign-product"]()');
 assert.equal(run('campaignProductState.project.id'),'project-1');
 assert.equal(context.projects.length,1);
 assert.equal(context.assets.length,1);
 assert.equal(run('campaignProductState.busy'),'');
 assert.deepEqual(calls.map(call=>call.path),['/products/import','/assets'],'import must not reload or overwrite channel/profile settings');
 assert(nodes['#campaign-product-feedback'].innerHTML.includes('Mở dự án · Soạn kịch bản'));
 const editedProject={...savedProject,scenes:[{title:'Cảnh đã sửa',text:'Lời thoại mới đã lưu',duration:8,image_id:'image-1'}]};
 context.projects=[editedProject];
 let destination;
 context.navigate=value=>{destination=value;};
 await run('actions["open-campaign-product"]()');
 assert.equal(context.draft.scenes[0].text,'Lời thoại mới đã lưu','opening an imported product must use the latest saved project, not the captured import snapshot');
 assert.notEqual(context.draft,editedProject,'editing must use a clone');
 assert.equal(destination,'project/project-1');
 assert.equal(run('campaignProductState.project.scenes[0].text'),'Lời thoại mới đã lưu');
 html=run('campaignPage()');
 assert(html.indexOf('option value="template"')<html.indexOf('option value="saved"'),'keep template as default');
 assert(html.includes('value="saved">Kịch bản đã lưu'));
 const savedProfile={script:'template',engine:'local',voice:'none',visibility:'private',folder:'',muse_account:'',rotate:false,targets:['facebook']};
 const profileTargets=[{value:'facebook',checked:true},{value:'youtube',checked:false}];
 const profileForm={elements:Object.fromEntries(Object.entries(savedProfile).filter(([key])=>!['targets','rotate'].includes(key)).map(([key,value])=>[key,{value}])) ,
  querySelectorAll:()=>profileTargets};
 profileForm.elements.rotate={checked:false};
 nodes['#campaign-profile']=profileForm;
 context.savedProfile=savedProfile;
 run('campaignLoadedProfile=structuredClone(savedProfile);campaignProfileReady=true');
 profileForm.elements.script.value='saved';
 let launches=0;
 context.api=async()=>{launches++;throw new Error('Dự án chưa có kịch bản đã lưu. Mở dự án, soạn nội dung cảnh và lưu trước khi chạy.');};
 await run('actions["launch-campaign"]()');
 assert.equal(launches,0,'a script mode change must be saved before running');
 assert(nodes['#campaign-launch-error'].textContent.includes('Lưu cấu hình'));
 profileForm.elements.script.value='template';
 for(const [field,value] of [['engine','muse'],['voice','vi-VN-HoaiMyNeural'],['visibility','public'],['folder','different-folder'],['muse_account','different-account']]){
   const previous=profileForm.elements[field].value;
   profileForm.elements[field].value=value;
   await run('actions["launch-campaign"]()');
   assert.equal(launches,0,field+' must be saved before running');
   profileForm.elements[field].value=previous;
 }
 profileTargets[0].checked=false;
 await run('actions["launch-campaign"]()');
 assert.equal(launches,0,'removing a selected target must never run the previously saved target');
 profileTargets[0].checked=true;
 profileForm.elements.rotate.checked=true;
 await run('actions["launch-campaign"]()');
 assert.equal(launches,0,'account rotation changes must be saved before running');
 profileForm.elements.rotate.checked=false;
 profileForm.elements.script.value='saved';
 run('campaignLoadedProfile.script="saved"');
 await run('actions["launch-campaign"]()');
 assert.equal(launches,1);
 assert.equal(nodes['#campaign-launch-error'].hidden,false);
 assert(nodes['#campaign-launch-error'].textContent.includes('Mở dự án, soạn nội dung cảnh và lưu trước khi chạy'));
 run('showRuns([{id:"run-1",url:fixture.source_url,status:"failed",created:"2026-12-08T01:02:03Z",results:{},message:"Dự án chưa có kịch bản đã lưu. Mở dự án, soạn nội dung cảnh và lưu trước khi chạy."}])');
 assert(nodes['#campaign-history'].innerHTML.includes('Mở dự án, soạn nội dung cảnh và lưu trước khi chạy'));
 const deliveryProfile={...savedProfile,targets:['facebook','youtube']};
 const deliveryPanel={dataset:{project:editedProject.id,targets:JSON.stringify(deliveryProfile.targets),profile:JSON.stringify(deliveryProfile)}};
 nodes['#project-campaign']=deliveryPanel;
 context.saveDraft=async()=>editedProject;
 const deliveryRequests=[];
 context.api=async(path,method,payload)=>{deliveryRequests.push({path,method,payload});return {};};
 run('refreshRunHistory=async()=>{}');
 await run('actions["launch-project-campaign"]()');
 assert.equal(deliveryRequests[0].payload.project_id,editedProject.id);
 assert.deepEqual(JSON.parse(JSON.stringify(deliveryRequests[0].payload.expected_targets)),['facebook','youtube'],'preserve the production target confirmation boundary');
 assert.deepEqual(JSON.parse(JSON.stringify(deliveryRequests[0].payload.expected_profile)),deliveryProfile,'project launch pins the complete profile that was shown');
 assert.equal(deliveryRequests[0].path,'/campaigns');
 const retryMarkup=run('channelResult({id:"r-1",status:"partial",output:"/media/output.mp4"},"facebook",{status:"failed",retryable:true,attempt:3})');
 assert(retryMarkup.includes('data-action="retry-channel"'));
 assert(retryMarkup.includes('data-attempt="3"'));
 assert(retryMarkup.includes('data-decision="retry"'));
 const inbox=run('channelResult({id:"r-2",status:"partial",output:"/media/output.mp4",caption:"https://s.shopee.vn/reference"},"tiktok",{status:"inbox",remote_id:"draft"})');
 assert(inbox.includes('data-action="copy-publication"'),'TikTok inbox handoff must offer the caption for the manual completion step');
 assert(inbox.includes('https://s.shopee.vn/reference'));
 console.log('Product preview UI: untrusted text/URL escaping, missing prices, blocked source, stale-response rejection, import state, latest saved scripts, actionable script errors, and production delivery target/retry preservation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
