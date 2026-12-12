import {angles,salesPlan,musicPlan,musicStyles} from '../dist/sales.mjs';
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const response = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
class InputError extends Error {constructor(message,status=400){super(message);this.status=status;}}
function check(condition,message,status=400){if(!condition)throw new InputError(message,status);}
async function readJson(req,max=64000){
  const bytes=await bounded(req,max);
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new InputError('Dữ liệu JSON không hợp lệ.');}
}
async function bounded(req,max){
  check(Number(req.headers.get('content-length')||0)<=max,'Tệp quá lớn.',413);
  const reader=req.body?.getReader();check(reader,'Thiếu dữ liệu.');
  const parts=[];let size=0;
  while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new InputError('Tệp quá lớn.',413);}parts.push(value);}
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
function imgType(b){
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
  if(b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>v===b[i]))return 'image/png';
  if(String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';
  throw new InputError('Ảnh cần là JPG, PNG hoặc WebP.');
}
function productKey(id){check(typeof id==='string'&&UUID.test(id),'Mã sản phẩm không hợp lệ.');return 'product/'+id;}
function webUrl(value,shopee=false){
  let u;try{u=new URL(value);}catch{throw new InputError('Liên kết không hợp lệ.');}
  check(u.protocol==='https:'&&!u.username&&!u.password&&(!shopee||u.hostname==='shopee.vn'||u.hostname.endsWith('.shopee.vn')),'Liên kết không được hỗ trợ.');
  return u.href;
}
const str=(s,n)=>typeof s==='string'?s.trim().slice(0,n):'';
async function item(bucket,root,id){
  const k=productKey(id),obj=await bucket.get(root+k);check(obj,'Không tìm thấy sản phẩm.',404);
  const script=await bucket.get(root+'script/'+id);
  return {...await obj.json(),script:script?await script.text():'',version:script?.etag||null};
}
async function list(bucket,root,cursor){
  const page=await bucket.list({prefix:root+'product/',limit:50,cursor:cursor||undefined,include:['customMetadata']});
  return {items:page.objects.map(o=>({id:o.key.split('/').pop(),title:o.customMetadata?.title||'Sản phẩm'})),cursor:page.truncated?page.cursor:null};
}
async function saveScript(bucket,root,id,script,version){
  check(typeof script==='string'&&script.trim()&&script.length<=4000,'Kịch bản cần từ 1 đến 4000 ký tự.');
  check(await bucket.head(root+productKey(id)),'Không tìm thấy sản phẩm.',404);
  check(version==null||typeof version==='string'&&/^[a-zA-Z0-9-]{1,128}$/.test(version),'Phiên bản không hợp lệ.');
  const options=version===undefined?{}:{onlyIf:version===null?{etagDoesNotMatch:'*'}:{etagMatches:version}};
  const saved=await bucket.put(root+'script/'+id,script.trim(),options);
  check(saved!==null,'Kịch bản đã đổi. Sao chép phần đang sửa rồi chọn Nhận kịch bản.',409);
  return {id,saved:true,version:saved?.etag||null};
}
const spec=(name,description,properties={},required=[])=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
  annotations:{readOnlyHint:name!=='save_video_script',destructiveHint:name==='save_video_script',openWorldHint:false}});
const TOOLS=[spec('list_products','Liệt kê sản phẩm Shopee trong Studio của người đang đăng nhập.',{cursor:{type:'string'}}),
  spec('get_product','Đọc thông tin sản phẩm và kịch bản đã lưu.',{id:{type:'string'}},['id']),
  spec('save_video_script','Lưu hoặc thay thế kịch bản tiếng Việt cho sản phẩm. Mỗi dòng một cảnh. Truyền version từ get_product để phát hiện thay đổi.',{id:{type:'string'},script:{type:'string',maxLength:4000},version:{type:['string','null'],maxLength:128}},['id','script'])];
