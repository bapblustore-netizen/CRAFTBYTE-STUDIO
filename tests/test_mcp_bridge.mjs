import assert from 'node:assert/strict';
import {handle} from '../web/worker.mjs';

const site='https://studio.example',origin='https://studio.craftbyte.asia';
const owner='site-scoped-owner',password='fixture-password-not-real-27';
const basic='Basic '+btoa('studio_mcp:'+password);
const projectId=crypto.randomUUID(),assetId=crypto.randomUUID(),revision='a'.repeat(64);
const scene={title:'Cảnh giữ nguyên',text:'Lời đã duyệt',duration:7.5,image_id:assetId};
const project={id:projectId,studio:'product',title:'Sản phẩm VPS',fields:{'URL nguồn':'https://shopee.vn/product/1/2'},image_id:assetId,scenes:[scene]};
const forbiddenBucket=new Proxy({}, {get(){throw new Error('BUCKET must not be accessed in bridge mode');}});
const env={BUCKET:forbiddenBucket,STUDIO_VPS_ORIGIN:origin,STUDIO_MCP_OWNER_ID:owner,STUDIO_VPS_BASIC_AUTH:basic};
let calls=[];
const ok=data=>new Response(JSON.stringify({source:'vps',...data}),{headers:{'Content-Type':'application/json'}});
const normal=async(url,init)=>{calls.push({url,init});return ok({project,revision});};
globalThis.fetch=normal;

async function request(path,{user=owner,environment=env,body,method=body===undefined?'GET':'POST'}={}){
  const headers={'Origin':site,'Content-Type':'application/json'};
  if(user)headers['oai-authenticated-user-id']=user;
  return handle(new Request(site+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),environment,{});
}
async function rpc(name,args={},options={}){
  const response=await request('/mcp',{...options,body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}});
  const message=await response.json();
  return {error:!!message.result?.isError,data:JSON.parse(message.result.content[0].text)};
}
function noSecrets(value){const text=JSON.stringify(value);for(const secret of [basic,basic.slice(6),password,'studio_mcp:'+password])assert.ok(!text.includes(secret),'credential leaked');}
async function error(name,args,status,options={}){const result=await rpc(name,args,options);assert.equal(result.error,true);assert.equal(result.data.status,status);noSecrets(result);return result;}

// Any partial configuration selects fail-closed mode, never the old bucket.
for(const environment of [
  {BUCKET:forbiddenBucket,STUDIO_VPS_ORIGIN:origin},
  {...env,STUDIO_MCP_OWNER_ID:''}, {...env,STUDIO_VPS_BASIC_AUTH:''}, {...env,STUDIO_VPS_ORIGIN:''}
]){calls=[];await error('get_product',{id:projectId},503,{environment});assert.equal(calls.length,0);}
calls=[];
await error('list_projects',{},403,{user:'another-site-user'});
await error('list_projects',{},401,{user:''});
assert.equal(calls.length,0);

for(const invalid of ['http://studio.craftbyte.asia','https://evil.example','https://studio.craftbyte.asia.evil.example',
  'https://name:pass@studio.craftbyte.asia','https://studio.craftbyte.asia/path','https://studio.craftbyte.asia?token=bad',
  'https://studio.craftbyte.asia#fragment','https://studio.craftbyte.asia:444',' https://studio.craftbyte.asia']){
  calls=[];await error('get_project',{id:projectId},503,{environment:{...env,STUDIO_VPS_ORIGIN:invalid}});assert.equal(calls.length,0);
}
for(const invalid of ['Bearer private','Basic !@#','Basic '+btoa('no-colon'),'Basic '+btoa('user:'),'Basic '+btoa('user:bad\nvalue')]){
  calls=[];await error('get_project',{id:projectId},503,{environment:{...env,STUDIO_VPS_BASIC_AUTH:invalid}});assert.equal(calls.length,0);
}

calls=[];
let result=await rpc('get_project',{id:projectId});
assert.equal(result.error,false);assert.equal(result.data.project.title,project.title);
assert.equal(calls[0].url,origin+'/api/mcp-bridge/projects/'+projectId);
assert.equal(calls[0].init.headers.Authorization,basic);
assert.equal(calls[0].init.redirect,'manual');assert.equal(calls[0].init.cache,'no-store');
assert.ok(!calls[0].url.includes(password));noSecrets(result);

// No caller-selected destinations or API operations reach fetch.
for(const [name,args] of [['get_project',{id:'../settings'}],['get_job',{id:projectId,url:'https://evil.example'}],
  ['publish_video',{}],['set_api_key',{}],['list_projects',{cursor:'../0'}],['list_assets',{limit:51}]]){
  calls=[];await error(name,args,400);assert.equal(calls.length,0);
}

