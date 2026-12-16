import { ExplainerStage } from './engine/stage.js';
import { loadStoryFonts } from './type.mjs';
import { drawCard, checkFrame } from './cards.mjs?v=vn2';
const starter=()=>({
  brand:'Dấu vết văn minh',title:'Câu chuyện mới',style:'illustrated-civilization-story',ratio:'4:5',
  cards:[{label:'Mở đầu',heading:'Bạn thấy gì trong chiếc gương?',text:'',art:'mirror'},
    {label:'Manh mối',heading:'Nhìn kỹ hơn một chút',text:'',art:'stars'},
    {label:'Lời giải',heading:'Khi bình minh đến',text:'',art:'dawn'}],notes:''
});
const get=async(path,data)=>{
  const res=await fetch('/api/story/'+path,{cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json','X-Craftbyte-Admin':'story'},body:JSON.stringify(data)}:{})});
  if(!res.ok)throw Error((await res.json().catch(()=>null))?.detail||'Studio chưa phản hồi');
  return res.json();
};
function download(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
class Poster extends ExplainerStage{
  _setupDOM(){ this.canvas=this.container;this.ctx=this.canvas.getContext('2d');this.domLayer={style:{},children:[]} }
  _fitViewport(){}
  _bindGlobals(){}
}
async function bitmap(src){
  if(!src)return null;
  if(!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(src)||src.length>1700000)throw Error('Ảnh cần là JPEG nội bộ, tối đa 1,2 MB.');
  const img=new Image();img.src=src;await img.decode();return img;
}
async function resize(file){
  if(!file || !['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12582912)throw Error('Chọn JPG, PNG hoặc WebP dưới 12 MB.');
  const im=await createImageBitmap(file);
  const cv=document.createElement('canvas'),ratio=Math.min(1,1800/Math.max(im.width,im.height));
  cv.width=Math.max(1,Math.round(im.width*ratio));cv.height=Math.max(1,Math.round(im.height*ratio));
  cv.getContext('2d').drawImage(im,0,0,cv.width,cv.height);im.close();
  return cv.toDataURL('image/jpeg',.89);
}
export async function openEditor(host,key,onDrafts=()=>{}){
  host.innerHTML=`
    <div class="st-header"><div><span class="st-over">CRAFTBYTE &nbsp; / &nbsp; EXPLAINER VIDEO</span>
    <h1>Story Studio</h1></div><div class="st-actions">
    <button class="btn" id="st-save">Lưu bản nháp</button>
    <button class="btn primary" id="st-export">Xuất bộ ảnh</button></div></div>
    <div class="st-bar"><select id="st-library" aria-label="Bản nháp đã lưu"></select>
    <span id="st-engine"></span><button class="btn small" id="st-install" hidden>Cài Explainer trên VPS</button></div>
    <div class="st-msg" aria-live="polite"><span id="st-status"></span><a class="btn small" id="st-proof" target="_blank" rel="noopener" hidden>Xem JPG trên VPS</a><a class="btn primary" id="st-download" hidden>Tải bộ ảnh ZIP</a></div>
    <div class="st-work">
     <div class="st-panel st-preview"><div class="st-bar"><span id="st-pos"></span><select id="st-ratio" aria-label="Tỷ lệ ảnh"><option value="4:5">4:5 · Bài đăng</option><option value="9:16">9:16 · Ảnh dọc</option></select></div>
      <canvas id="st-canvas" aria-label="Xem trước ảnh"></canvas>
      <div id="st-strip"></div>
      <div class="st-actions"><button class="btn small" id="st-jpg">Tải ảnh đang xem</button><button class="btn small" id="st-add">＋ Thêm ảnh</button></div></div>
     <div class="st-panel st-form">
      <div class="st-row"><label>Tên bản nháp<input id="st-title" maxlength="86"></label><label>Tên series<input id="st-brand" maxlength="48"></label></div>
      <div class="st-row"><label>Bảng màu Explainer<select id="st-style"></select></label><label>Hình nền<select data-field="art"><option value="stars">Trăng và sao</option><option value="mirror">Gương đồng</option><option value="dawn">Bình minh</option></select></label></div>
      <div class="st-bar"><span id="st-palette"></span><label class="btn small">Chọn ảnh nền<input id="st-upload" type="file" accept="image/jpeg,image/png,image/webp" hidden></label><button class="btn small" id="st-clear" hidden>Gỡ ảnh nền</button></div>
      <label>Nhãn nhỏ<input data-field="label" maxlength="48"></label>
      <label>Tiêu đề ảnh<textarea data-field="heading" maxlength="95" rows="2"></textarea></label>
      <label>Lời kể<textarea data-field="text" maxlength="210" rows="3"></textarea></label>
      <label>Nguồn hoặc chú thích<input data-field="note" maxlength="90"></label>
      <div class="st-actions"><button class="btn small" id="st-back">← Đổi vị trí</button><button class="btn small" id="st-next">Đổi vị trí →</button><button class="btn small" id="st-remove">Bỏ thẻ</button></div>
      <details><summary>Nội dung đăng và mô tả thay thế</summary><label>Mô tả ảnh hiện tại<textarea data-field="alt" maxlength="400"></textarea></label><label>Bài viết, caption và nguồn<textarea id="st-notes" rows="8" maxlength="18000"></textarea></label></details>
      <details id="st-transfer"><summary>Nhập và tải bản thảo JSON</summary>
        <textarea id="st-import" aria-label="Dữ liệu bản thảo" rows="3" placeholder="Dán nội dung JSON của Story Studio"></textarea>
        <div class="st-actions"><button id="st-load" class="btn small">Mở bản thảo</button><button class="btn small" id="st-json">Tải JSON</button></div>
      </details>
     </div>
    </div><p class="st-hint">Lưu mỗi lần sửa thành một phiên bản riêng. Bộ ảnh không tự đăng lên mạng xã hội.</p>`;
  const $=s=>host.querySelector('#st-'+s);
  const show=s=>{$('status').textContent=s};
  const run=fn=>async e=>{const el=e.currentTarget;el.disabled=true;try{await fn(e)}catch(err){show(err.message)}finally{el.disabled=false}};
  let book=starter(),idx=0,seq=0,version=0,all=[],ready=false,dirty=false;
  const fields=[...host.querySelectorAll('[data-field]')];
  const cv=$('canvas'),stage=new Poster({container:cv,capture:true,duration:10});
  const buttons=(obj)=>{for(const [id,action] of Object.entries(obj))$(id).onclick=run(action)};
  let proofs=[];
  function proof(){
    const url=proofs[idx];
    $('proof').hidden=!url;
    if(url)$('proof').href=url;
    else $('proof').removeAttribute('href');
  }
  function invalidate(){dirty=true;version++;link({});show('Đang chỉnh sửa · chưa lưu')}
  async function preview(){
    proof();
    const request=++seq;
    const card=book.cards[idx];
    $('clear').hidden=!card.image;
    $('pos').textContent='Ảnh '+(idx+1)+' / '+book.cards.length;
    const palette=all.find(o=>o.id===book.style).palette;
    $('palette').replaceChildren(...palette.slice(0,6).map(color=>{const chip=document.createElement('i');chip.style.background=color;return chip}));
    await loadStoryFonts();
    const img=await bitmap(card.image);
    if(request!==seq)return;
    if(stage.aspect!==book.ratio){stage.aspect=book.ratio;stage._applyDimensions()}
    stage.renderCallback=(_,st)=>drawCard(st,book,idx,palette,img);
    stage.seekTo(idx+.5);
    const issues=checkFrame({texts:stage.frameTexts,width:stage.W,height:stage.H});
    if(issues.length)show('Kiểm tra lại phần chữ · '+issues[0])
  }
  function fill(){
    for(let k of ['title','brand','ratio','style','notes'])$(k).value=book[k]||'';
    for(let field of fields)field.value=book.cards[idx][field.dataset.field]||'';
    $('strip').replaceChildren(...book.cards.map((c,n)=>{
      const b=document.createElement('button');b.textContent=n+1;b.title=c.heading;b.setAttribute('aria-pressed',String(n===idx));
      b.onclick=()=>{idx=n;fill()};return b
    }));
    preview().catch(err=>show(err.message))
  }
  function changed(){invalidate();fill()}
  function link(info){
    proofs=info.images||[];proof();
    $('download').hidden=!info.archive;
    if(info.archive)$('download').href=info.archive;
    else $('download').removeAttribute('href');
  }
  function reset(data){book=data;idx=0;version++;dirty=false;fill()}
  const canReplace=()=>!dirty||confirm('Mở bản khác và bỏ các chỉnh sửa chưa lưu?');
  async function library(selected){
    const items=await get('drafts');
    if(host.isConnected)onDrafts(items);
    $('library').replaceChildren(new Option('Bản nháp mới',''),...items.map(o=>new Option(o.title+' · '+o.ratio+' · '+new Date(o.created).toLocaleString('vi-VN'),o.id)));
    $('library').value=selected||''
  }
  async function open(id){
    const data=id?await get('drafts/'+id):null;
    reset(data?data.draft:starter());link(data||{});
    history.replaceState(null,'',id?'#story/'+id:'#story');show(id?'Đã mở bản nháp':'')
  }
  function engine(s){
    ready=s.ready;
    $('engine').textContent=ready?'● VPS sẵn sàng · '+s.count+' bảng màu':(s.detail||'Xem trước trên thiết bị');
    $('install').hidden=ready||s.installing;
    if(s.installing)setTimeout(async()=>{if(host.isConnected)try{engine(await get('engine'))}catch(e){show(e.message)}},3000)
  }
  async function save(exportSet){
    if(!book.cards.every(c=>c.heading.trim())||!book.title.trim()||!book.brand.trim())throw Error('Điền đủ tiêu đề trước khi lưu.');
    if(exportSet&&!ready)throw Error('Cần cài bộ xuất ảnh trên VPS. Bạn vẫn có thể tải ảnh đang xem.');
    const rev=version;
    show('Đang lưu bản nháp…');
    let result=await get('drafts',book);
    if(rev!==version||!host.isConnected)return;
    dirty=false;history.replaceState(null,'','#story/'+result.id);await library(result.id);
    if(exportSet){
      show('Đang xuất ảnh trên VPS…');result=await get('render',{id:result.id});
    }
    if(rev!==version||!host.isConnected)return;
    link(result);show(exportSet?'Đã xuất '+result.count+' ảnh · '+result.ratio:'Đã lưu bản nháp riêng')
  }
  function move(offset){
    const to=idx+offset;if(to<0||to>=book.cards.length)return;
    [book.cards[to],book.cards[idx]]=[book.cards[idx],book.cards[to]];idx=to;changed()
  }
  for(let k of ['title','brand','ratio','style','notes'])$(k).oninput=()=>{book[k]=$(k).value;invalidate();preview().catch(e=>show(e.message))};
  for(let f of fields)f.oninput=()=>{book.cards[idx][f.dataset.field]=f.value;invalidate();preview().catch(e=>show(e.message))};
  $('library').onchange=run(async()=>{if(canReplace())await open($('library').value);else $('library').value=location.hash.split('/')[1]||''});
  $('upload').onchange=run(async e=>{const card=book.cards[idx];card.image=await resize(e.target.files[0]);e.target.value='';changed()});
  buttons({
    back:()=>move(-1),next:()=>move(1),clear:()=>{book.cards[idx].image='';changed()},
    add:()=>{if(book.cards.length>=10)throw Error('Mỗi bộ tối đa 10 ảnh.');book.cards.splice(++idx,0,{heading:'Ảnh mới',text:'',art:'stars'});changed()},
    remove:()=>{if(book.cards.length<2)return;book.cards.splice(idx,1);idx=Math.min(idx,book.cards.length-1);changed()},
    save:()=>save(false),export:()=>save(true),
    install:async()=>engine(await get('engine/install',{})),
    jpg:()=>cv.toBlob(b=>download(b,'story-'+(idx+1)+'.jpg'),'image/jpeg',.95),
    json:()=>download(new Blob([JSON.stringify(book)],{type:'application/json'}),'story.json'),
    load:async()=>{
      if(!canReplace())return;
      const data=JSON.parse($('import').value);
      if(!Array.isArray(data.cards)||!data.cards.length||data.cards.length>10||!data.cards.every(c=>typeof c.heading==='string'&&typeof (c.text??'')==='string'&&typeof (c.label??'')==='string')||!['9:16','4:5'].includes(data.ratio)||!all.some(s=>s.id===data.style)||typeof data.brand!=='string')throw Error('Bản thảo không hợp lệ.');
      for(const c of data.cards){c.art=c.art||'stars';c.text=c.text||'';await bitmap(c.image)}
      reset(data);invalidate();$('import').value='';$('transfer').open=false;show('Đã nhập '+book.cards.length+' ảnh · chưa lưu')
    }
  });
  try{
    let state;
    [all,state]=await Promise.all([get('styles'),get('engine'),library(key),loadStoryFonts()]);
    $('style').replaceChildren(...all.map(s=>new Option(s.name,s.id)));engine(state);await open(key)
  }catch(e){show(e.message)}
}
