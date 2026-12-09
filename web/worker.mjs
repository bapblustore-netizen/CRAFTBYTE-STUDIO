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

// Server-only bridge. Never bundle credentials, accept an arbitrary upstream,
// or fall back to BUCKET once any bridge configuration has been supplied.
const VPS_ORIGIN='https://studio.craftbyte.asia';
const BRIDGE_KEYS=['STUDIO_VPS_ORIGIN','STUDIO_MCP_OWNER_ID','STUDIO_VPS_BASIC_AUTH'];
const bridgeRequested=env=>BRIDGE_KEYS.some(key=>env[key]!==undefined);
const REVISION=/^[0-9a-f]{64}$/;
const idSchema={type:'string',format:'uuid'};
const revisionSchema={type:'string',pattern:'^[0-9a-f]{64}$'};
const pagingSchema={cursor:{type:'string',pattern:'^[0-9]{1,7}$'},limit:{type:'integer',minimum:1,maximum:50}};
function bridgeSpec(name,description,properties={},required=[]){
  const writes=['save_project_script','save_video_script','render_clip'].includes(name);
  return {...spec(name,description,properties,required),annotations:{readOnlyHint:!writes,
    destructiveHint:name==='save_project_script'||name==='save_video_script',
    idempotentHint:name==='render_clip'||!writes,openWorldHint:false}};
}
const BRIDGE_TOOLS=[
  bridgeSpec('list_projects','Liệt kê dự án thật trên VPS Studio; không dùng kho Site cũ.',{...pagingSchema,studio:{type:'string',maxLength:50}}),
  bridgeSpec('get_project','Đọc dự án VPS, cảnh, tài nguyên và revision để đối chiếu trước khi sửa hoặc dựng.',{id:idSchema},['id']),
  bridgeSpec('list_assets','Liệt kê tài nguyên đã có trong thư viện VPS.',pagingSchema),
  bridgeSpec('get_asset','Đọc thông tin tài nguyên VPS. Có track audio vẫn cần nghe kiểm tra.',{id:idSchema},['id']),
  bridgeSpec('list_jobs','Liệt kê tác vụ media trên VPS; không đồng nghĩa đã xuất bản.',pagingSchema),
  bridgeSpec('get_job','Đọc trạng thái tác vụ và đường dẫn thành phẩm còn được Basic Auth bảo vệ.',{id:idSchema},['id']),
  bridgeSpec('get_pipeline','Đọc tiến trình thực tế của dự án VPS.',{project_id:idSchema},['project_id']),
  bridgeSpec('save_project_script','Chỉ thay các cảnh của dự án VPS khi revision còn khớp. Giữ đầy đủ title, text, duration, image_id của từng cảnh muốn lưu.',{
    project_id:idSchema,expected_revision:revisionSchema,scenes:{type:'array',minItems:1,maxItems:20,items:{type:'object',additionalProperties:false,
      properties:{title:{type:'string',maxLength:90},text:{type:'string',minLength:1,maxLength:350},duration:{type:'number',minimum:2,maximum:30},image_id:{type:'string',maxLength:36}},
      required:['title','text','duration','image_id']}}},['project_id','expected_revision','scenes']),
  bridgeSpec('render_clip','Xếp hàng cắt video của dự án clip đã lưu, chỉ FFmpeg, voice=none. Không tạo AI/audio, gọi provider hoặc đăng bài. Tạo request_id UUID một lần và dùng lại khi thử lại.',
    {project_id:idSchema,expected_revision:revisionSchema,request_id:idSchema},['project_id','expected_revision','request_id']),
  bridgeSpec('list_products','Tương thích: liệt kê dự án product trên VPS, không đọc kho Site cũ.',pagingSchema),
  bridgeSpec('get_product','Tương thích: đọc sản phẩm VPS, kịch bản và revision. images chứa ID tài nguyên VPS.',{id:idSchema},['id']),
  bridgeSpec('save_video_script','Tương thích: thay lời từng cảnh đã có, giữ title/duration/image_id. Cần revision và đúng số dòng/cảnh; dùng save_project_script nếu cần thay cấu trúc.',
    {id:idSchema,script:{type:'string',minLength:1,maxLength:4000},expected_revision:revisionSchema},['id','script','expected_revision'])
];
function bridgeConfig(env,user){
  const values=BRIDGE_KEYS.map(key=>env[key]);
  check(values.every(v=>typeof v==='string'&&v.length>0),'Cầu nối VPS chưa được cấu hình đầy đủ; kho Site cũ không được dùng thay thế.',503);
  const [origin,owner,authorization]=values;
  let parsed,decoded;
  try{parsed=new URL(origin);}catch{throw new InputError('Cấu hình địa chỉ VPS không hợp lệ.',503);}
  check(parsed.origin===VPS_ORIGIN&&parsed.protocol==='https:'&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash&&!parsed.username&&!parsed.password&&!/\s/.test(origin),
    'Cấu hình địa chỉ VPS không hợp lệ.',503);
  check(owner.length<=256&&owner.trim()===owner&&!/[\r\n\0]/.test(owner),'Cấu hình chủ sở hữu chưa hợp lệ.',503);
  check(authorization.length<=4096&&/^Basic [A-Za-z0-9+/]+={0,2}$/.test(authorization),'Cấu hình xác thực VPS chưa hợp lệ.',503);
  try{decoded=atob(authorization.slice(6));}catch{throw new InputError('Cấu hình xác thực VPS chưa hợp lệ.',503);}
  const separator=decoded.indexOf(':');
  check(separator>0&&separator<decoded.length-1&&!/[\r\n\0]/.test(decoded),'Cấu hình xác thực VPS chưa hợp lệ.',503);
  check(user&&user===owner,'Tài khoản này chưa được cấp quyền dùng cầu nối VPS.',403);
  return {origin:VPS_ORIGIN,authorization,redactions:[authorization,authorization.slice(6),decoded,decoded.slice(separator+1)]};
}
function bridgeArgs(args,allowed){
  check(args&&typeof args==='object'&&!Array.isArray(args)&&Object.keys(args).every(k=>allowed.includes(k)),'Tham số công cụ không hợp lệ.');
}
function bridgeId(value){check(typeof value==='string'&&UUID.test(value),'ID VPS cần là UUID hợp lệ.');return value;}
function bridgeRevision(value){check(typeof value==='string'&&REVISION.test(value),'Đọc lại dự án để lấy expected_revision trước khi thay đổi.');return value;}
function bridgePaging(args,studio){
  const cursor=args.cursor??'0',limit=args.limit??25;
  check(typeof cursor==='string'&&/^\d{1,7}$/.test(cursor)&&Number(cursor)<=1000000,'Cursor không hợp lệ.');
  check(Number.isInteger(limit)&&limit>=1&&limit<=50,'Giới hạn danh sách từ 1 đến 50.');
  const query=new URLSearchParams({cursor,limit:String(limit)});
  if(studio){check(typeof studio==='string'&&/^[a-z][a-z-]{0,49}$/.test(studio),'Studio không hợp lệ.');query.set('studio',studio);}
  return '?'+query;
}
function bridgeScenes(value){
  check(Array.isArray(value)&&value.length>0&&value.length<=20,'Kịch bản cần từ 1 đến 20 cảnh.');
  for(const scene of value){
    bridgeArgs(scene,['title','text','duration','image_id']);
    check(typeof scene.title==='string'&&scene.title.length<=90&&typeof scene.text==='string'&&scene.text.trim()&&scene.text.length<=350,
      'Mỗi cảnh cần tiêu đề tối đa 90 và nội dung từ 1 đến 350 ký tự.');
    check(typeof scene.duration==='number'&&Number.isFinite(scene.duration)&&scene.duration>=2&&scene.duration<=30,'Thời lượng cảnh từ 2 đến 30 giây.');
    check(typeof scene.image_id==='string'&&(scene.image_id===''||UUID.test(scene.image_id)),'Giữ image_id hợp lệ của từng cảnh, hoặc để trống rõ ràng.');
  }
  return value;
}
function bridgeRedact(value,secrets,depth=0){
  check(depth<=64,'Phản hồi VPS có cấu trúc quá sâu.',502);
  if(typeof value==='string')return secrets.reduce((s,secret)=>s.split(secret).join('[đã ẩn]'),value);
  if(Array.isArray(value))return value.map(v=>bridgeRedact(v,secrets,depth+1));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[bridgeRedact(k,secrets,depth+1),bridgeRedact(v,secrets,depth+1)]));
  return value;
}
async function bridgeFetch(config,path,method='GET',body){
  const target=new URL(path,config.origin),p=target.pathname;
  const uid='[0-9a-fA-F-]{36}';
  const read=method==='GET'&&(new RegExp('^/api/mcp-bridge/(projects|assets|jobs)(/'+uid+')?$').test(p)||new RegExp('^/api/mcp-bridge/projects/'+uid+'/pipeline$').test(p));
  const write=(method==='PATCH'&&new RegExp('^/api/mcp-bridge/projects/'+uid+'/scenes$').test(p))||(method==='POST'&&p==='/api/mcp-bridge/render-clip');
  check(target.origin===config.origin&&!target.username&&!target.password&&!target.hash&&(read||write),'Thao tác ngoài phạm vi cầu nối.');
  check([...target.searchParams.keys()].every(k=>['cursor','limit','studio'].includes(k))&&(!target.search||/^\/api\/mcp-bridge\/(projects|assets|jobs)$/.test(p)),
    'Tham số đường dẫn không được hỗ trợ.');
  let upstream;
  try{
    upstream=await fetch(target.href,{method,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(15000),
      headers:{Authorization:config.authorization,Accept:'application/json',...(body?{'Content-Type':'application/json',Origin:config.origin}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
  }catch{
    throw new InputError('Chưa nhận được phản hồi VPS. Nếu vừa dựng clip, dùng lại request_id để kiểm tra; không tạo yêu cầu mới.',502);
  }
  if(upstream.status>=300&&upstream.status<400)throw new InputError('VPS yêu cầu chuyển hướng; cầu nối đã dừng để giữ an toàn thông tin xác thực.',502);
  if(!upstream.ok){
    const messages={401:'VPS chưa chấp nhận thông tin xác thực của cầu nối.',403:'VPS từ chối quyền truy cập của cầu nối.',404:'Không tìm thấy dữ liệu hoặc phiên bản API cầu nối trên VPS.',
      409:'Dự án hoặc mã yêu cầu không còn khớp. Đọc lại và đối chiếu tác vụ trước khi thử lại.',422:'Dữ liệu chưa hợp lệ với API VPS.',429:'Hàng đợi VPS đã đầy. Kiểm tra tác vụ trước khi gửi lại.',503:'VPS đang cập nhật hoặc chưa sẵn sàng. Giữ nguyên request_id khi thử lại.'};
    throw new InputError(messages[upstream.status]||'VPS không thực hiện yêu cầu. Kiểm tra dự án và giới hạn của công cụ.',upstream.status);
  }
  check((upstream.headers.get('content-type')||'').split(';')[0].trim()==='application/json','VPS chưa trả dữ liệu JSON hợp lệ.',502);
  let data;
  try{data=JSON.parse(new TextDecoder().decode(await bounded(upstream,2*1024*1024)));}
  catch{throw new InputError('Phản hồi VPS thiếu hoặc vượt giới hạn; không đổi sang kho Site cũ.',502);}
  check(data&&typeof data==='object'&&!Array.isArray(data)&&data.source==='vps','Phản hồi không đúng hợp đồng cầu nối VPS.',502);
  // Refuse a credential echo rather than altering project text and possibly
  // writing that altered text back through the compatibility script tool.
  const safe=bridgeRedact(data,config.redactions);
  check(JSON.stringify(safe)===JSON.stringify(data),'Phản hồi VPS chứa thông tin xác thực; cầu nối đã dừng và không trả dữ liệu này.',502);
  return data;
}
async function bridgeCall(name,args,config){
  let path;
  if(['list_projects','list_products','list_assets','list_jobs'].includes(name)){
    bridgeArgs(args,name==='list_projects'?['cursor','limit','studio']:['cursor','limit']);
    path=name==='list_assets'?'assets':name==='list_jobs'?'jobs':'projects';
    return bridgeFetch(config,'/api/mcp-bridge/'+path+bridgePaging(args,name==='list_products'?'product':args.studio));
  }
  if(['get_project','get_product','get_asset','get_job'].includes(name)){
    bridgeArgs(args,['id']);const id=bridgeId(args.id);
    path=name==='get_asset'?'assets':name==='get_job'?'jobs':'projects';
    const data=await bridgeFetch(config,'/api/mcp-bridge/'+path+'/'+id);
    if(name!=='get_product')return data;
    const p=data.project;check(p?.studio==='product','ID này không phải dự án sản phẩm trên VPS.',404);
    return {source:'vps',id:p.id,title:p.title,revision:data.revision,price:p.fields?.['Giá bán']||'',url:p.fields?.['URL nguồn']||p.fields?.['Link sản phẩm']||'',
      affiliate_url:p.fields?.['Link affiliate']||'',images:[...new Set([p.image_id,...(p.scenes||[]).map(s=>s.image_id)].filter(Boolean))],
      image_reference_type:'vps_asset_id',scenes:p.scenes||[],script:(p.scenes||[]).map(s=>s.text).join('\n')};
  }
  if(name==='get_pipeline'){
    bridgeArgs(args,['project_id']);return bridgeFetch(config,'/api/mcp-bridge/projects/'+bridgeId(args.project_id)+'/pipeline');
  }
  if(name==='save_project_script'){
    bridgeArgs(args,['project_id','expected_revision','scenes']);
    return bridgeFetch(config,'/api/mcp-bridge/projects/'+bridgeId(args.project_id)+'/scenes','PATCH',
      {expected_revision:bridgeRevision(args.expected_revision),scenes:bridgeScenes(args.scenes)});
  }
  if(name==='save_video_script'){
    bridgeArgs(args,['id','script','expected_revision']);const id=bridgeId(args.id),revision=bridgeRevision(args.expected_revision);
    check(typeof args.script==='string'&&args.script.trim()&&args.script.length<=4000,'Kịch bản cần từ 1 đến 4000 ký tự.');
    const data=await bridgeFetch(config,'/api/mcp-bridge/projects/'+id),p=data.project;
    check(p?.studio==='product','ID này không phải dự án sản phẩm trên VPS.',404);
    check(data.revision===revision,'Dự án đã thay đổi; đọc lại trước khi lưu.',409);
    const lines=args.script.split(/\r?\n/).filter(line=>line.trim());
    check(Array.isArray(p.scenes)&&p.scenes.length===lines.length&&lines.length>0,
      'Để thay số cảnh, dùng save_project_script với đầy đủ title, text, duration và image_id.',409);
    const scenes=p.scenes.map((s,i)=>({title:s.title,text:lines[i],duration:s.duration,image_id:s.image_id||''}));
    const saved=await bridgeFetch(config,'/api/mcp-bridge/projects/'+id+'/scenes','PATCH',{expected_revision:revision,scenes:bridgeScenes(scenes)});
    return {source:'vps',id,saved:true,revision:saved.revision};
  }
  if(name==='render_clip'){
    bridgeArgs(args,['project_id','expected_revision','request_id']);
    return bridgeFetch(config,'/api/mcp-bridge/render-clip','POST',{project_id:bridgeId(args.project_id),expected_revision:bridgeRevision(args.expected_revision),request_id:bridgeId(args.request_id)});
  }
  throw new InputError('Công cụ không tồn tại trong cầu nối VPS.');
}
function bridgePage(message,status=200){
  return new Response('<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Craftbyte Studio · VPS</title><style>body{font:18px/1.65 system-ui;background:#14130f;color:#faf7ed;margin:0;padding:8vh 7vw}main{max-width:760px;margin:auto}h1{font-size:32px}a{display:inline-block;color:#f4c85f;padding:12px 0}small{display:block;color:#d9d3c0}</style><main><h1>Studio dùng chung dự án trên VPS</h1><p>'+message+'</p><p>Kho Site cũ được giữ nguyên và tạm dừng ghi. Chưa chuyển dữ liệu tự động. Mở VPS để nhập sản phẩm, clip hoặc chỉnh thiết lập; MCP dùng dự án và tác vụ tại đó.</p><a href="'+VPS_ORIGIN+'/#library" target="_blank" rel="noopener noreferrer">Mở Craftbyte Studio trên VPS</a><small>Đăng nhập Basic Auth của VPS vẫn được giữ. Cầu nối không cấp quota video hoặc giọng đọc từ gói ChatGPT.</small></main></html>',
    {status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"}});
}

async function mcp(req,bucket,root,env){
  const msg=await readJson(req);const id=msg.id??null;const reply=result=>response({jsonrpc:'2.0',id,result});
  if(msg.method==='server/discover')return reply({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
  if(msg.method==='initialize')return reply({protocolVersion:['2025-03-26','2025-06-18','2025-11-25','2026-07-28'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'craftbyte-studio',version:'0.5.0'}});
  if(msg.method==='notifications/initialized')return new Response(null,{status:202});
  if(msg.method==='tools/list')return reply({tools:bridgeRequested(env)?BRIDGE_TOOLS:TOOLS});
  if(msg.method==='ping')return reply({});
  if(msg.method!=='tools/call')return response({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}});
  try{
    check(root,'Cần đăng nhập để truy cập sản phẩm.',401);
    const a=msg.params?.arguments||{};let data;
    if(bridgeRequested(env)){
      const config=bridgeConfig(env,req.headers.get('oai-authenticated-user-id'));
      data=await bridgeCall(msg.params?.name,a,config);
      return reply({content:[{type:'text',text:JSON.stringify(data)}]});
    }
    switch(msg.params?.name){
      case 'list_products':data=await list(bucket,root,a.cursor);break;
      case 'get_product':data=await item(bucket,root,a.id);break;
      case 'save_video_script':data=await saveScript(bucket,root,a.id,a.script);break;
      default:throw new InputError('Công cụ không tồn tại.');
    }
    return reply({content:[{type:'text',text:JSON.stringify(data)}]});
  }catch(e){return reply({isError:true,content:[{type:'text',text:JSON.stringify({error:e instanceof InputError?e.message:'Không xử lý được yêu cầu.',status:e instanceof InputError?e.status:500})}]});}
}
export async function handle(req,env,assets){
  const url=new URL(req.url),p=url.pathname,user=req.headers.get('oai-authenticated-user-id');
  const root=user?'users/'+encodeURIComponent(user)+'/':null,bucket=env.BUCKET;
  try{
    if(p==='/mcp'&&req.method==='POST')return await mcp(req,bucket,root,env);
    if(p==='/mcp')return new Response(null,{status:405,headers:{Allow:'POST'}});
    if(!root){
      if(p.startsWith('/web-api/'))return response({error:'Mở Studio và đăng nhập ChatGPT.'},401);
      return Response.redirect(url.origin+'/signin-with-chatgpt?return_to='+encodeURIComponent(p+url.search),302);
    }
    if(bridgeRequested(env)){
      if(p==='/web-api/me'&&req.method==='GET')return response({id:user,email:req.headers.get('oai-authenticated-user-email')||'',mode:'vps',legacy_read_only:true});
      const landing=['/','/index.html','/web','/web.html'].includes(p);
      try{bridgeConfig(env,user);}catch(e){if(landing&&e instanceof InputError)return bridgePage(e.message,e.status);throw e;}
      if(p.startsWith('/web-api/'))return response({error:'Kho Site cũ đã tạm dừng ghi/đọc qua giao diện. Dùng MCP và dự án trên VPS; chưa chuyển dữ liệu tự động.',studio_url:VPS_ORIGIN},409);
      if(landing)return bridgePage('Cầu nối đã được cấu hình dùng dữ liệu VPS. Trạng thái kết nối thực tế được kiểm tra khi gọi công cụ; không còn lưu kịch bản riêng vào Site.');
    }
    if(p.startsWith('/web-api/')){
      if(req.method!=='GET'){
        check(req.method==='POST'&&req.headers.get('Origin')===url.origin&&req.headers.get('X-Craftbyte-Web')==='1','Yêu cầu khác nguồn.',403);
        check(req.headers.get('X-Studio-User')===user,'Tài khoản đã thay đổi. Mở lại Studio.',409);
      }
      if(p==='/web-api/me'&&req.method==='GET')return response({id:user,email:req.headers.get('oai-authenticated-user-email')||''});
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
    const file=assets[p==='/'?'/index.html':p==='/web'?'/web.html':p];if(!file)return new Response('Not found',{status:404});
    const bytes=Uint8Array.from(atob(file[1]),c=>c.charCodeAt(0));
    let body=bytes;
    if(p==='/'||p==='/index.html'){
      const scope=encodeURIComponent(user).replace(/'/g,'%27');body=new TextDecoder().decode(bytes).replace('<head>','<head><meta name="studio-scope" content="'+scope+'">');
    }
    return new Response(body,{headers:{'Content-Type':file[0],'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }catch(e){return response({error:e instanceof InputError?e.message:'Không truy cập được kho dữ liệu Studio.'},e instanceof InputError?e.status:500);}
}
