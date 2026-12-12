import assert from 'node:assert/strict';
import {handle} from '../web/worker.mjs';
const url='https://studio.example/muse/mcp';
const noData=new Proxy({}, {get(){throw Error('Unexpected storage access');}});
globalThis.fetch=()=>{throw Error('Unexpected network');};
const request=(body,headers={})=>handle(new Request(url,{method:body?'POST':'GET',headers,body:body&&JSON.stringify(body)}),{BUCKET:noData},{});
const rpc=async(method,params={})=>(await request({jsonrpc:'2.0',id:15,method,params})).json();
const call=async(name,args)=>{const r=await rpc('tools/call',{name,arguments:args});assert.ok(!r.result.isError);return JSON.parse(r.result.content[0].text);};
assert.equal((await request()).status,405);
assert.match(await (await request(undefined,{Accept:'text/html'})).text(),/MCP cho Muse/);
assert.equal((await request({jsonrpc:'2.0',method:'notifications/initialized'})).status,202);
assert.equal((await request({id:1,method:'ping'},{Origin:'https://example.invalid'})).status,403);
assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18');
const tools=(await rpc('tools/list')).result.tools;
assert.equal(tools.length,3);assert.ok(tools.every(t=>t.annotations.readOnlyHint));
assert.equal((await rpc('tools/call',{name:'list_products'})).error.code,-32602);
const all=await call('list_sales_templates',{});
assert.equal(new Set(all.map(a=>a.angle)).size,18);
for(const {angle} of all)for(const seconds of [15,30,60]){
  const p=await call('prepare_sales_video',{angle,name:'Bình nước',price:'100.000đ',seconds});
  assert.equal(p.scenes.reduce((n,s)=>s.duration+n,0),seconds);
  assert.ok(p.prompt.includes('Bình nước')&&p.prompt.includes('100.000đ'));
  assert.ok(p.scenes.every(s=>s.text.length<=350&&s.title.length<=90));
}
for(const style of ['calm','pop','acoustic','modern','playful']){
 const music=await call('prepare_music',{style,seconds:30});
 assert.equal(music.fields['Ngôn ngữ'],'Không lời');
 assert.equal(music.fields['Thời lượng (giây)'],'30');
}
assert.equal((await rpc('tools/call',{name:'prepare_music',arguments:{seconds:15}})).result.isError,true);
console.log('Muse MCP passed. 54 sales plans, 5 music styles, no storage, no network.');