// Errors and redirects never echo response bodies, headers or exception text.
for(const status of [401,403,404,409,422,429,503]){
  calls=[];globalThis.fetch=async(url,init)=>{calls.push({url,init});return new Response(basic,{status});};
  await error('get_project',{id:projectId},status);assert.equal(calls.length,1);
}
globalThis.fetch=async()=>new Response(null,{status:302,headers:{Location:'https://evil.example/?token='+password}});
await error('get_project',{id:projectId},502);
globalThis.fetch=async()=>{throw new Error(basic);};await error('get_project',{id:projectId},502);
globalThis.fetch=async()=>new Response('<html>'+basic+'</html>',{headers:{'Content-Type':'text/html'}});
await error('get_project',{id:projectId},502);
globalThis.fetch=async()=>new Response('{broken '+basic,{headers:{'Content-Type':'application/json'}});
await error('get_project',{id:projectId},502);
globalThis.fetch=async()=>new Response('{}',{headers:{'Content-Type':'application/json','Content-Length':String(3*1024*1024)}});
await error('get_project',{id:projectId},502);
globalThis.fetch=async()=>ok({project:{...project,fields:{secret:basic,nested:[password,basic.slice(6),'studio_mcp:'+password]}}});
await error('get_project',{id:projectId},502);
calls=[];globalThis.fetch=async(url,init)=>{calls.push({url,init});return ok({revision,project:{...project,scenes:[{...scene,title:password}]}});};
await error('save_video_script',{id:projectId,script:'Lời mới',expected_revision:revision},502);
assert.equal(calls.length,1);assert.equal(calls[0].init.method,'GET');
globalThis.fetch=async()=>new Response(JSON.stringify({project}),{headers:{'Content-Type':'application/json'}});
await error('get_project',{id:projectId},502);

// Compatibility tools use the same VPS and preserve scene metadata.
calls=[];globalThis.fetch=normal;
result=await rpc('get_product',{id:projectId});assert.equal(result.data.script,scene.text);
assert.equal(result.data.image_reference_type,'vps_asset_id');assert.equal(result.data.revision,revision);
globalThis.fetch=async(url,init)=>{calls.push({url,init});return init.method==='PATCH'?ok({project,revision:'b'.repeat(64)}):ok({project,revision});};
calls=[];result=await rpc('save_video_script',{id:projectId,script:'Lời mới do chủ duyệt',expected_revision:revision});
assert.equal(result.error,false);assert.equal(calls.length,2);
assert.equal(calls[1].init.method,'PATCH');assert.equal(calls[1].init.headers.Origin,origin);
assert.deepEqual(JSON.parse(calls[1].init.body),{expected_revision:revision,scenes:[{...scene,text:'Lời mới do chủ duyệt'}]});
calls=[];await error('save_video_script',{id:projectId,script:'Thiếu revision'},400);assert.equal(calls.length,0);
calls=[];await error('save_video_script',{id:projectId,script:'Một\nHai',expected_revision:revision},409);assert.equal(calls.length,1);
calls=[];await error('save_video_script',{id:projectId,script:'Một',expected_revision:'c'.repeat(64)},409);assert.equal(calls.length,1);
calls=[];await error('save_project_script',{project_id:projectId,expected_revision:revision,scenes:[{title:'x',text:'Nội dung',duration:8}]},400);assert.equal(calls.length,0);
calls=[];await rpc('save_project_script',{project_id:projectId,expected_revision:revision,scenes:[scene]});
assert.deepEqual(JSON.parse(calls[0].init.body).scenes,[scene]);

globalThis.fetch=async(url,init)=>{calls.push({url,init});return ok({items:[],cursor:null});};
calls=[];await rpc('list_products',{limit:2});
assert.equal(new URL(calls[0].url).searchParams.get('studio'),'product');
for(const name of ['list_projects','list_assets','list_jobs']){calls=[];await rpc(name,{limit:2,cursor:'2'});assert.equal(calls.length,1);}
globalThis.fetch=async(url,init)=>{calls.push({url,init});return ok({job:{id:crypto.randomUUID(),status:'queued'}});};
calls=[];const intent={project_id:projectId,expected_revision:revision,request_id:crypto.randomUUID()};
result=await rpc('render_clip',intent);assert.equal(result.error,false);
assert.equal(calls[0].url,origin+'/api/mcp-bridge/render-clip');assert.deepEqual(JSON.parse(calls[0].init.body),intent);
assert.equal(calls[0].init.method,'POST');assert.equal(calls[0].init.headers.Origin,origin);

// Configured and partially configured modes cannot keep writing a second store.
globalThis.fetch=()=>{throw new Error('The legacy UI must not call VPS');};
for(const path of ['/','/web','/index.html','/web.html']){
  const response=await request(path);assert.equal(response.status,200);const html=await response.text();
  assert.ok(html.includes('tạm dừng ghi'));assert.ok(html.includes(origin));assert.ok(!html.includes('web-studio.js'));noSecrets(html);
}
for(const path of ['/web-api/products','/web-api/script','/web-api/images']){
  assert.equal((await request(path,{body:{id:projectId,script:'No write'}})).status,409);
  assert.equal((await request(path)).status,409);
  assert.equal((await request(path,{environment:{STUDIO_VPS_ORIGIN:origin,BUCKET:forbiddenBucket},body:{}})).status,503);
}
assert.equal((await request('/web',{user:'someone-else'})).status,403);
assert.equal((await request('/web',{environment:{STUDIO_VPS_ORIGIN:origin}})).status,503);
const me=await (await request('/web-api/me')).json();assert.equal(me.id,owner);assert.equal(me.legacy_read_only,true);noSecrets(me);
const tools=await (await request('/mcp',{body:{jsonrpc:'2.0',id:1,method:'tools/list'}})).json();
assert.equal(tools.result.tools.length,12);
assert.equal(tools.result.tools.find(t=>t.name==='render_clip').annotations.idempotentHint,true);
assert.ok(!tools.result.tools.some(t=>/publish|generate_audio|generate_video/.test(t.name)));
const oldTools=await (await request('/mcp',{environment:{BUCKET:forbiddenBucket},body:{jsonrpc:'2.0',id:1,method:'tools/list'}})).json();
assert.equal(oldTools.result.tools.length,3);
console.log('Passed owner/config isolation, fixed HTTPS and Basic redaction, VPS compatibility, explicit revisions, render intent and legacy write lock.');
