importScripts('web.js');
function allowed(url){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname.endsWith('.susercontent.com')||u.hostname==='susercontent.com'||u.hostname==='cf.shopee.vn');}catch{return false;}}
let busy=false;
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||!['download','import','web'].includes(message.action))return;
 (async()=>{if(busy)throw new Error('Một tác vụ đang chạy. Hãy chờ hoàn tất.');busy=true;try{
  const p=message.product;if(!p||!Array.isArray(p.images)||!p.images.length||p.images.length>20||!p.images.every(allowed))throw new Error('Danh sách ảnh không hợp lệ.');
  if(message.action==='download'){for(let i=0;i<p.images.length;i++)await chrome.downloads.download({url:p.images[i],filename:`craftbyte-shopee/${p.import_id}/image-${String(i+1).padStart(2,'0')}.jpg`,conflictAction:'uniquify'});return 'Đã gửi ảnh vào hàng đợi tải của Chrome. Kiểm tra chrome://downloads.';}
  const {pairing}=await chrome.storage.local.get('pairing');if(message.action==='import'&&!pairing)throw new Error('Nhập mã ghép nối lấy từ studio localhost.');
  const web=message.action==='web'?await webConnection():null;const hashes=[];
  const form=new FormData();form.append('metadata',JSON.stringify({...p,images:undefined}));let total=0;
  for(let i=0;i<p.images.length;i++){const r=await fetch(p.images[i],{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error(`Tải ảnh lỗi ${r.status}.`);if(!/^image\/(jpeg|png|webp)/i.test(r.headers.get('content-type')||''))throw new Error('Máy chủ không trả ảnh JPG/PNG/WebP.');const reader=r.body.getReader(),chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;total+=value.length;if(n>10*1048576||total>40*1048576){await reader.cancel();throw new Error('Giới hạn 10 MB/ảnh, 40 MB/lần gửi.');}chunks.push(value);}const blob=new Blob(chunks,{type:r.headers.get('content-type')});if(web)hashes.push(await web.image(blob));else form.append('images',blob,`image-${i+1}.jpg`);}
  if(web){const saved=await web.finish(p,hashes);return 'Đã gửi “'+saved.title+'” vào Studio web. Mở mục Sản phẩm Shopee rồi bấm Cập nhật.';}
  const r=await fetch('http://127.0.0.1:8080/api/extension/import',{method:'POST',headers:{'X-Craftbyte-Key':pairing},body:form,signal:AbortSignal.timeout(60000)});let data;try{data=await r.json();}catch{throw new Error('Backend không trả JSON. Kiểm tra studio đang chạy.');}if(!r.ok)throw new Error(typeof data.detail==='string'?data.detail:`Nhập thất bại ${r.status}.`);return `Đã nhập “${data.title}”. Mở Thư viện dự án trong studio và bấm Cập nhật trang.`;
 }finally{busy=false;}})().then(async message=>{await chrome.storage.local.set({lastStatus:message});reply({ok:true,message});}).catch(async e=>{const message=e.message||'Không kết nối được. Kiểm tra start.bat và quyền localhost.';await chrome.storage.local.set({lastStatus:message});reply({ok:false,error:message});});return true;
});
