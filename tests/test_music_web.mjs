import assert from 'node:assert/strict';
import {handle} from '../web/worker.mjs';
const store=new Map();
const db={async put(key,data,meta={}){store.set(key,{data,...meta});},async head(key){return store.get(key);},async get(key){const v=store.get(key);return v&&{body:v.data,json:async()=>JSON.parse(v.data),text:async()=>v.data,httpMetadata:v.httpMetadata};},async list({prefix}){return {objects:[...store.entries()].filter(([k])=>k.startsWith(prefix)).map(([key,v])=>({key,customMetadata:v.customMetadata})),truncated:false};}};
const origin='https://studio.example',user='alice';
async function req(path,body,env={FAL_KEY:'test-key'}){
 const headers={'oai-authenticated-user-id':user,'Origin':origin,'X-Craftbyte-Web':'1','X-Studio-User':user};
 return handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})}),{BUCKET:db,...env},{});
}
const noKey=await req('/web-api/music/jobs',{title:'Test',tags:'pop',lyrics:'[Verse] hello world'},{});
assert.equal(noKey.status,503);
const invalid=await req('/web-api/music/jobs',{title:'Test',tags:'pop',lyrics:'[Verse] hello world',duration:999});
assert.equal(invalid.status,400);
const original=globalThis.fetch;let calls=0;
globalThis.fetch=async(url,opts={})=>{
 calls++;
 if(String(url)==='https://queue.fal.run/fal-ai/ace-step')return Response.json({request_id:'request-12345678',status_url:'https://queue.fal.run/fal-ai/ace-step/requests/request-12345678/status',response_url:'https://queue.fal.run/fal-ai/ace-step/requests/request-12345678'});
 if(String(url).endsWith('/requests/request-12345678/status'))return Response.json({status:'COMPLETED'});
 if(String(url).endsWith('/requests/request-12345678'))return Response.json({audio:{url:'https://storage.googleapis.com/audio.example/song.mp3'},seed:42});
 if(String(url)==='https://storage.googleapis.com/audio.example/song.mp3')return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'audio/mpeg'}});
 throw Error('Unexpected URL '+url);
};
try{
 const submitted=await req('/web-api/music/jobs',{title:'Bài thử',language:'vi',duration:60,tags:'pop ballad',lyrics:'[Verse 1]\nXin chào thế giới',instrumental:false});
 assert.equal(submitted.status,202);const job=await submitted.json();assert.equal(job.status,'queued');
 const refreshed=await req('/web-api/music/jobs/'+job.id);assert.equal(refreshed.status,200);const done=await refreshed.json();assert.equal(done.status,'succeeded');
 const audio=await req('/web-api/music/audio/'+job.id);assert.equal(audio.status,200);assert.equal(audio.headers.get('content-type'),'audio/mpeg');
 const list=await req('/web-api/music/jobs');assert.equal((await list.json()).length,1);
 const isolated=await handle(new Request(origin+'/web-api/music/jobs/'+job.id,{headers:{'oai-authenticated-user-id':'bob'}}),{BUCKET:db,FAL_KEY:'test-key'},{});
 assert.equal(isolated.status,404);assert.ok(calls>=3);
}finally{globalThis.fetch=original;}
console.log('Passed cloud music auth, validation, async queue, audio persistence and user isolation.');
