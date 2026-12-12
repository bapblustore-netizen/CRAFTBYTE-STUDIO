// Local development preview only. All records live in memory for the lifetime of this process.
import {createHash} from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import {handle} from './worker.mjs';
const portArg=process.argv.indexOf('--port');
const host='127.0.0.1',port=Number(portArg>0?process.argv[portArg+1]:process.env.PORT||4173);
const assets={};
const types={html:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',mp4:'video/mp4',zip:'application/zip'};
for(const entry of fs.readdirSync('dist',{withFileTypes:true})){
  const mime=types[entry.name.split('.').pop()];
  if(entry.isFile()&&mime)assets['/'+entry.name]=[mime,fs.readFileSync('dist/'+entry.name).toString('base64')];
}
const rows=new Map();
const bucket={
 async put(k,data,meta={}){
   if(meta.onlyIf&&(meta.onlyIf.etagDoesNotMatch==='*'?rows.has(k):meta.onlyIf.etagMatches!==rows.get(k)?.etag))return null;
   const row={data,...meta,etag:crypto.randomUUID()};rows.set(k,row);return row;
 },
 async head(k){return rows.get(k);},
 async get(k){const row=rows.get(k);return row&&{etag:row.etag,body:row.data,httpMetadata:row.httpMetadata,json:async()=>JSON.parse(row.data),text:async()=>row.data};},
 async list({prefix}){return {objects:[...rows].filter(([k])=>k.startsWith(prefix)).map(([key,v])=>({key,customMetadata:v.customMetadata})),truncated:false};}
};
// A synthetic product makes the browser export flow usable without an extension in preview.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAALUlEQVR4nGOsSAtkoCVgoqnpoxaMWjBqwagFoxaMWjBqwagFoxaMWjBqARUBAOiqAW+P8oqAAAAAAElFTkSuQmCC','base64');
const hash=createHash('sha256').update(png).digest('hex');
const id=crypto.randomUUID(),title='Sản phẩm thử nghiệm';
await bucket.put('users/preview/image/'+hash,png,{httpMetadata:{contentType:'image/png'}});
await bucket.put('users/preview/product/'+id,JSON.stringify({id,title,price:'',images:[hash]}),{customMetadata:{title}});
await bucket.put('users/preview/script/'+id,'Video kiểm tra trên trình duyệt');
http.createServer(async(incoming,out)=>{
 try{
  const url='http://'+incoming.headers.host+incoming.url;
  const headers=new Headers(incoming.headers);headers.set('oai-authenticated-user-id','preview');
  headers.set('oai-authenticated-user-email','preview@studio.test');
  const req=new Request(url,{method:incoming.method,headers,...(['HEAD','GET'].includes(incoming.method)?{}:{body:incoming,duplex:'half'})});
  const r=await handle(req,{BUCKET:bucket},assets);out.writeHead(r.status,Object.fromEntries(r.headers));out.end(Buffer.from(await r.arrayBuffer()));
 }catch{out.writeHead(500);out.end('Preview error');}
}).listen(port,host,()=>console.log('Studio preview on '+host+':'+port));
