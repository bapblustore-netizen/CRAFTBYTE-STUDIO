const channelNames={facebook:'Facebook Page · Reel',youtube:'YouTube · video',tiktok:'TikTok · gửi vào hộp thư',drive:'Google Drive · lưu MP4',zalo:'Zalo OA · bài viết kèm link sản phẩm'};
const campaignLabels={queued:'Chờ chạy',preparing:'Đang đọc sản phẩm và viết kịch bản',rendering:'Đang tạo video',distributing:'Đang gửi đến các kênh',partial:'Còn kênh cần theo dõi',finished:'Đã xử lý xong',failed:'Chạy thất bại',waiting:'Chờ video',sending:'Đang gửi',review:'Cần đối chiếu',needs_review:'Cần đối chiếu',published:'Đã đăng'};
let campaignTimer, campaignRequest;
let campaignProfileReady=false, campaignProductSequence=0;
let campaignLoadedProfile=null;
let campaignProductState={url:'',product:null,project:null,error:null,warnings:[],busy:''};
const campaignProductFields={title:'Tên sản phẩm',images:'Ảnh sản phẩm',description:'Mô tả',price:'Giá',currency:'Đơn vị tiền',variants:'Phân loại sản phẩm'};
function campaignFormProfile(form){
 const profile={};
 for(const key of ['script','engine','voice','visibility','folder','muse_account'])profile[key]=form.elements[key].value;
 profile.rotate=Boolean(form.elements.rotate.checked);
 profile.targets=Array.from(form.querySelectorAll('[name="targets"]')).filter(input=>input.checked).map(input=>input.value);
 return profile;
}
function campaignProfileSignature(profile){
 if(!profile)return '';
 return JSON.stringify({script:profile.script,engine:profile.engine,voice:profile.voice,visibility:profile.visibility,
  folder:profile.folder,muse_account:profile.muse_account,rotate:Boolean(profile.rotate),targets:[...(profile.targets||[])].sort()});
}
function campaignProductUrl(value,image=false){
 if(typeof value!=='string'||!value)return '';
 try{
  const u=new URL(value,location.origin);
  if(u.username||u.password)return '';
  if(image&&u.origin===location.origin&&u.pathname.startsWith('/media/assets/'))return u.href;
  if(u.port&&u.port!=='443')return '';
  const allowed=image?(u.hostname==='cf.shopee.vn'||u.hostname.endsWith('.susercontent.com')):['shopee.vn','www.shopee.vn','s.shopee.vn','shope.ee','vn.shp.ee'].includes(u.hostname);
  return u.protocol==='https:'&&allowed?u.href:'';
 }catch{return '';}
}
function campaignProductPrice(product){
 const has=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 const currency=typeof product.currency==='string'?product.currency.trim():'';
 const amount=v=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(v)+(currency?' '+currency:' (chưa có đơn vị tiền)');
 if(has(product.price_min)&&has(product.price_max)&&product.price_min!==product.price_max)return amount(product.price_min)+' – '+amount(product.price_max);
 if(has(product.price))return amount(product.price);
 if(has(product.price_min))return 'Từ '+amount(product.price_min);
 if(has(product.price_max))return 'Đến '+amount(product.price_max);
 return 'Nguồn công khai chưa cung cấp giá';
}
function campaignProductError(error){
 let detail=error?.message||'Không thể lấy thông tin sản phẩm lúc này.';
 try{detail=JSON.parse(detail);}catch{}
 if(detail&&typeof detail==='object'&&!Array.isArray(detail))return {code:String(detail.code||''),message:String(detail.message||'Không thể lấy thông tin sản phẩm lúc này.'),product:detail.product&&typeof detail.product==='object'?detail.product:null,missing_fields:Array.isArray(detail.missing_fields)?detail.missing_fields:[]};
 if(Array.isArray(detail))return {code:'invalid_request',message:detail.map(item=>String(item.msg||'Dữ liệu yêu cầu không hợp lệ.')).join(' '),product:null,missing_fields:[]};
 return {code:'',message:String(detail),product:null,missing_fields:[]};
}
function campaignProductPreview(){
 const state=campaignProductState, p=state.product;
 const busy=state.busy?`<p class="campaign-product-status" role="status">${icon('clock')} ${state.busy==='import'?'Đang tải ảnh và lưu sản phẩm vào Studio…':'Đang đọc thông tin công khai của sản phẩm…'}</p>`:'';
 const error=state.error?`<div class="campaign-product-error" role="alert"><strong>${state.error.code==='invalid_url'?'Kiểm tra lại link Shopee':'Chưa lấy được dữ liệu đầy đủ'}</strong><p>${esc(state.error.message)}</p>${['metadata_unavailable','fetch_failed'].includes(state.error.code)?'<p>Chỉ dữ liệu xuất hiện trên trang công khai mới được đọc. Nếu Shopee yêu cầu đăng nhập hoặc chặn truy cập, hãy mở link trên Shopee để kiểm tra; bạn có thể tự nhập tên, thông tin và ảnh trong Video bán hàng, hoặc dùng Extension Shopee khi đã cài và kết nối.</p>':''}<div class="buttons">${campaignProductUrl(state.url)?`<a class="btn small" href="${esc(campaignProductUrl(state.url))}" target="_blank" rel="noopener noreferrer">Mở link trên Shopee</a>`:''}<button class="btn small" type="button" data-nav="product">Nhập trong Video bán hàng</button></div></div>`:'';
 if(!p)return busy+error;
 const images=(Array.isArray(p.images)?p.images:[]).map(url=>campaignProductUrl(url,true)).filter(Boolean);
 const variants=Array.isArray(p.variants)?p.variants:[];
 const warnings=[...(Array.isArray(p.warnings)?p.warnings:[]),...state.warnings].filter((value,index,list)=>typeof value==='string'&&list.indexOf(value)===index);
 const missing=Array.isArray(p.missing_fields)?p.missing_fields:[];
 const source=campaignProductUrl(p.canonical_url)||campaignProductUrl(p.source_url)||campaignProductUrl(state.url);
 const fetched=typeof p.fetched_at==='string'&&Number.isFinite(Date.parse(p.fetched_at))?new Date(p.fetched_at).toLocaleString('vi-VN'):'';
 const canImport=!state.error&&typeof p.title==='string'&&p.title.trim()&&images.length;
 const saved=state.project?`<div class="campaign-product-saved" role="status"><strong>${state.reused?'Sản phẩm đã có trong Studio':'Đã lưu sản phẩm và ảnh vào Studio'}</strong><p>Mở dự án để soạn và lưu kịch bản. Để dùng lời thoại đã chỉnh khi chạy quy trình, chọn “Kịch bản đã lưu” rồi bấm Lưu cấu hình.</p>${button('Mở dự án · Soạn kịch bản','open-campaign-product','small','type="button"')}</div>`:'';
 return `${busy}${error}<article class="campaign-product-card" aria-label="Thông tin sản phẩm vừa đọc"><div class="campaign-product-overview"><div><div class="campaign-product-gallery">${images.length?images.map((url,index)=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><img src="${esc(url)}" alt="Ảnh sản phẩm ${index+1}" loading="lazy" referrerpolicy="no-referrer"></a>`).join(''):'<p class="campaign-product-unavailable">Nguồn chưa cung cấp ảnh có thể đọc.</p>'}</div>${images.length?`<p class="campaign-product-meta">${images.length} ảnh từ thông tin sản phẩm</p>`:''}</div><div class="campaign-product-info"><h3>${esc(p.title||'Nguồn chưa cung cấp tên sản phẩm')}</h3><p class="campaign-product-price">${esc(campaignProductPrice(p))}</p><p class="campaign-product-meta">Giá tham khảo tại thời điểm đọc; kiểm tra lại phân loại, giá và ưu đãi tại nơi bán.</p><dl class="campaign-product-facts"><div><dt>Nguồn dữ liệu</dt><dd>${esc(p.source==='public_metadata'?'Trang công khai của Shopee':p.source||'Chưa có thông tin nguồn')}</dd></div><div><dt>Thời điểm đọc</dt><dd>${esc(fetched||'Nguồn chưa cung cấp thời gian')}</dd></div>${p.shop_id&&p.item_id?`<div><dt>Mã sản phẩm</dt><dd>Shop ${esc(p.shop_id)} · Sản phẩm ${esc(p.item_id)}</dd></div>`:''}</dl>${source?`<a class="text-button campaign-product-source" href="${esc(source)}" target="_blank" rel="noopener noreferrer">Xem trang sản phẩm gốc</a>`:''}</div></div><details class="campaign-product-details" open><summary>Mô tả sản phẩm</summary><p>${esc(p.description||'Nguồn công khai chưa cung cấp mô tả.')}</p></details><details class="campaign-product-details"><summary>Phân loại sản phẩm${variants.length?' · '+variants.length:''}</summary>${variants.length?`<div class="campaign-product-table-wrap"><table><thead><tr><th>Phân loại</th><th>Giá tại nguồn</th><th>SKU / mã</th></tr></thead><tbody>${variants.map(v=>`<tr><td>${esc(v.name||'Nguồn chưa ghi tên')}${v.options&&typeof v.options==='object'&&!Array.isArray(v.options)?`<small>${Object.entries(v.options).map(([key,value])=>esc(key)+': '+esc(value)).join(' · ')}</small>`:''}</td><td>${esc(campaignProductPrice(v))}</td><td>${esc(v.sku||v.id||'Chưa có')}</td></tr>`).join('')}</tbody></table></div>`:'<p>Nguồn công khai chưa cung cấp danh sách phân loại.</p>'}</details>${missing.length?`<p class="campaign-product-meta">Chưa có từ nguồn: ${missing.map(name=>esc(campaignProductFields[name]||name)).join(', ')}. Các mục này được để trống.</p>`:''}${warnings.length?`<ul class="campaign-product-warnings">${warnings.map(message=>`<li>${esc(message)}</li>`).join('')}</ul>`:''}${saved}${!state.project&&canImport?`<div class="buttons campaign-product-save">${button('Lưu sản phẩm vào Studio','import-campaign-product','primary',`type="button" ${state.busy?'disabled':''}`)}<span class="campaign-product-meta">Lưu thông tin và tải ảnh vào dự án Video bán hàng.</span></div>`:''}</article>`;
}
function updateCampaignProduct(){
 const feedback=$('#campaign-product-feedback');if(feedback)feedback.innerHTML=campaignProductPreview();
 const form=$('#launch-campaign');if(!form)return;
 form.elements.url.disabled=!!campaignProductState.busy;
 const preview=form.querySelector('[data-action="preview-campaign-product"]');if(preview){preview.disabled=!local||!!campaignProductState.busy;preview.textContent=campaignProductState.busy==='preview'?'Đang lấy thông tin…':'Lấy thông tin sản phẩm';}
 const launch=form.querySelector('[data-action="launch-campaign"]');if(launch)launch.disabled=!local||!campaignProfileReady||!!campaignProductState.busy;
}
function campaignPage(){
 campaignProfileReady=false;
 const choices=Object.entries(channelNames).map(([key,label])=>`<label class="check-row"><input type="checkbox" name="targets" value="${key}">${esc(label)} <small data-ready="${key}"></small></label>`).join('');
 return `${heading('Quy trình affiliate','Một link sản phẩm','Lấy thông tin và ảnh từ link Shopee, lưu thành dự án, rồi soạn kịch bản và tạo video với cấu hình kênh đã chọn.')}
 <section class="panel"><form id="launch-campaign"><label class="field"><span>Link sản phẩm Shopee Việt Nam</span><input id="campaign-product-url" name="url" required type="url" placeholder="https://shopee.vn/…" value="${esc(campaignProductState.url)}" aria-describedby="campaign-product-help" ${campaignProductState.busy?'disabled':''}></label>
 <p class="campaign-product-help" id="campaign-product-help">Kiểm tra tên, ảnh và giá trước khi tạo video. Chỉ dữ liệu công khai được lấy; giá hoặc phân loại không có từ nguồn sẽ để trống.</p>
 <div class="buttons">${button('Lấy thông tin sản phẩm','preview-campaign-product','','type="button" '+(!local||campaignProductState.busy?'disabled':''))}</div>
 <div id="campaign-product-feedback" aria-live="polite">${campaignProductPreview()}</div>
 <div class="campaign-run-controls"><p class="muted" id="campaign-summary"></p><p class="campaign-product-error" id="campaign-launch-error" role="alert" hidden></p>${button('Chạy quy trình','launch-campaign','primary','type="button" disabled')}</div></form></section>
 <details class="panel" style="margin-top:16px"><summary>Cấu hình kịch bản, video và kênh nhận</summary>
 <form id="campaign-profile"><label class="field"><span>Kịch bản</span><select name="script"><option value="template">Mẫu từ thông tin sản phẩm</option><option value="saved">Kịch bản đã lưu</option><option value="openai">OpenAI</option></select></label>
 <p class="help-note">Kịch bản đã lưu dùng nội dung cảnh bạn đã soạn và lưu trong dự án. Chọn chế độ rồi bấm Lưu cấu hình trước khi chạy.</p>
 <label class="field"><span>Tạo video</span><select name="engine"><option value="local">Ảnh sản phẩm + FFmpeg</option><option value="muse">Muse Studio</option></select></label>
 ${voicePicker('Giọng đọc cho FFmpeg','none','Không lồng tiếng')}
 <label class="field" ${integrationState.muse_provider==="muse2api"?'style="display:none"':""}><span>Tài khoản Muse ưu tiên</span><select name="muse_account"><option value="">Chọn tài khoản</option>${integrationState.accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('')}</select></label>
 <label class="check-row" ${integrationState.muse_provider==="muse2api"?'style="display:none"':""}><input type="checkbox" name="rotate">Cho phép dùng tài khoản Muse kế tiếp khi hết hạn mức</label><h3>Kênh nhận</h3>${choices}
 <label class="field"><span>Hiển thị trên YouTube</span><select name="visibility"><option value="private">Riêng tư</option><option value="unlisted">Không công khai</option><option value="public">Công khai</option></select></label>
 ${field('ID thư mục Google Drive (để trống để dùng thư mục gốc)','','folder')}
 <p class="help-note">Lưu kết nối YouTube, TikTok, Zalo OA và Facebook trong <a href="#settings">Cài đặt</a>. Google Drive dùng cấu hình trên máy chủ. TikTok gửi video vào hộp thư để bạn hoàn tất đăng. Zalo tạo bài viết có ảnh bìa và link sản phẩm.</p>
 ${button('Lưu cấu hình','save-campaign-profile','','type="button"')}</form></details><div class="section-header"><h2>Lịch sử chạy</h2></div><div id="campaign-history"></div>`;
}
function projectCampaignPanel(project) {
 if (!local || project.studio !== 'product' || !(project.fields['URL nguồn'] || project.fields['Link sản phẩm'] || project.fields['Link affiliate'])) return '';
 return '<section class="panel" id="project-campaign" data-project="'+esc(project.id)+'"><h3>Quy trình sản phẩm</h3>'+
   '<p class="muted" data-target-summary></p><div class="buttons">'+
   button('Tạo video từ sản phẩm này','launch-project-campaign','primary','disabled')+
   '<a href="#campaigns" class="btn small">Chọn kênh nhận</a></div><div id="campaign-history"></div></section>';
}

function channelResult(run, channel, result) {
 const attrs='data-run="'+esc(run.id)+'" data-channel="'+esc(channel)+'" data-attempt="'+esc(result.attempt || 1)+'"';
 const label=run.publication ? videoChannelLabels(run.publication)[channel] : channelNames[channel];
 const name=label?.split(' · ')[0] || channel;
 const controls=[];
 const settled=['partial','finished'].includes(run.status) && run.output;
 if (settled && channel==='tiktok' && result.remote_id && ['review','needs_review','processing','inbox'].includes(result.status)) {
   controls.push(button('Kiểm tra trạng thái TikTok','check-tiktok','small',attrs));
   if(result.status==='inbox')controls.push(button('Sao chép caption để đăng','copy-publication','small','data-copy-text="'+esc(run.caption||run.title||'')+'"'));
 } else if (settled && (channel==='youtube' || (channel==='facebook' && run.publication==='long')) && result.remote_id && ['uploaded','processing','review',...(channel==='facebook'?['ready']:[])].includes(result.status)) {
   controls.push(button('Kiểm tra trên '+esc(name),'check-publication','small',attrs));
   if (result.status==='review') controls.push(button('Đối chiếu '+esc(name),'review-channel','small',attrs));
 } else if (settled && channel==='zalo' && !run.publication && result.remote_id && ['accepted','processing','review'].includes(result.status)) {
   controls.push(button('Kiểm tra trên Zalo OA','check-publication','small',attrs));
   if(result.status==='review')controls.push(button('Đối chiếu Zalo OA','review-channel','small',attrs));
 } else if (settled && channel==='zalo' && result.status==='zalo_paused') {
   controls.push(button('Kiểm tra trên Zalo OA','check-publication','small',attrs));
 } else if (channel==='zalo_creator' && result.status==='manual') {
   controls.push('<a class="btn small" href="'+esc(run.output)+'" download>Tải MP4</a>',
       button('Sao chép nội dung','copy-publication','small','data-copy-text="'+esc([run.title,run.caption].filter(Boolean).join('\n\n'))+'"'),
       '<a class="btn small" href="https://video.zalo.me/" target="_blank" rel="noopener">Mở Creator Center</a>');
   if(settled) controls.push(button('Tôi đã đăng trên Zalo Video','retry-channel','small',attrs+' data-decision="checked_received"'));
 } else if (settled && ((result.status==='failed' && result.retryable) || result.status==='cancelled')) {
   controls.push(button('Thử lại '+esc(name),'retry-channel','small',attrs+' data-decision="retry"'));
 } else if (settled && ['review','needs_review','failed'].includes(result.status)) {
   controls.push(button('Đối chiếu '+esc(name),'review-channel','small',attrs));
 }
 const review=['review','needs_review'].includes(result.status) ? '<strong>Cần đối chiếu</strong> · ' : '';
 return '<div class="provider-row"><span>'+esc(label)+'</span><div>'+review+esc(result.message||campaignLabels[result.status]||result.status)+
   (controls.length?'<div class="buttons">'+controls.join('')+'</div>':'')+'</div></div>';
}

function showRuns(runs){
 const box=$('#campaign-history');if(!box)return;
 if (!runs.length && $('#project-campaign')) {box.innerHTML='';return;}
 box.innerHTML=runs.length?runs.map(r=>`<article class="panel"><strong>${esc(r.title||r.url)}</strong><p>${esc(campaignLabels[r.status]||r.status)} · ${esc(new Date(r.created).toLocaleString('vi-VN'))}</p>${r.message?`<p>${esc(r.message)}</p>`:''}
 ${Object.entries(r.results).map(([ch,v])=>channelResult(r,ch,v)).join('')}
 ${r.project_id && !$('#project-campaign')?`<button class="btn small" data-edit="${esc(r.project_id)}">Mở dự án</button>`:''}
 ${r.output?`<a class="btn small" href="${esc(r.output)}" download>Tải video</a>`:''}</article>`).join(''):(current.startsWith('video-')?empty('Chưa gửi video','Các lượt gửi trong luồng này sẽ xuất hiện ở đây.'):empty('Chưa chạy quy trình','Nhập link sản phẩm để tạo video đầu tiên.'));
}
async function loadCampaigns(){
 clearTimeout(campaignTimer);
 if(!local){$('#campaign-summary').textContent='Chưa kết nối máy chủ Studio. Mở bản có backend để đọc link, lưu ảnh và dựng video.';updateCampaignProduct();return;}
 const data=await api('/campaigns');const f=$('#campaign-profile');if(!f)return;
 campaignLoadedProfile=structuredClone(data.profile);
 f.elements.voice.innerHTML=voiceOptions(data.profile.voice,'Không lồng tiếng');
 for(const key of ['script','engine','voice','visibility','folder','muse_account'])f.elements[key].value=data.profile[key];
 f.elements.rotate.checked=data.profile.rotate;
 for(const el of f.querySelectorAll('[name="targets"]')){
  el.checked=data.profile.targets.includes(el.value);
  f.querySelector('[data-ready="'+el.value+'"]').textContent=data.missing[el.value].length?'Cần '+data.missing[el.value].join(', '):'Đã có cấu hình';
 }
 $('#campaign-summary').textContent='Kịch bản: '+({template:'mẫu từ thông tin sản phẩm',saved:'kịch bản đã lưu trong dự án',openai:'OpenAI'}[data.profile.script]||data.profile.script)+'. Khi bấm chạy: '+(data.profile.targets.map(k=>channelNames[k]).join(' • ')||'chỉ dựng video và lưu MP4 trong Studio')+'.';
 campaignProfileReady=true;updateCampaignProduct();showRuns(data.runs);
 async function poll(){if(current!=='campaigns')return;try{showRuns((await api('/campaigns')).runs);}finally{if(current==='campaigns')campaignTimer=setTimeout(()=>poll().catch(()=>{}),5000);}}
 campaignTimer=setTimeout(()=>poll().catch(()=>{}),5000);
}
actions['save-campaign-profile']=async()=>{
 if(!requireLocal())return;
 await api('/campaigns/profile','PUT',campaignFormProfile($('#campaign-profile')));
 await loadCampaigns();toast('Đã lưu cấu hình cho lần chạy tiếp theo.');
};
document.addEventListener('input',event=>{
 if(event.target.id!=='campaign-product-url')return;
 const url=event.target.value.trim();if(url===campaignProductState.url)return;
 campaignProductSequence++;campaignRequest=null;
 const error=$('#campaign-launch-error');if(error){error.hidden=true;error.textContent='';}
 campaignProductState={url,product:null,project:null,error:null,warnings:[],busy:''};updateCampaignProduct();
});
actions['preview-campaign-product']=async()=>{
 if(campaignProductState.busy||!requireLocal())return;
 const form=$('#launch-campaign');if(!form||!form.reportValidity())return;
 const url=form.elements.url.value.trim(), sequence=++campaignProductSequence;
 campaignProductState={url,product:null,project:null,error:null,warnings:[],busy:'preview'};updateCampaignProduct();
 try{
  const data=await api('/products/preview','POST',{url});if(sequence!==campaignProductSequence)return;
  if(!data.product||typeof data.product!=='object')throw new Error('Máy chủ chưa trả về thông tin sản phẩm hợp lệ.');
  campaignProductState.product=data.product;
 }catch(error){if(sequence===campaignProductSequence){campaignProductState.error=campaignProductError(error);campaignProductState.product=campaignProductState.error.product;}}
 finally{if(sequence===campaignProductSequence){campaignProductState.busy='';updateCampaignProduct();}}
};
actions['import-campaign-product']=async()=>{
 if(campaignProductState.busy||campaignProductState.error||!campaignProductState.product||!requireLocal())return;
 const url=campaignProductState.url, sequence=++campaignProductSequence;
 campaignProductState.busy='import';campaignProductState.error=null;updateCampaignProduct();
 try{
  const data=await api('/products/import','POST',{url});if(sequence!==campaignProductSequence)return;
  if(!data.project?.id)throw new Error('Máy chủ chưa trả về dự án đã lưu. Hãy kiểm tra Dự án của tôi trước khi thử lại.');
  campaignProductState.project=data.project;campaignProductState.product=data.product||campaignProductState.product;campaignProductState.reused=!!data.reused;campaignProductState.warnings=Array.isArray(data.warnings)?data.warnings:[];
  projects=[data.project,...projects.filter(p=>p.id!==data.project.id)];
  try{assets=await api('/assets');}catch{campaignProductState.warnings.push('Dự án đã lưu. Danh sách tài nguyên chưa tải lại được; bấm Cập nhật trong Dự án của tôi nếu chưa thấy ảnh.');}
  if(current==='campaigns')sidebar();
 }catch(error){if(sequence===campaignProductSequence){campaignProductState.error=campaignProductError(error);if(campaignProductState.error.product)campaignProductState.product=campaignProductState.error.product;}}
 finally{if(sequence===campaignProductSequence){campaignProductState.busy='';updateCampaignProduct();}}
};
actions['open-campaign-product']=async()=>{
 if(!campaignProductState.project)return;
 const id=campaignProductState.project.id;
 let latest=projects.find(p=>p.id===id);
 if(!latest&&local){projects=await api('/projects');latest=projects.find(p=>p.id===id);}
 if(!latest)throw new Error('Không tìm thấy dự án đã lưu. Hãy mở Dự án của tôi và bấm Cập nhật.');
 campaignProductState.project=latest;
 draft=structuredClone(latest);navigate('project/'+latest.id);
};
actions['launch-campaign']=async()=>{
 if(campaignProductState.busy||!requireLocal())return;const form=$('#launch-campaign');if(!form.reportValidity())return;
 const error=$('#campaign-launch-error');if(error){error.hidden=true;error.textContent='';}
 const url=form.elements.url.value.trim();
 try{
  const profile=$('#campaign-profile');
  if(!campaignProfileReady||!campaignLoadedProfile)throw new Error('Chờ tải cấu hình quy trình trước khi chạy.');
  if(profile&&campaignProfileSignature(campaignFormProfile(profile))!==campaignProfileSignature(campaignLoadedProfile))throw new Error('Cấu hình kịch bản, video hoặc kênh nhận vừa thay đổi. Bấm Lưu cấu hình trước khi chạy để áp dụng lựa chọn này.');
  if(!campaignRequest||campaignRequest.url!==url||campaignProfileSignature(campaignRequest.expected_profile)!==campaignProfileSignature(campaignLoadedProfile))campaignRequest={url,request_id:uid(),expected_targets:[...campaignLoadedProfile.targets],expected_profile:structuredClone(campaignLoadedProfile)};
  await api('/campaigns','POST',campaignRequest);campaignRequest=null;await loadCampaigns();toast('Đã tiếp nhận link. Có thể theo dõi ở Lịch sử chạy.');
 }catch(e){if(error){error.hidden=false;error.textContent=e.message||'Không thể chạy quy trình. Vui lòng thử lại.';}else throw e;}
};

let projectCampaignRequest;
async function loadProjectCampaigns(){
 clearTimeout(campaignTimer);
 const panel=$('#project-campaign');
 if (!panel) return;
 const id=panel.dataset.project;
 const data=await api('/campaigns?project_id='+encodeURIComponent(id));
 if (!panel.isConnected) return;
 const targets=data.profile.targets;
 panel.dataset.targets=JSON.stringify(targets);
 panel.dataset.profile=JSON.stringify(data.profile);
 panel.querySelector('[data-target-summary]').textContent=targets.length ?
   'Sau khi dựng, Studio sẽ gửi đến '+targets.map(k=>channelNames[k]).join(', ')+'.' : 'Chỉ dựng video. Bạn có thể chọn kênh nhận trước khi chạy.';
 panel.querySelector('[data-action="launch-project-campaign"]').disabled=data.runs.some(r=>['queued','preparing','rendering','distributing'].includes(r.status));
 showRuns(data.runs);
 campaignTimer=setTimeout(()=>{if(panel.isConnected)loadProjectCampaigns().catch(error=>toast(error.message));},5000);
}
async function refreshRunHistory(){
 if ($('#project-campaign')) await loadProjectCampaigns();
 else if (current==='campaigns') await loadCampaigns();
 else if (current==='video-short' || current==='video-long') await loadVideoHistory();
}
actions['launch-project-campaign']=async()=>{
 const panel=$('#project-campaign');
 if (!panel || panel.dataset.project!==draft.id || !panel.dataset.targets) return;
 const project=await saveDraft(true);
 if (projectCampaignRequest?.project_id!==project.id) projectCampaignRequest={project_id:project.id,request_id:uid()};
 await api('/campaigns','POST',{...projectCampaignRequest,expected_targets:JSON.parse(panel.dataset.targets),
  ...(panel.dataset.profile?{expected_profile:JSON.parse(panel.dataset.profile)}:{})});
 projectCampaignRequest=null;
 await refreshRunHistory();
 toast('Đã xếp hàng video cho dự án này.');
};
actions['review-channel']=b=>{
 const {run, channel, attempt}=b.dataset;
 const attrs='data-run="'+esc(run)+'" data-channel="'+esc(channel)+'" data-attempt="'+esc(attempt)+'"';
 modal('Đối chiếu '+channelNames[channel].split(' · ')[0],'<p>Mở kênh và kiểm tra video đã xuất hiện trong bài đăng, bản nháp hoặc hộp thư chưa.</p><div class="buttons">'+
   button('Kênh đã nhận video','retry-channel','small',attrs+' data-decision="checked_received"')+
   button('Đã kiểm tra, chưa nhận · Gửi lại','retry-channel','small',attrs+' data-decision="checked_absent"')+'</div>');
};
actions['retry-channel']=async b=>{
 const {run,channel,attempt,decision}=b.dataset;
 await api('/campaigns/'+run+'/channels/'+channel+'/retry','POST',{attempt:Number(attempt),decision});
 if ($('#modal').open) $('#modal').close();
 await refreshRunHistory();
 toast(decision==='checked_received'?'Đã ghi nhận kết quả đối chiếu.':'Đã xếp hàng gửi lại riêng '+channelNames[channel].split(' · ')[0]+'.');
};
actions['check-tiktok']=async b=>{
 await api('/campaigns/'+b.dataset.run+'/channels/tiktok/check','POST');
 await refreshRunHistory();
 toast('Đã cập nhật trạng thái từ TikTok.');
};
