'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const listeners={};
const targets=[{value:'facebook',checked:false,disabled:false},{value:'youtube',checked:false,disabled:false},{value:'zalo',checked:false,disabled:false}];
const caption={value:'',setCustomValidity(message){this.validation=message;}};
const preview={hidden:true,removeAttribute(){delete this.src;},load(){}};
const help={textContent:''},visibility={hidden:true};
const form={dataset:{},isConnected:true,elements:{video:{value:''},title:{value:''},caption,ai_generated:{checked:false},visibility:{value:'private'}},
 reportValidity:()=>!caption.validation,
 querySelector(selector){
  if(selector==='video')return preview;
  if(selector==='[data-caption-help]')return help;
  if(selector==='[data-youtube-visibility]')return visibility;
  const channel=selector.match(/value="([^"]+)"/);return channel?targets.find(item=>item.value===channel[1]):null;
 },querySelectorAll:selector=>selector==='[name="targets"]'?targets:[],reset(){this.elements.video.value='';}};
class FormDataFixture{
 constructor(node){this.node=node;}
 get(key){return this.node.elements[key]?.value||'';}
 getAll(key){return key==='targets'?targets.filter(item=>item.checked&&!item.disabled).map(item=>item.value):[];}
 has(key){return Boolean(this.node.elements[key]?.checked);}
}
const storage=new Map();let sequence=0;
const context=vm.createContext({console,structuredClone,Array,Object,String,Math,JSON,Boolean,FormData:FormDataFixture,
 actions:{},current:'video-short',local:true,jobs:[],assets:[],projects:[],
 document:{addEventListener:(name,handler)=>{listeners[name]=handler;}},
 $:selector=>selector==='#video-publication'?form:null,
 sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
 esc:String,button:()=>'',navigate:()=>{},toast:()=>{},uid:()=>String(++sequence),setTimeout:()=>0,clearTimeout:()=>{},
 api:async()=>{throw new Error('Unexpected API call');}
});
vm.runInContext(fs.readFileSync('dist/connections.js','utf8'),context);
vm.runInContext(fs.readFileSync('dist/video-publication.js','utf8'),context);
const run=source=>vm.runInContext(source,context);
context.form=form;
const footer='https://s.shopee.vn/original-link\nCó liên kết tiếp thị.';
context.jobs=[{id:'render-1',project_id:'p',kind:'video',status:'done',title:'Sản phẩm lúc dựng',output:'/media/outputs/1/video.mp4',
 caption_body:'Kịch bản lúc dựng. '.repeat(400),caption_footer:footer},
 {id:'render-2',project_id:'q',kind:'video',status:'done',title:'Sản phẩm khác',output:'/media/outputs/2/video.mp4',caption_body:'Mô tả khác.',caption_footer:'https://shopee.vn/product/3/4'}];
context.projects=[{id:'p',title:'Bản nháp đã đổi',fields:{'Link affiliate':'https://s.shopee.vn/WRONG-NEW-LINK'}}];
form.elements.video.value='local/render-1';
run('selectPublicationSource(form)');
assert(caption.value.endsWith(footer),'publication must carry the immutable source caption and affiliate footer');
assert(!caption.value.includes('WRONG-NEW-LINK'));
assert.equal(form.elements.title.value,'Sản phẩm lúc dựng');
caption.value='Caption người dùng vừa chỉnh.';
run('selectPublicationSource(form)');
assert.equal(caption.value,'Caption người dùng vừa chỉnh.','refreshing the same source must preserve manual edits');
form.elements.video.value='local/render-2';
run('selectPublicationSource(form)');
assert(caption.value.endsWith('https://shopee.vn/product/3/4'));
assert(!caption.value.includes('original-link'),'switching products must not keep the previous affiliate link');
form.elements.video.value='local/render-1';
run('selectPublicationSource(form)');
targets[0].checked=true;
run('updatePublicationCaption(form)');
assert(caption.value.length<=2200);
assert(caption.value.endsWith(footer));
targets[2].checked=true;
run('updatePublicationCaption(form)');
assert(caption.value.length<=300);
assert(caption.value.endsWith(footer),'even the shortest selected channel keeps the complete footer');
assert.equal(caption.maxLength,300);
assert(help.textContent.includes('300'));
(async()=>{
 let calls=[];
 context.api=async(path,method,payload)=>{calls.push({path,method,payload});throw new Error('Response lost after submission');};
 const fitted=caption.value;
 caption.value='x'.repeat(301);
 await assert.rejects(run('actions["send-video-publication"]()'),/300/);
 assert.equal(calls.length,0,'an overlong custom caption must fail before sending');
 caption.value=fitted;
 targets[2].disabled=true;
 await assert.rejects(run('actions["send-video-publication"]()'),/chưa có cấu hình/);
 assert.equal(calls.length,0,'a checked channel must not silently disappear when disabled');
 targets[2].disabled=false;
 await assert.rejects(run('actions["send-video-publication"]()'),/Response lost/);
 await assert.rejects(run('actions["send-video-publication"]()'),/Response lost/);
 assert.equal(calls.length,2);
 assert.equal(calls[0].payload.request_id,calls[1].payload.request_id,'a retry after an ambiguous response must reuse the same request ID');
 assert.equal(calls[0].payload.caption,fitted);
 assert.deepEqual(Array.from(calls[0].payload.targets),['facebook','zalo']);
 console.log('Publication UI: immutable captions, source changes, channel limits, unavailable-target guard, and retry deduplication passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
