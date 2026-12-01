'use strict';
const $=id=>document.getElementById(id);
let me, current, cursor, selecting=0, listing=0, busy=false, savedVideo, previewURL;
const status=text=>{$('status').textContent=text;};
async function api(path,data){
  const options={credentials:'same-origin',cache:'no-store'};
  if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Craftbyte-Web':'1','X-Studio-User':me.id},body:JSON.stringify(data)});
  const reply=await fetch('/web-api/'+path,options);
  if(reply.redirected||!reply.headers.get('content-type')?.includes('application/json'))throw Error('Phiên đã hết hạn. Đăng nhập lại Studio.');
  const value=await reply.json();if(!reply.ok)throw Error(value.error||'Không hoàn tất yêu cầu.');return value;
}
function resetVideo(){
  $('video').pause();$('video').removeAttribute('src');$('video').hidden=$('download').hidden=true;
  if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;savedVideo=null;$('render-status').textContent='';
}
async function select(id){
  if(busy)return;
  const run=++selecting,item=await api('products/'+encodeURIComponent(id));
  if(run!==selecting||busy)return;
  current=item;resetVideo();$('empty').hidden=true;$('editor').hidden=false;
  $('title').textContent=item.title;$('price').textContent=item.price;
  $('script').value=item.script||[item.title,item.price,'Xem chi tiết sản phẩm tại liên kết trong bài.'].filter(Boolean).join('\n');
  $('images').replaceChildren(...item.images.map(hash=>{const img=new Image();img.alt='Ảnh sản phẩm';img.src='/web-api/images/'+hash;return img;}));
}
async function list(more=false){
  if(busy)return;
  const run=++listing,page=await api('products'+(more&&cursor?'?cursor='+encodeURIComponent(cursor):''));
  if(run!==listing||busy)return;
  if(!more)$('items').replaceChildren();
  for(const item of page.items){const b=document.createElement('button');b.className='btn';b.textContent=item.title;b.onclick=()=>select(item.id).catch(e=>status(e.message));$('items').append(b);}
  cursor=page.cursor;$('more').hidden=!cursor;
  if(!more&&current)await select(current.id);
  else if(!current&&page.items.length)await select(page.items[0].id);
  status(page.items.length?'Đã cập nhật thư viện.':'Đã cập nhật. Chưa có sản phẩm.');
}
function caption(ctx,line,w){
  const words=line.split(/\s+/),lines=[];let row='';
  // Scale long captions down to fit the space above the lower margin.
  for(let size=44;size>=16;size-=2){
    ctx.font='bold '+size+'px Arial, sans-serif';lines.length=0;row='';
    for(const word of words){const next=row?row+' '+word:word;if(row&&ctx.measureText(next).width>w){lines.push(row);row=word;}else row=next;}
    if(row)lines.push(row);
    if(lines.length*size*1.3<=380||size===16){
      const bottom=1192;
      ctx.fillStyle='rgba(0,0,0,.78)';ctx.fillRect(0,bottom-lines.length*size*1.3-16,720,lines.length*size*1.3+36);
      ctx.fillStyle='white';ctx.textAlign='center';lines.forEach((t,n)=>ctx.fillText(t,360,bottom-(lines.length-n-1)*size*1.3,w));break;
    }
  }
}
async function renderVideo(){
  if(!current||busy)return;
  const lines=$('script').value.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length)throw Error('Nhập ít nhất một dòng kịch bản.');
  if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream)throw Error('Trình duyệt này chưa hỗ trợ dựng video. Mở Studio trong Chrome hoặc Edge.');
  busy=true;resetVideo();$('render').disabled=true;$('script').disabled=true;
  let stream,recorder,timer,stopOnHidden;
  try{
    const images=[...$('images').querySelectorAll('img')];await Promise.all(images.map(im=>im.decode()));
    const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
    const ctx=canvas.getContext('2d');const count=Math.max(lines.length,images.length);
    const paint=i=>{
      const im=images[i%images.length],scale=Math.min(720/im.naturalWidth,1030/im.naturalHeight),w=im.naturalWidth*scale,h=im.naturalHeight*scale;
      ctx.fillStyle='#15140e';ctx.fillRect(0,0,720,1280);ctx.drawImage(im,(720-w)/2,(1130-h)/2,w,h);caption(ctx,lines[Math.min(i,lines.length-1)],644);
    };
    paint(0);stream=canvas.captureStream(25);
    const mime=['video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime)throw Error('Trình duyệt chưa có codec video phù hợp.');
    recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:2600000});
    const chunks=[];let interrupted=false;
    const completion=new Promise((resolve,reject)=>{
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      recorder.onstop=resolve;recorder.onerror=()=>reject(Error('Trình duyệt dừng ghi video.'));
    });
    recorder.start(500);
    const start=performance.now();
    stopOnHidden=()=>{if(document.hidden&&recorder.state==='recording'){interrupted=true;recorder.stop();}};
    document.addEventListener('visibilitychange',stopOnHidden);
    timer=setInterval(()=>{if(recorder.state!=='recording')return;const i=Math.floor((performance.now()-start)/3000);if(i>=count){recorder.stop();return;}paint(i);$('render-status').textContent='Đang dựng cảnh '+(i+1)+'/'+count+' · Giữ tab này mở.';},40);
    await completion;
    if(interrupted)throw Error('Tab đã chuyển sang nền. Mở lại tab và bấm Dựng video để xuất đủ cảnh.');
    const blob=new Blob(chunks,{type:recorder.mimeType});if(!blob.size)throw Error('Không thu được video.');
    savedVideo={blob,ext:mime.includes('mp4')?'mp4':'webm'};previewURL=URL.createObjectURL(blob);
    $('video').src=previewURL;$('video').hidden=$('download').hidden=false;$('render-status').textContent='Đã dựng xong video dọc, chỉ có hình và chữ.';
  }finally{
    clearInterval(timer);if(stopOnHidden)document.removeEventListener('visibilitychange',stopOnHidden);
    if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());
    busy=false;$('render').disabled=$('script').disabled=false;
    if(!savedVideo)$('render-status').textContent='';
  }
}
async function downloadVideo(){
  if(!savedVideo)return;
  const {blob,ext}=savedVideo,filename=(current.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,80)||'craftbyte')+'.'+ext;
  if(window.showSaveFilePicker){
    let handle;
    try{handle=await showSaveFilePicker({suggestedName:filename,types:[{description:'Video',accept:{['video/'+ext]:['.'+ext]}}]});}
    catch(e){if(e.name==='AbortError')return;if(!['SecurityError','NotAllowedError'].includes(e.name))throw e;}
    if(handle){const output=await handle.createWritable();try{await output.write(blob);await output.close();}catch(e){await output.abort().catch(()=>{});throw e;}status('Đã lưu '+handle.name);return;}
  }
  const link=document.createElement('a');link.href=previewURL;link.download=filename;link.click();status('Đã gửi video đến trình tải xuống của trình duyệt.');
}
function action(id,fn){$(id).onclick=()=>fn().catch(e=>status(e.message));}
action('refresh',()=>list());action('more',()=>list(true));
action('render',renderVideo);action('download',downloadVideo);
action('save',async()=>{await api('script',{id:current.id,script:$('script').value});status('Đã lưu kịch bản.');});
(async()=>{me=await api('me');$('who').textContent=me.email||'Đã đăng nhập';await list();})().catch(e=>status(e.message));
