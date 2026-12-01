import assert from 'node:assert/strict';
import {handle} from '../web/worker.mjs';
const store=new Map();
const db={async put(key,data,meta={}){store.set(key,{data,...meta});},async head(key){return store.get(key);},
 async get(key){const v=store.get(key);return v&&{body:v.data,json:async()=>JSON.parse(v.data),text:async()=>v.data,httpMetadata:v.httpMetadata};},
 async list({prefix}){return {objects:[...store.entries()].filter(([k])=>k.startsWith(prefix)).map(([key,v])=>({key,customMetadata:v.customMetadata})),truncated:false};}};
const origin='https://studio.example',id=crypto.randomUUID();
async function request(user,path,body,extra={}){
 const hdr={'oai-authenticated-user-id':user,'Origin':origin,'X-Craftbyte-Web':'1','X-Studio-User':user,...extra};
 if(!user)delete hdr['oai-authenticated-user-id'];
 return handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:hdr,body:body instanceof Uint8Array?body:JSON.stringify(body)}),{BUCKET:db},{});
}
const img=Uint8Array.of(255,216,255,225,0);
const {hash}=await (await request('alice','/web-api/images',img)).json();
assert.match(hash,/^[a-f0-9]{64}$/);
const project={import_id:id,title:'Bình nước',url:'https://shopee.vn/a',images:[hash]};
assert.equal((await request('alice','/web-api/products',project)).status,200);
assert.equal((await request('bob','/web-api/products',project)).status,400);
assert.equal((await request('bob','/web-api/products/'+id)).status,404);
assert.equal((await request('bob','/web-api/images/'+hash)).status,404);
assert.equal((await request('','/web-api/products')).status,401);
assert.equal((await request('alice','/web-api/products',project,{'X-Studio-User':'bob'})).status,409);
assert.equal((await request('alice','/web-api/products',project,{Origin:'https://other.example'})).status,403);
async function rpc(user,name,args){return (await request(user,'/mcp',{id:7,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})).json();}
assert.equal((await rpc('bob','save_video_script',{id,script:'Chữ'})).result.isError,true);
assert.equal((await rpc('alice','save_video_script',{id,script:'Cảnh một'})).result.isError,undefined);
assert.equal(JSON.parse((await rpc('alice','get_product',{id})).result.content[0].text).script,'Cảnh một');
assert.equal((await request('alice','/web-api/products',project)).status,200);
assert.equal((await (await request('alice','/web-api/products/'+id)).json()).script,'Cảnh một');
assert.equal((await request('alice','/web-api/images',new Uint8Array([1]))).status,400);
console.log('Passed upload, account isolation, cross-origin rejection, MCP save/read and idempotent import.');
