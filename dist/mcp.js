'use strict';
// Native endpoints only. No provider fallback, cookie auth or tokens in URLs.
async function publicMcp(name,args={}){
  const res=await fetch('/mcp',{method:'POST',credentials:'omit',signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
  if(!res.ok)throw Error('Chưa truy cập được MCP (HTTP '+res.status+'). Kiểm tra /mcp trên VPS.');
  const {result}=await res.json();
  if(!result||result.isError)throw Error('Kiểm tra thông tin mẫu và thử lại.');
  return JSON.parse(result.content[0].text);
}
function directMcpPanel(){
  if(!local)return '';
  return `<section class="panel" style="border-color:var(--accent);margin-bottom:1rem">
    <h2>MCP trực tiếp · Muse và ChatGPT</h2>
    <p>Chọn Streamable HTTP, không xác thực để dùng mẫu bán hàng và soạn nhạc nền. Không cần OAuth.</p>
    <code style="overflow-wrap:anywhere;user-select:all">${esc(location.origin)}/mcp</code>
    <div class="buttons" style="margin:1rem 0">${button('Sao chép địa chỉ','mcp-copy','primary')}${button('Kiểm tra MCP','mcp-check')}<a class="btn" href="/mcp" target="_blank" rel="noopener">Hướng dẫn</a></div>
    <p id="mcp-feedback" role="status"></p>
    <details><summary>Quyền truy cập dự án riêng</summary>
      <p>Chỉ dùng với ứng dụng hỗ trợ Bearer. Mã có hiệu lực 30 ngày và áp dụng cho mọi dự án của máy chủ này. Chỉ nhập vào trường xác thực, không gửi qua chat.</p>
      <p>Quyền chỉnh sửa cho phép đọc, thay cảnh và tạo bản nháp nhạc. MCP không tạo file nhạc hay đăng bài.</p>
      <div class="buttons">${button('Tạo mã chỉ đọc','mcp-issue','','data-scope="read"')}${button('Tạo mã chỉnh sửa','mcp-issue','','data-scope="edit"')}${button('Thu hồi tất cả mã MCP','mcp-revoke')}</div>
    </details></section>`;
}
async function manageMcp(path,body){
  const res=await fetch('/api/mcp-access'+path,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Craftbyte-Admin':'mcp'},body:JSON.stringify(body)});
  if(!res.ok)throw Error('Không cập nhật được mã truy cập MCP. Kiểm tra quyền và số mã đang dùng.');
  return res.json();
}
actions['mcp-copy']=async()=>{await navigator.clipboard.writeText(location.origin+'/mcp');toast('Đã sao chép địa chỉ MCP.');};
actions['mcp-check']=async()=>{
  const note=$('#mcp-feedback');
  note.textContent='Đang kiểm tra…';
  try{
    const templates=await publicMcp('list_sales_templates');
    const preset=await publicMcp('prepare_music');
    note.textContent='Đã kết nối · '+templates.length+' mẫu bán hàng · nhận được mẫu nhạc '+preset.fields['Thời lượng (giây)']+' giây.';
  }catch(e){note.textContent=e.message;}
};
actions['mcp-issue']=async el=>{
  const scope=el.dataset.scope;
  if(!confirm('Tạo mã '+(scope==='edit'?'chỉnh sửa':'chỉ đọc')+' dùng cho toàn bộ dự án trên VPS trong 30 ngày?'))return;
  const grant=await manageMcp('',{scope});
  modal('Mã MCP · '+(scope==='edit'?'Chỉnh sửa':'Chỉ đọc'),`<p>Mã chỉ hiển thị một lần. Dùng trong trường Bearer của ứng dụng tin cậy. Hết hạn ngày ${new Date(grant.expires*1000).toLocaleDateString('vi-VN')}.</p>
    <label class="field"><span>Mã truy cập</span><input type="password" readonly autocomplete="off" id="mcp-grant"></label>
    <div class="buttons">${button('Sao chép mã','copy-grant','primary')}${button('Đóng','close-modal')}</div>`);
  const input=$('#mcp-grant');input.value=grant.token;
  $('#modal').addEventListener('close',()=>{input.value='';},{once:true});
};
actions['copy-grant']=async el=>{const field=$('#mcp-grant');await navigator.clipboard.writeText(field.value);el.textContent='Đã sao chép';};
actions['mcp-revoke']=async()=>{
  if(!confirm('Thu hồi toàn bộ mã MCP của VPS? Các kết nối dùng mã này sẽ mất quyền truy cập dự án.'))return;
  await manageMcp('/revoke',{});toast('Đã thu hồi mã MCP.');
};
document.addEventListener('change',event=>{
  const f=event.target.form;
  if(f?.dataset.studio!=='music')return;
  if(event.target.name==='music_mode')f.dataset.mode=event.target.value;
  if(event.target.name==='arrangement')f.elements.bpm.value={pop:96,calm:78,playful:104,modern:110,acoustic:96}[event.target.value];
});
function musicBrief(){
  syncDraft();
  const form=$('#studio-form');
  const signature=draftSignature(draft);
  const values=draft.fields;
  return {values,idea:values.idea||values['Tên bài hát'],form,
    valid:()=>{syncDraft();return form===$('#studio-form')&&signature===draftSignature(draft);}};
}
actions['mv-sample']=async()=>{
  const {valid,values}=musicBrief();
  if((values['Lời bài hát']||values['Tên bài hát'])&&!confirm('Thay lời, bản phối và khung hình bằng bài mẫu?'))return;
  const result=await publicMcp('prepare_music',{sample:true});
  if(!valid())return;
  if(!result.fields['Lời bài hát'])throw Error('Máy chủ chưa có bài mẫu MV.');
  Object.assign(draft.fields,result.fields,{'Tên bài hát':'Đèn bên sông',idea:'Một vòng xe qua cầu trong ký ức mùa hè.'});
  draft.ratio=result.ratio;draft.image_id='';draft.audio_id='';
  render();toast('Đã nạp Đèn bên sông. Bấm Dựng MV + MP3 để xuất.');
};
actions['mv-brief']=()=>{
  const {values:v,idea}=musicBrief();
  const seconds=Number(v['Thời lượng (giây)'])||90;
  const prompt=`Sáng tác ca khúc tiếng Việt nguyên bản về ${idea||'đèn phố bên sông'}. Phong cách ${v['Phong cách']}, ${v.bpm} BPM, dài ${seconds} giây, MV ${draft.ratio}. Viết ${Math.floor(seconds/5)} câu, mỗi câu 5–7 âm tiết, chia [Verse] và [Chorus], có câu móc dễ nhớ. Cho lời trong khối riêng để dán vào Studio. Nếu đã kết nối MCP Craftbyte, dùng prepare_music với lyrics là phần lời, style "${v.arrangement}", seconds ${seconds}, bpm ${v.bpm} và ratio "${draft.ratio}". Đề xuất một prompt ảnh không chữ cho mỗi đoạn. Chưa lưu hay chạy dịch vụ tính phí.`;
  modal('Muse / ChatGPT',`<p>Chép prompt vào ứng dụng bạn chọn rồi dán phần lời về Studio. Không tự gửi dữ liệu.</p>
    <label class="field"><span>Prompt</span><textarea id="song-prompt" rows="8" readonly>${esc(prompt)}</textarea></label>
    <div class="buttons">${button('Sao chép','mv-copy','primary')}<a class="btn" target="_blank" rel="noopener" href="https://muse.ai/">Muse</a><a class="btn" target="_blank" rel="noopener" href="https://chatgpt.com/">ChatGPT</a>${button('Đóng','close-modal')}</div>`);
};
actions['mv-copy']=async()=>{
  const box=$('#song-prompt');
  try{await navigator.clipboard.writeText(box.value);toast('Đã sao chép prompt.');}
  catch{box.select();toast('Nhấn Ctrl+C hoặc ⌘C để sao chép.');}
};
actions['mv-ollama']=async()=>{
  const {values:v,idea,form,valid}=musicBrief();
  if(!idea)throw Error('Nhập ý tưởng hoặc tên bài hát trước.');
  if(v['Lời bài hát']&&!confirm('Thay lời hiện tại bằng lời mới từ Ollama?'))return;
  toast('Đang viết lời bằng Ollama trên máy chạy Studio…');
  const {lyrics}=await api('/music/lyrics','POST',{idea,style:v['Phong cách'],seconds:Number(v['Thời lượng (giây)'])});
  if(!valid())return;
  form.elements.f2.value=lyrics;form.elements.f3.value='Tiếng Việt';syncDraft();
};
actions['mv-scenes']=async()=>{
  const {values:v,valid}=musicBrief();
  const {scenes}=await publicMcp('prepare_music',{style:v.arrangement,lyrics:v['Ngôn ngữ']==='Không lời'?'':v['Lời bài hát'],
    seconds:Number(v['Thời lượng (giây)']),bpm:Number(v.bpm),ratio:draft.ratio});
  if(!valid())return;
  modal('Gợi ý cảnh từ MCP',`<p>Dùng các prompt này để tự tạo ảnh rồi chọn một ảnh nền. Studio mặc định dựng cảnh sông đêm.</p><ol>${scenes.map(x=>'<li>'+esc(x)+'</li>').join('')}</ol>${button('Đóng','close-modal')}`);
};
actions['mv-render']=async()=>{
  const {values:v,form}=musicBrief();
  if(!v['Tên bài hát'])throw Error('Nhập tên bài hát trước khi dựng.');
  if(v.music_mode==='fal'&&!confirm('Gửi lời và phong cách đến fal.ai để tạo WAV có phí?'))return;
  if(v.music_mode==='track'&&!draft.audio_id)throw Error('Chọn bản thu trong thư viện.');
  if(v.music_mode==='local'&&v['Ngôn ngữ']!=='Không lời'&&!v['Lời bài hát'])throw Error('Nhập lời hoặc chọn Không lời.');
  if(!form.reportValidity())return;
  await run();
};
actions['mcp-sales']=async()=>{
  syncDraft();
  const origin=draft,fields=draft.fields,previous=JSON.stringify(draft.scenes);
  const templates=await publicMcp('list_sales_templates');
  if(origin!==draft||!$('#scenes'))return;
  window.openSalesPicker({name:fields['Tên sản phẩm'],feature:fields['Điểm nổi bật'],price:fields['Giá hiển thị'],existing:draft.scenes.length},scenes=>{
    syncDraft();
    if(origin!==draft||previous!==JSON.stringify(draft.scenes)||!$('#scenes'))throw Error('Dự án đã thay đổi, mở lại mẫu.');
    applyScenes(scenes);toast('Đã áp dụng mẫu. Kiểm tra lại trước khi lưu.');
  },templates);
};

(function(){
function picker(product,apply,templates){
  const dialog=document.createElement('dialog');
  dialog.className='sales-picker';dialog.setAttribute('aria-labelledby','sales-heading');
  dialog.innerHTML=`<form method="dialog">
    <div class="modal-head"><h2 id="sales-heading">Kịch bản bán hàng</h2><button class="icon-button" aria-label="Đóng" type="submit">×</button></div>
    <div class="sales-fields">
      <label class="field"><span>Góc kể chuyện</span><select name="angle"></select></label>
      <label class="field"><span>Thời lượng</span><select name="seconds"><option value="15">15 giây</option><option selected value="30">30 giây</option><option value="60">60 giây</option></select></label>
      <label class="field"><span>Tên ngắn để đọc</span><input name="product" maxlength="150" placeholder="Ví dụ, hộp đựng gia vị"></label>
      <label class="field"><span>Giá tham khảo</span><input name="price" maxlength="70" placeholder="Có thể bỏ trống"></label>
    </div>
    <label class="field"><span>Điểm nổi bật đã xác nhận</span><input name="feature" maxlength="150" placeholder="Ví dụ, nắp có vòng silicone"></label>
    <div class="sales-preview"></div>
    <details><summary>Prompt video có lời và nhạc nền</summary><textarea aria-label="Prompt video" readonly rows="8"></textarea></details>
    <p class="sales-note" role="status"></p>
    <div class="buttons"><button type="button" class="btn primary" name="apply">Áp dụng kịch bản</button><button type="button" class="btn" name="copy">Sao chép prompt</button></div>
  </form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  const fields=dialog.querySelector('form').elements;
  const preview=dialog.querySelector('.sales-preview'),note=dialog.querySelector('.sales-note'),prompt=dialog.querySelector('textarea');
  const groups=new Map();
  for(const {angle:key,label,category} of templates){
    if(!groups.has(category)){
      const group=document.createElement('optgroup');group.label=category;
      groups.set(category,group);fields.angle.append(group);
    }
    groups.get(category).append(new Option(label,key));
  }
  fields.product.value=(product.name||'').slice(0,150);
  fields.feature.value=(product.feature||'').split('\n')[0].slice(0,150);
  fields.price.value=(product.price||'').slice(0,70);
  let plan;
  let version=0;
  async function update(){
    const id=++version;
    fields.apply.disabled=fields.copy.disabled=!fields.product.value.trim();
    preview.replaceChildren();prompt.value='';
    if(fields.apply.disabled){note.textContent='Nhập tên sản phẩm để xem trước.';return;}
    fields.apply.disabled=fields.copy.disabled=true;
    note.textContent='Đang soạn mẫu…';
    try{
      const next=await publicMcp('prepare_sales_video',{angle:fields.angle.value,seconds:Number(fields.seconds.value),name:fields.product.value,price:fields.price.value,feature:fields.feature.value});
      if(id!==version)return;
      plan=next;
    }catch(err){if(id===version)note.textContent=err.message;return;}
    fields.apply.disabled=fields.copy.disabled=false;
    let at=0;
    for(const scene of plan.scenes){
      scene.from=at;at+=scene.duration;
      const p=document.createElement('p'),time=document.createElement('strong');
      time.textContent=scene.from+'–'+(scene.from+scene.duration)+'s';
      p.append(time,document.createTextNode(scene.text));preview.append(p);
    }
    prompt.value=plan.prompt;
    note.textContent=plan.scenes.some(s=>s.text.split(/\s+/).length>s.duration*3)?'Lời hơi dài. Rút gọn tên, giá hoặc đặc điểm trước khi thu âm.':'Có thể sửa lời sau khi áp dụng. Prompt dùng với công cụ dựng video bạn chọn.';
  }
  let timer;
  dialog.oninput=()=>{
    version++;fields.apply.disabled=fields.copy.disabled=true;
    clearTimeout(timer);timer=setTimeout(update,320);
  };
  dialog.addEventListener('close',()=>clearTimeout(timer));
  fields.copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(prompt.value);note.textContent='Đã sao chép prompt video.';}
    catch{dialog.querySelector('details').open=true;prompt.select();note.textContent='Nhấn Ctrl+C hoặc ⌘C để sao chép.';}
  };
  fields.apply.onclick=()=>{
    try{
      if(product.existing&&!confirm('Thay lời dẫn hiện tại bằng mẫu đã chọn?'))return;
      apply(plan.scenes.map(({title,text,duration})=>({title,text,duration})),fields.product.value.trim());
      dialog.close();
    }catch(e){note.textContent=e.message;}
  };
  update();dialog.showModal();
}
window.openSalesPicker=picker;
})();