// The editor shares only a short-lived request ID. The user reviews the brief
// before pasting it in ChatGPT. No provider key or full project goes to MCP.
const draftTool = {
  ...spec('save_scene_draft','Gửi các cảnh để người dùng xem trước trong Studio. Chỉ dùng request_id từ trình soạn cảnh. Không thay dự án.',
    {request_id:{type:'string',format:'uuid'},scenes:{type:'array',minItems:1,maxItems:20,items:{
      type:'object',additionalProperties:false,required:['title','text','duration'],properties:{
        title:{type:'string',maxLength:90},text:{type:'string',minLength:1,maxLength:350},duration:{type:'number',minimum:2,maximum:30}
      }}}},['request_id','scenes']),
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false}
};
TOOLS.push(draftTool);

async function pendingDraft(bucket,root,id){
  check(typeof id==='string'&&UUID.test(id),'Mã yêu cầu không hợp lệ.');
  const key=root+'scene-request/'+id;
  const row=await bucket.get(key);
  check(row,'Không tìm thấy yêu cầu trong tài khoản này.',404);
  const value=await row.json();
  check(value.expires>Date.now(),'Yêu cầu đã hết hạn. Tạo yêu cầu mới trong Studio.',410);
  return {key,value,etag:row.etag};
}
async function returnScenes(bucket,root,args){
  const {key,value,etag}=await pendingDraft(bucket,root,args.request_id);
  check(!value.scenes,'Đã nhận kịch bản. Hãy tạo yêu cầu mới nếu cần sửa.',409);
  check(Array.isArray(args.scenes)&&args.scenes.length>0&&args.scenes.length<=20,'Cần từ 1 đến 20 cảnh.');
  value.scenes=args.scenes.map(scene=>{
    const {title,text,duration}=scene||{};
    check(typeof title==='string'&&title.length<=90&&typeof text==='string'&&text.trim()&&text.length<=350&&
      Number.isFinite(duration)&&duration>=2&&duration<=30,'Kiểm tra tiêu đề, lời dẫn và thời lượng từng cảnh.');
    return {title,text,duration};
  });
  const written=await bucket.put(key,JSON.stringify(value),{onlyIf:{etagMatches:etag}});
  check(written,'Yêu cầu đã thay đổi. Đọc lại bản nháp.',409);
  return {received:value.scenes.length,review_required:true};
}


