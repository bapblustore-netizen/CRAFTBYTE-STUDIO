import {angles,salesPlan} from './sales.mjs';

function picker(product,apply){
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
  for(const [key,label,category] of angles){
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
  function update(){
    fields.apply.disabled=fields.copy.disabled=!fields.product.value.trim();
    preview.replaceChildren();prompt.value='';
    if(fields.apply.disabled){note.textContent='Nhập tên sản phẩm để xem trước.';return;}
    plan=salesPlan({angle:fields.angle.value,seconds:Number(fields.seconds.value),name:fields.product.value,price:fields.price.value,feature:fields.feature.value});
    for(const scene of plan.scenes){
      const p=document.createElement('p'),time=document.createElement('strong');
      time.textContent=scene.from+'–'+(scene.from+scene.duration)+'s';
      p.append(time,document.createTextNode(scene.text));preview.append(p);
    }
    prompt.value=plan.prompt;
    note.textContent=plan.scenes.some(s=>s.text.split(/\s+/).length>s.duration*3)?'Lời hơi dài. Rút gọn tên, giá hoặc đặc điểm trước khi thu âm.':'Có thể sửa lời sau khi áp dụng. Prompt dùng với công cụ dựng video bạn chọn.';
  }
  dialog.oninput=update;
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
