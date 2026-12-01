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