async function musicRequest(path,method,body,key){
  const r=await fetch('https://queue.fal.run/fal-ai/ace-step'+path,{
    method,headers:{'Authorization':'Key '+key,...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  let data={};try{data=await r.json();}catch{}
  if(!r.ok)throw new InputError('Nhà cung cấp Music AI trả mã '+r.status+'. Kiểm tra API key, hạn mức và trạng thái dịch vụ.',502);
  return data;
}
function musicJobKey(root,id){check(UUID.test(id),'Mã tác vụ âm nhạc không hợp lệ.');return root+'music/job/'+id;}
async function saveMusicJob(bucket,root,job){await bucket.put(musicJobKey(root,job.id),JSON.stringify(job),{httpMetadata:{contentType:'application/json'},customMetadata:{title:job.title,status:job.status}});return job;}
async function createMusicJob(req,env,root){
  check(typeof env.FAL_KEY==='string'&&env.FAL_KEY.trim(),'Music AI Cloud chưa được cấu hình. Quản trị viên cần thêm secret FAL_KEY vào môi trường triển khai.',503);
  const b=await readJson(req,32000);
  const title=str(b.title,100),lyrics=str(b.lyrics,12000),tags=str(b.tags,500);
  const language=['vi','zh','ko','en'].includes(b.language)?b.language:'vi';
  const duration=Number(b.duration||60);
  const instrumental=b.instrumental===true;
  check(title,'Nhập tên bài hát.');
  check(tags,'Nhập mô tả phong cách âm nhạc.');
  check(instrumental||lyrics.trim().length>=10,'Nhập lyrics hoặc chọn nhạc không lời.');
  check(Number.isFinite(duration)&&duration>=30&&duration<=180,'Thời lượng phải từ 30 đến 180 giây.');
  const languageTag={vi:'Vietnamese vocals',zh:'Mandarin Chinese vocals',ko:'Korean vocals',en:'English vocals'}[language];
  const input={tags:[tags,languageTag,instrumental?'instrumental':''].filter(Boolean).join(', '),lyrics:instrumental?'[inst]':lyrics,duration,audio_format:'mp3'};
  const submitted=await musicRequest('', 'POST',{input},env.FAL_KEY.trim());
  const requestId=submitted.request_id||submitted.requestId;
  const statusUrl=submitted.status_url||('https://queue.fal.run/fal-ai/ace-step/requests/'+encodeURIComponent(requestId)+'/status');
  const responseUrl=submitted.response_url||('https://queue.fal.run/fal-ai/ace-step/requests/'+encodeURIComponent(requestId));
  for(const target of [statusUrl,responseUrl]){const u=new URL(target);check(u.protocol==='https:'&&u.hostname==='queue.fal.run','Music provider trả endpoint queue không hợp lệ.',502);}
  check(typeof requestId==='string'&&requestId.length>=8&&requestId.length<=128,'Music AI không trả mã tác vụ hợp lệ.',502);
  const job={id:crypto.randomUUID(),title,lyrics:instrumental?'':lyrics,tags,language,duration,instrumental,provider:'fal-ai/ace-step',provider_request_id:requestId,provider_status_url:statusUrl,provider_response_url:responseUrl,status:'queued',created_at:new Date().toISOString(),audio_key:null,error:null};
  await saveMusicJob(env.BUCKET,root,job);
  return {id:job.id,title:job.title,status:job.status,provider:job.provider,created_at:job.created_at};
}
async function refreshMusicJob(bucket,env,root,id){
  const jobObject=await bucket.get(musicJobKey(root,id));check(jobObject,'Không tìm thấy tác vụ âm nhạc.',404);
  const job=await jobObject.json();
  if(job.status==='succeeded'||job.status==='failed')return job;
  check(typeof env.FAL_KEY==='string'&&env.FAL_KEY.trim(),'Music AI Cloud chưa được cấu hình.',503);
  const statusUrl=new URL(job.provider_status_url);check(statusUrl.protocol==='https:'&&statusUrl.hostname==='queue.fal.run','Queue status URL không hợp lệ.',502);
  const statusResponse=await fetch(statusUrl.toString(),{headers:{'Authorization':'Key '+env.FAL_KEY.trim()}});
  const state=await statusResponse.json();check(statusResponse.ok,'Không đọc được trạng thái tác vụ Music AI.',502);
  job.provider_status=state.status||'UNKNOWN';
  if(state.status==='COMPLETED'&&state.error){job.status='failed';job.error='Nhà cung cấp không tạo được audio. Hãy kiểm tra nội dung và thử lại.';}
  else if(state.status==='COMPLETED'){
    const responseUrl=new URL(job.provider_response_url);check(responseUrl.protocol==='https:'&&responseUrl.hostname==='queue.fal.run','Queue result URL không hợp lệ.',502);
    const resultResponse=await fetch(responseUrl.toString(),{headers:{'Authorization':'Key '+env.FAL_KEY.trim()}});const result=await resultResponse.json();check(resultResponse.ok,'Không tải được kết quả Music AI.',502);
    const audioUrl=result.audio?.url||result.data?.audio?.url;
    check(typeof audioUrl==='string','Kết quả Music AI không có file audio.',502);
    let parsed;try{parsed=new URL(audioUrl);}catch{throw new InputError('Địa chỉ audio từ nhà cung cấp không hợp lệ.',502);}
    check(parsed.protocol==='https:'&&(parsed.hostname==='storage.googleapis.com'||parsed.hostname==='fal.media'||parsed.hostname.endsWith('.fal.media')),'Nhà cung cấp trả về máy chủ lưu trữ audio không được hỗ trợ.',502);
    const audioResponse=await fetch(parsed.toString());
    check(audioResponse.ok,'Không tải được file audio từ nhà cung cấp.',502);
    const contentType=audioResponse.headers.get('content-type')||'audio/mpeg';
    check(contentType.startsWith('audio/'),'Kết quả không phải file audio.',502);
    const bytes=new Uint8Array(await audioResponse.arrayBuffer());
    check(bytes.length>0&&bytes.length<=60*1048576,'File audio rỗng hoặc vượt giới hạn 60 MB.',413);
    const key=root+'music/audio/'+job.id;
    await bucket.put(key,bytes,{httpMetadata:{contentType,cacheControl:'private, no-store'}});
    job.audio_key=key;job.audio_content_type=contentType;job.status='succeeded';job.completed_at=new Date().toISOString();
    job.seed=result.seed??null;
  }else if(state.status==='IN_PROGRESS')job.status='running';
  else job.status='queued';
  await saveMusicJob(bucket,root,job);
  return job;
}
async function listMusicJobs(bucket,root){
  const page=await bucket.list({prefix:root+'music/job/',limit:30});
  const jobs=await Promise.all(page.objects.map(async o=>{const x=await bucket.get(o.key);return x?await x.json():null;}));
  return jobs.filter(Boolean).sort((a,b)=>b.created_at.localeCompare(a.created_at)).map(j=>({id:j.id,title:j.title,status:j.status,language:j.language,duration:j.duration,created_at:j.created_at,audio_ready:!!j.audio_key,error:j.error}));
}

async function mcp(req,bucket,root){
  const msg=await readJson(req);const id=msg.id??null;const reply=result=>response({jsonrpc:'2.0',id,result});
  if(msg.method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
  if(msg.method==='initialize')return reply({protocolVersion:['2025-03-26','2025-06-18','2025-11-25','2026-07-28'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'craftbyte-studio',version:'0.5.0'}});
  if(msg.method==='notifications/initialized')return new Response(null,{status:202});
  if(msg.method==='tools/list')return reply({tools:TOOLS});
  if(msg.method==='ping')return reply({});
  if(msg.method!=='tools/call')return response({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}});
  try{
    check(root,'Cần đăng nhập để truy cập sản phẩm.',401);
    const a=msg.params?.arguments||{};let data;
    switch(msg.params?.name){
      case 'save_scene_draft':data=await returnScenes(bucket,root,a);break;
      case 'list_products':data=await list(bucket,root,a.cursor);break;
      case 'get_product':data=await item(bucket,root,a.id);break;
      case 'save_video_script':data=await saveScript(bucket,root,a.id,a.script,a.version);break;
      default:throw new InputError('Công cụ không tồn tại.');
    }
    return reply({content:[{type:'text',text:JSON.stringify(data)}]});
  }catch(e){return reply({isError:true,content:[{type:'text',text:e instanceof InputError?e.message:'Không xử lý được yêu cầu.'}]});}
}
export async function handle(req,env,assets){
  const url=new URL(req.url),p=url.pathname,user=req.headers.get('oai-authenticated-user-id');
  const root=user?'users/'+encodeURIComponent(user)+'/':null,bucket=env.BUCKET;
  try{
    if(p==='/muse/mcp')return await publicTemplates(req);
    if(p==='/mcp'&&req.method==='POST')return await mcp(req,bucket,root);
    if(p==='/mcp')return new Response(null,{status:405,headers:{Allow:'POST'}});
    if(!root){
      if(p.startsWith('/web-api/'))return response({error:'Mở Studio và đăng nhập ChatGPT.'},401);
      return Response.redirect(url.origin+'/signin-with-chatgpt?return_to='+encodeURIComponent(p+url.search),302);
    }
    if(p.startsWith('/web-api/')){
      if(req.method!=='GET'){
        check(req.method==='POST'&&req.headers.get('Origin')===url.origin&&req.headers.get('X-Craftbyte-Web')==='1','Yêu cầu khác nguồn.',403);
        check(req.headers.get('X-Studio-User')===user,'Tài khoản đã thay đổi. Mở lại Studio.',409);
      }
      if(p==='/web-api/me'&&req.method==='GET')return response({id:user,email:req.headers.get('oai-authenticated-user-email')||''});
      if(p==='/web-api/music/jobs'&&req.method==='POST')return response(await createMusicJob(req,env,root),202);
      if(p==='/web-api/music/jobs'&&req.method==='GET')return response(await listMusicJobs(bucket,root));
      if(p.startsWith('/web-api/music/jobs/')&&req.method==='GET'){
        const id=p.split('/').pop();return response(await refreshMusicJob(bucket,env,root,id));
      }
      if(p.startsWith('/web-api/music/audio/')&&req.method==='GET'){
        const id=p.split('/').pop(),jobObject=await bucket.get(musicJobKey(root,id));
        check(jobObject,'Không tìm thấy bài nhạc.',404);const job=await jobObject.json();
        check(job.status==='succeeded'&&job.audio_key,'Audio chưa sẵn sàng.',409);
        const audio=await bucket.get(job.audio_key);check(audio,'Không tìm thấy file audio.',404);
        return new Response(audio.body,{headers:{'Content-Type':audio.httpMetadata?.contentType||'audio/mpeg','Content-Disposition':'inline; filename="nhac-ai-'+id+'.mp3"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(p==='/web-api/mcp-status'&&req.method==='GET'){
        // Exercise the real read-only dispatcher. Never return product data
        // or claim that a particular ChatGPT client is connected.
        const probe=async(method,params)=> {
          const rpc=new Request(url.origin+'/mcp',{method:'POST',headers:{'oai-authenticated-user-id':user},
            body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
          const {result}=await (await mcp(rpc,bucket,root,env)).json();
          check(result&&!result.isError,'MCP chưa đọc được thư viện. Thử lại sau.',503);
          return result;
        };
        const {tools}=await probe('tools/list');
        await probe('tools/call',{name:'list_products',arguments:{}});
        return response({tools:tools.map(t=>t.name),library:true});
      }
      if(p==='/web-api/scene-request'&&req.method==='POST'){
        const id=crypto.randomUUID(),expires=Date.now()+24*3600000;
        await bucket.put(root+'scene-request/'+id,JSON.stringify({expires}));
        return response({id,expires});
      }
      if(p.startsWith('/web-api/scene-request/')&&req.method==='GET'){
        const {value}=await pendingDraft(bucket,root,p.slice('/web-api/scene-request/'.length));
        return response({scenes:value.scenes||null});
      }
      if(p==='/web-api/images'&&req.method==='POST'){
        const bytes=await bounded(req,10*1048576),type=imgType(bytes);
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
        await bucket.put(root+'image/'+hash,bytes,{httpMetadata:{contentType:type}});return response({hash});
      }
      if(p.startsWith('/web-api/images/')&&req.method==='GET'){
        const hash=p.split('/').pop();check(HASH.test(hash),'Ảnh không hợp lệ.');
        const object=await bucket.get(root+'image/'+hash);check(object,'Không tìm thấy ảnh.',404);
        return new Response(object.body,{headers:{'Content-Type':object.httpMetadata.contentType,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(p==='/web-api/products'&&req.method==='POST'){
        const b=await readJson(req);const key=root+productKey(b.import_id);
        const title=str(b.title,150),images=b.images;
        check(title&&Array.isArray(images)&&images.length>0&&images.length<=20&&images.every(h=>typeof h==='string'&&HASH.test(h)),'Tên hoặc danh sách ảnh không hợp lệ.');
        const row={id:b.import_id,title,price:str(b.price,100),url:webUrl(b.url,true),affiliate_url:b.affiliate_url?webUrl(b.affiliate_url):'',images};
        for(const hash of new Set(images))check(await bucket.head(root+'image/'+hash),'Ảnh chưa tải xong.');
        await bucket.put(key,JSON.stringify(row),{customMetadata:{title}});return response({id:row.id,title});
      }
      if(p==='/web-api/products'&&req.method==='GET')return response(await list(bucket,root,url.searchParams.get('cursor')));
      if(p.startsWith('/web-api/products/')&&req.method==='GET')return response(await item(bucket,root,p.split('/').pop()));
      if(p==='/web-api/script'&&req.method==='POST'){const b=await readJson(req);return response(await saveScript(bucket,root,b.id,b.script,b.version));}
      return response({error:'Không tìm thấy thao tác.'},404);
    }
    const file=assets[p==='/'?'/index.html':p==='/web'?'/web.html':p==='/music'?'/music.html':p];if(!file)return new Response('Not found',{status:404});
    const bytes=Uint8Array.from(atob(file[1]),c=>c.charCodeAt(0));
    let body=bytes;
    if(p==='/'||p==='/index.html'){
      const scope=encodeURIComponent(user).replace(/'/g,'%27');body=new TextDecoder().decode(bytes).replace('<head>','<head><meta name="studio-scope" content="'+scope+'">');
    }
    return new Response(body,{headers:{'Content-Type':file[0],'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }catch(e){return response({error:e instanceof InputError?e.message:'Không truy cập được kho dữ liệu Studio.'},e instanceof InputError?e.status:500);}
}

// Public, stateless connector for remote clients. No account, bucket,
// network access, provider jobs, credentials or project identifiers.
const templateTools=[
  spec('list_sales_templates','Liệt kê mẫu kịch bản bán hàng công khai.'),
  spec('prepare_sales_video','Tạo kịch bản và prompt từ dữ liệu người dùng cung cấp. Không tạo video.',{
    angle:{type:'string',enum:angles.map(row=>row[0])},name:{type:'string',minLength:1,maxLength:150},
    feature:{type:'string',maxLength:150},price:{type:'string',maxLength:70},seconds:{type:'integer',enum:[15,30,60]}
  },['angle','name']),
  spec('prepare_music','Soạn thông số nhạc nền không lời để nhập vào NHẠC AI trên studio.craftbyte.asia. Không tạo file nhạc.',{
    style:{type:'string',enum:Object.keys(musicStyles)},seconds:{type:'integer',enum:[30,60,90,120,180]}
  })
];
async function publicTemplates(req){
  if(req.method==='GET'&&req.headers.get('Accept')?.includes('text/html')){
    return new Response(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Craftbyte Studio · MCP cho Muse</title>
    <style>body{background:#100f0b;color:#f7f4ea;font:1rem/1.6 system-ui;margin:clamp(1rem,8vw,7rem) auto;max-width:44rem;padding:1rem}
    b,a{color:#f4c85f}h1{line-height:1.2}code{display:block;overflow-wrap:anywhere;border:1px solid #615333;background:#211d13;border-radius:12px;padding:1rem;user-select:all}
    button{background:#f4c85f;border:0;border-radius:10px;font:inherit;font-weight:600;padding:.7rem 1rem;cursor:pointer;margin:.8rem .5rem .3rem 0}
    button+button{background:#302a1c;color:#fff}#result{white-space:pre-line}</style>
    <b>craftbyte Studio</b><h1>MCP cho Muse</h1>
    <p>Dán địa chỉ này vào Muse và chọn kết nối không cần khóa. Máy chủ chỉ cung cấp mẫu công khai, không truy cập tài khoản hoặc gọi dịch vụ trả phí.</p>
    <code id="endpoint"></code><button id="copy">Sao chép địa chỉ</button><button id="test">Kiểm tra MCP</button>
    <p id="result" role="status"></p>
    <h2>Thử trong Muse</h2><p>“Dùng prepare_music soạn nhạc nền acoustic không lời 30 giây cho quảng cáo đồ gia dụng.”</p>
    <p>“Dùng list_sales_templates rồi prepare_sales_video để soạn kịch bản mở hộp 15 giây cho một chiếc bình nước.”</p>
    <p>Chép thông số nhạc vào <a href="https://studio.craftbyte.asia/#music">Nhạc AI trên VPS</a>. Việc tạo file nhạc cần cấu hình riêng.</p>
    <script>
    const url=location.origin+'/muse/mcp',result=document.getElementById('result');
    document.getElementById('endpoint').textContent=url;
    document.getElementById('copy').onclick=async()=>{
      try{await navigator.clipboard.writeText(url);result.textContent='Đã sao chép địa chỉ MCP.';}
      catch{result.textContent='Chọn địa chỉ bên trên rồi nhấn Ctrl+C hoặc ⌘C.';}
    };
    document.getElementById('test').onclick=async()=>{
      result.textContent='Đang thử kết nối…';
      async function rpc(method,params){
        const r=await fetch(url,{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
        const data=await r.json();if(!r.ok||data.error||data.result.isError)throw Error();return data.result;
      }
      try{
        await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'studio-check',version:'1'}});
        const listed=await rpc('tools/list',{});
        const music=await rpc('tools/call',{name:'prepare_music',arguments:{style:'acoustic',seconds:30}});
        const preset=JSON.parse(music.content[0].text);
        result.textContent='Kết nối thành công không cần đăng nhập. Có '+listed.tools.length+' công cụ. Mẫu nhạc 30 giây · '+preset.fields['Phong cách'];
      }catch{result.textContent='Chưa xác minh được kết nối. Vui lòng thử lại.';}
    };
    </script></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}});
  const origin=req.headers.get('Origin');
  if(origin&&![new URL(req.url).origin,'https://muse.ai','https://studio.craftbyte.asia'].includes(origin))return response({error:'Origin not allowed'},403);
  let msg;
  try{msg=await readJson(req,16000);}catch{return response({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON'}},400);}
  const id=msg?.id??null,ok=result=>response({jsonrpc:'2.0',id,result});
  const error=(code,message)=>response({jsonrpc:'2.0',id,error:{code,message}});
  if(msg?.jsonrpc!=='2.0'||typeof msg.method!=='string')return error(-32600,'Invalid Request');
  if(id===null)return new Response(null,{status:202});
  const versions=['2024-11-05','2025-03-26','2025-06-18','2025-11-25','2026-07-28'];
  const capabilities={tools:{}};
  const selected=msg.params?.protocolVersion;
  switch(msg.method){
    case 'server/discover':return ok({supportedVersions:versions,capabilities});
    case 'initialize':return ok({protocolVersion:versions.includes(selected)?selected:'2025-11-25',capabilities,serverInfo:{name:'craftbyte-templates',version:'1.0.0'}});
    case 'ping':return ok({});
    case 'tools/list':return ok({tools:templateTools});
    case 'tools/call':break;
    default:return error(-32601,'Method not found');
  }
  const name=msg.params?.name,a=msg.params?.arguments??{};
  const tool=templateTools.find(t=>t.name===name);
  if(!tool||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!Object.hasOwn(tool.inputSchema.properties,k)))return error(-32602,'Invalid tool or parameters');
  try{
    const data=name==='prepare_music'?musicPlan(a):name==='prepare_sales_video'?salesPlan(a):
      angles.map(([angle,label,category])=>({angle,label,category}));
    return ok({content:[{type:'text',text:JSON.stringify(data)}]});
  }catch(e){return ok({isError:true,content:[{type:'text',text:e.message}]});}
}
