import assert from 'node:assert/strict';
import {handle} from '../web/worker.mjs';

const origin='https://test.example';
const rows=new Map();
const bucket={
 async list(){return {objects:[]};},
 async head(key){return rows.get(key);},
 async get(key){return rows.get(key);},
 async put(key,data,{onlyIf}={}){
   if(onlyIf?.etagMatches && rows.get(key)?.etag!==onlyIf.etagMatches)return null;
   if(onlyIf?.etagDoesNotMatch==='*'&&rows.has(key))return null;
   const row={etag:crypto.randomUUID(),json:async()=>JSON.parse(data),text:async()=>data};
   rows.set(key,row);return row;
 }
};
let outgoing=0;
globalThis.fetch=async()=>{outgoing++;throw Error('Unexpected provider request');};
const request=(user,path,body,extra={})=>handle(new Request(origin+path,{
 method:body===undefined?'GET':'POST',body:JSON.stringify(body),
 headers:{'oai-authenticated-user-id':user,Origin:origin,'X-Craftbyte-Web':'1','X-Studio-User':user,...extra}
}),{BUCKET:bucket},{});
const route='/web-api/scene-request';
const status=await (await request('alice','/web-api/mcp-status')).json();
assert.deepEqual(status,{tools:['list_products','get_product','save_video_script','save_scene_draft'],library:true});
assert.equal((await request('','/web-api/mcp-status')).status,401);
assert.equal((await request('alice',route,{}, {Origin:'https://other.example'})).status,403);
assert.equal((await request('alice',route,{}, {'X-Studio-User':'bob'})).status,409);
const {id}=await (await request('alice',route,{})).json();
const read=()=>request('alice',route+'/'+id).then(r=>r.json());
assert.equal((await read()).scenes,null);
const scene={title:'Mở đầu',text:'Lời dẫn',duration:5};
const submit=(user,scenes)=>request(user,'/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{
  name:'save_scene_draft',arguments:{request_id:id,scenes}
}}).then(r=>r.json()).then(r=>r.result);
assert.ok((await submit('bob',[scene])).isError);
assert.equal((await request('bob',route+'/'+id)).status,404);
for(const scenes of [[],[null],[{...scene,duration:100}],[{...scene,text:' '}],Array(21).fill(scene)]){
  assert.ok((await submit('alice',scenes)).isError);
}
const replies=await Promise.all([submit('alice',[scene]),submit('alice',[scene])]);
assert.equal(replies.filter(r=>!r.isError).length,1);
assert.ok((await submit('alice',[{...scene,text:'Không ghi đè'}])).isError);
assert.deepEqual((await read()).scenes,[scene]);
const now=Date.now;
Date.now=()=>now()+86401000;
assert.equal((await request('alice',route+'/'+id)).status,410);
Date.now=now;
await bucket.put('users/alice/product/'+id,JSON.stringify({id}));
const save=(script,version)=>request('alice','/web-api/script',{id,script,version});
const first=await (await save('Ban đầu',null)).json();
assert.equal((await save('Xung đột',null)).status,409);
assert.equal((await save('Lời mới',first.version)).status,200);
assert.equal((await save('Ghi đè',first.version)).status,409);
assert.equal(outgoing,0);
console.log('MCP server checks, account isolation, scene handoff, expiry, concurrent writes and no API fallback passed.');
