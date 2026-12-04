const channelNames={facebook:'Facebook Page · Reel',youtube:'YouTube · video',tiktok:'TikTok · gửi vào hộp thư',drive:'Google Drive · lưu MP4',zalo:'Zalo OA · bài viết kèm link sản phẩm'};
const campaignLabels={queued:'Chờ chạy',preparing:'Đang đọc sản phẩm và viết kịch bản',rendering:'Đang tạo video',distributing:'Đang gửi đến các kênh',partial:'Còn kênh cần theo dõi',finished:'Đã xử lý xong',failed:'Chạy thất bại',waiting:'Chờ video',sending:'Đang gửi',review:'Cần đối chiếu',needs_review:'Cần đối chiếu',published:'Đã đăng'};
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
 <p class="help-note">Lưu kết nối YouTube, TikTok, Zalo OA và Facebook trong <a href="#settings">Cài đặt</a>. Google Drive dùng cấu hình trên máy chủ. TikTok gửi video vào hộp thư để bạn hoàn tất đăng. Zalo tạo bài viết có ảnh bìa và link sản phẩm.</p>
 ${button('Lưu cấu hình','save-campaign-profile','','type="button"')}</form></details><div class="section-header"><h2>Lịch sử chạy</h2></div><div id="campaign-history"></div>`;
}
function projectCampaignPanel(project) {
 if (!local || project.studio !== 'product' || !(project.fields['URL nguồn'] || project.fields['Link affiliate'])) return '';
 return '<section class="panel" id="project-campaign" data-project="'+esc(project.id)+'"><h3>Quy trình affiliate</h3>'+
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
 } else if (settled && (channel==='youtube' || (channel==='facebook' && run.publication==='long')) && result.remote_id && ['uploaded','processing','review'].includes(result.status)) {
   controls.push(button('Kiểm tra trên '+esc(name),'check-publication','small',attrs));
   if (result.status==='review') controls.push(button('Đối chiếu '+esc(name),'review-channel','small',attrs));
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
 await api('/campaigns','POST',{...projectCampaignRequest,expected_targets:JSON.parse(panel.dataset.targets)});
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
