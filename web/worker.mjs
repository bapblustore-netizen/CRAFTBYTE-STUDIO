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
  return {...await obj.json(),script:script?await script.text():''};
}
async function list(bucket,root,cursor){
  const page=await bucket.list({prefix:root+'product/',limit:50,cursor:cursor||undefined,include:['customMetadata']});
  return {items:page.objects.map(o=>({id:o.key.split('/').pop(),title:o.customMetadata?.title||'Sản phẩm'})),cursor:page.truncated?page.cursor:null};
}
async function saveScript(bucket,root,id,script){
  check(typeof script==='string'&&script.trim()&&script.length<=4000,'Kịch bản cần từ 1 đến 4000 ký tự.');
  check(await bucket.head(root+productKey(id)),'Không tìm thấy sản phẩm.',404);
  await bucket.put(root+'script/'+id,script.trim());return {id,saved:true};
}
const spec=(name,description,properties={},required=[])=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
  annotations:{readOnlyHint:name!=='save_video_script',destructiveHint:name==='save_video_script',openWorldHint:false}});
const TOOLS=[spec('list_products','Liệt kê sản phẩm Shopee trong Studio của người đang đăng nhập.',{cursor:{type:'string'}}),
  spec('get_product','Đọc thông tin sản phẩm và kịch bản đã lưu.',{id:{type:'string'}},['id']),
  spec('save_video_script','Lưu hoặc thay thế kịch bản tiếng Việt cho sản phẩm. Dùng mỗi dòng cho một cảnh.',{id:{type:'string'},script:{type:'string',maxLength:4000}},['id','script'])];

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
      case 'list_products':data=await list(bucket,root,a.cursor);break;
      case 'get_product':data=await item(bucket,root,a.id);break;
      case 'save_video_script':data=await saveScript(bucket,root,a.id,a.script);break;
      default:throw new InputError('Công cụ không tồn tại.');
    }
    return reply({content:[{type:'text',text:JSON.stringify(data)}]});
  }catch(e){return reply({isError:true,content:[{type:'text',text:e instanceof InputError?e.message:'Không xử lý được yêu cầu.'}]});}
}
export async function handle(req,env,assets){
  const url=new URL(req.url),p=url.pathname,user=req.headers.get('oai-authenticated-user-id');
  const root=user?'users/'+encodeURIComponent(user)+'/':null,bucket=env.BUCKET;
  try{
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
      if(p==='/web-api/script'&&req.method==='POST'){const b=await readJson(req);return response(await saveScript(bucket,root,b.id,b.script));}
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
