const channelNames={facebook:'Facebook Page · Reel',youtube:'YouTube · video',tiktok:'TikTok · gửi vào hộp thư',drive:'Google Drive · lưu MP4',zalo:'Zalo OA · bài viết kèm link sản phẩm'};
const campaignLabels={queued:'Chờ chạy',preparing:'Đang đọc sản phẩm và viết kịch bản',rendering:'Đang tạo video',distributing:'Đang gửi đến các kênh',partial:'Có kênh cần kiểm tra',finished:'Đã xử lý xong',failed:'Chạy thất bại',waiting:'Chờ video',sending:'Đang gửi',review:'Cần đối chiếu',needs_review:'Cần đối chiếu',published:'Đã đăng'};
let campaignTimer, campaignRequest;
function campaignPage(){
 const choices=Object.entries(channelNames).map(([key,label])=>`<label class="check-row"><input type="checkbox" name="targets" value="${key}">${esc(label)} <small data-ready="${key}"></small></label>`).join('');
 return `${heading('Quy trình affiliate','Một link sản phẩm','Chọn các kênh một lần. Mỗi lần chạy sẽ dùng cùng một video và link affiliate cho các kênh đã chọn.')}
 <section class="panel"><form id="launch-campaign"><label class="field"><span>Link sản phẩm Shopee Việt Nam</span><input name="url" required type="url" placeholder="https://shopee.vn/…"></label>
 <p class="muted" id="campaign-summary"></p>${button('Chạy quy trình','launch-campaign','primary','type="button" disabled')}</form></section>
 <details class="panel" style="margin-top:16px"><summary>Cấu hình kịch bản, video và kênh nhận</summary>
 <form id="campaign-profile"><label class="field"><span>Kịch bản</span><select name="script"><option value="template">Mẫu từ thông tin sản phẩm</option><option value="openai">OpenAI</option></select></label>
 <label class="field"><span>Tạo video</span><select name="engine"><option value="local">Ảnh sản phẩm + FFmpeg</option><option value="muse">Muse Studio</option></select></label>
 ${voicePicker('Giọng đọc cho FFmpeg','none','Không lồng tiếng')}
 <label class="field" ${integrationState.muse_provider==="muse2api"?'style="display:none"':""}><span>Tài khoản Muse ưu tiên</span><select name="muse_account"><option value="">Chọn tài khoản</option>${integrationState.accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('')}</select></label>
 <label class="check-row" ${integrationState.muse_provider==="muse2api"?'style="display:none"':""}><input type="checkbox" name="rotate">Cho phép dùng tài khoản Muse kế tiếp khi hết hạn mức</label><h3>Kênh nhận</h3>${choices}
 <label class="field"><span>Hiển thị trên YouTube</span><select name="visibility"><option value="private">Riêng tư</option><option value="unlisted">Không công khai</option><option value="public">Công khai</option></select></label>
 ${field('ID thư mục Google Drive (để trống để dùng thư mục gốc)','','folder')}
 <p class="help-note">Điền token của từng kênh trong .env trên máy chạy Studio. TikTok gửi video vào hộp thư để bạn hoàn tất đăng. Zalo tạo bài viết có ảnh bìa và link sản phẩm.</p>
 ${button('Lưu cấu hình','save-campaign-profile','','type="button"')}</form></details><div class="section-header"><h2>Lịch sử chạy</h2></div><div id="campaign-history"></div>`;
}
function showRuns(runs){
 const box=$('#campaign-history');if(!box)return;
 box.innerHTML=runs.length?runs.map(r=>`<article class="panel"><strong>${esc(r.title||r.url)}</strong><p>${esc(campaignLabels[r.status]||r.status)} · ${esc(new Date(r.created).toLocaleString('vi-VN'))}</p>${r.message?`<p>${esc(r.message)}</p>`:''}
 ${Object.entries(r.results).map(([ch,v])=>`<div class="provider-row"><span>${esc(channelNames[ch])}</span><span>${esc(v.message||campaignLabels[v.status]||v.status)}</span></div>`).join('')}
 ${r.project_id?`<button class="btn small" data-edit="${esc(r.project_id)}">Mở dự án</button>`:''}
 ${r.output?`<a class="btn small" href="${esc(r.output)}" download>Tải video</a>`:''}</article>`).join(''):empty('Chưa chạy quy trình','Nhập link sản phẩm để tạo video đầu tiên.');
}
async function loadCampaigns(){
 clearTimeout(campaignTimer);
 if(!local){$('#campaign-summary').textContent='Chạy start.bat để đọc link, dựng video và kết nối các kênh trên máy.';return;}
 const data=await api('/campaigns');const f=$('#campaign-profile');if(!f)return;
 f.elements.voice.innerHTML=voiceOptions(data.profile.voice,'Không lồng tiếng');
 for(const key of ['script','engine','voice','visibility','folder','muse_account'])f.elements[key].value=data.profile[key];
 f.elements.rotate.checked=data.profile.rotate;
 for(const el of f.querySelectorAll('[name="targets"]')){
  el.checked=data.profile.targets.includes(el.value);
  f.querySelector('[data-ready="'+el.value+'"]').textContent=data.missing[el.value].length?'Cần '+data.missing[el.value].join(', '):'Đã có cấu hình';
 }
 $('#campaign-summary').textContent='Khi bấm chạy: '+(data.profile.targets.map(k=>channelNames[k]).join(' • ')||'chỉ dựng và lưu MP4 trên máy')+'.';
 $('#launch-campaign button').disabled=false;showRuns(data.runs);
 async function poll(){if(current!=='campaigns')return;try{showRuns((await api('/campaigns')).runs);}finally{if(current==='campaigns')campaignTimer=setTimeout(()=>poll().catch(()=>{}),5000);}}
 campaignTimer=setTimeout(()=>poll().catch(()=>{}),5000);
}
actions['save-campaign-profile']=async()=>{
 if(!requireLocal())return;const f=new FormData($('#campaign-profile'));
 await api('/campaigns/profile','PUT',{...Object.fromEntries(f),targets:f.getAll('targets'),rotate:f.has('rotate')});
 await loadCampaigns();toast('Đã lưu cấu hình cho lần chạy tiếp theo.');
};
actions['launch-campaign']=async()=>{
 if(!requireLocal())return;const form=$('#launch-campaign');if(!form.reportValidity())return;
 const url=form.elements.url.value.trim();
 if(!campaignRequest||campaignRequest.url!==url)campaignRequest={url,request_id:uid()};
 await api('/campaigns','POST',campaignRequest);campaignRequest=null;await loadCampaigns();toast('Đã tiếp nhận link. Có thể theo dõi ở Lịch sử chạy.');
};
