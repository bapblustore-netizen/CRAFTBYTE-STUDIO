'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const paths = {
 grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 play:'m9 5 11 7-11 7z', plus:'M12 5v14 M5 12h14', layers:'m12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5',
 'shopping-bag':'M5 7h14l2 14H3z M8 8V6a4 4 0 0 1 8 0v2', music:'M9 18V5l12-3v14 M9 7l12-3 M6 16a3 3 0 1 0 3 3 M18 14a3 3 0 1 0 3 3',
 workflow:'M3 3h6v6H3z M15 15h6v6h-6z M15 3h6v6h-6z M9 6h6 M6 9v9h9', image:'M3 3h18v18H3z M3 16l5-5 4 4 3-3 6 6 M15 7h.01',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M16 3a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-4-4',
 sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1',
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M8 22h8',
 sliders:'M4 3v18 M12 3v18 M20 3v18 M1 8h6 M9 16h6 M17 9h6', headphones:'M3 14v-2a9 9 0 0 1 18 0v2 M3 12h4v9H3z M17 12h4v9h-4z',
 radio:'M8 8a6 6 0 0 0 0 8 M16 8a6 6 0 0 1 0 8 M4 4a12 12 0 0 0 0 16 M20 4a12 12 0 0 1 0 16 M12 11v2',
 zap:'m13 2-9 12h7l-1 8 10-13h-7z', newspaper:'M4 3h16v18H4z M8 7h8 M8 11h3 M8 15h3 M14 11h2 M14 15h2',
 book:'M12 5v16 M12 5C8 2 4 2 2 3v16c3-1 7 0 10 2 3-2 7-3 10-2V3c-2-1-6-1-10 2',
 scissors:'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6 M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6 M8 8l13 13 M8 16 21 3',
 film:'M3 3h18v18H3z M7 3v18 M17 3v18 M3 8h4 M3 16h4 M17 8h4 M17 16h4',
 pen:'m16 3 5 5-12 12-6 1 1-6z M13 6l5 5', smile:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M8 9h.01 M16 9h.01 M7 14q5 6 10 0',
 palette:'M12 3C0 3 0 21 12 21c4 0 0-5 4-5h3c6 0 3-13-7-13 M7 8h.01 M12 6h.01 M17 9h.01 M6 13h.01',
 calendar:'M3 5h18v16H3z M7 2v6 M17 2v6 M3 11h18 M7 15h2 M13 15h2',
 folder:'M2 5h8l2 3h10v13H2z', settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 2h6l1 4 4 1 2 5-3 3v5l-5 2-3-3H6l-4-5 2-4V6z',
 clock:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 6v6l4 2', check:'m5 12 4 4L19 6', download:'M12 3v12 m-5-5 5 5 5-5 M3 15v6h18v-6',
 upload:'M12 16V3 m-5 5 5-5 5 5 M3 16v5h18v-5', help:'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M9 8c0-4 7-4 7 0 0 3-4 2-4 5 M12 17h.01',
 link:'m9 15 6-6 M8 7l2-2a5 5 0 0 1 7 7l-2 2 M16 17l-2 2a5 5 0 0 1-7-7l2-2',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.grid}"/></svg>`;
let catalog = [], projects = [], jobs = [], assets = [], schedules = [], current = 'home', draft = null, local = false, health = {};
let filter = 'all', query = '', timer, toastTimer, navigationRevision=0;
let backendExpected=false, startupUnavailable=false, startupError='';
const pendingScriptResults=new Map();
const webScope = document.querySelector('meta[name=studio-scope]')?.content;
const stateKey = 'craftbyte-studio-v1' + (webScope ? ':'+webScope : '');
let saved = {};
try { saved = JSON.parse(localStorage.getItem(stateKey) || (!webScope && localStorage.getItem('bapblu-studio-v1')) || '{}'); } catch { saved = {}; }
let prefs = {brand:'craftbyte', accent:'#f4c85f', ratio:'9:16', ...(saved.prefs || {})};
function toast(msg) { $('#toast').textContent = msg; $('#toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4200); }
const pendingButtons = new WeakSet();
async function runButtonAction(buttonEl, action) {
 if (buttonEl.disabled || pendingButtons.has(buttonEl)) return;
 pendingButtons.add(buttonEl);buttonEl.disabled=true;buttonEl.setAttribute('aria-busy','true');
 try { return await action(); }
 finally { pendingButtons.delete(buttonEl);buttonEl.disabled=false;buttonEl.removeAttribute('aria-busy'); }
}
function draftSignature(project){if(!project)return '';const {updated,revision,...content}=project;return JSON.stringify(content);}
function refreshPendingScripts(){
 $('#pending-script-results')?.remove();
 if(!pendingScriptResults.size||!$('#main'))return;
 $('#main').insertAdjacentHTML('afterbegin',`<section class="notice" id="pending-script-results" aria-live="polite"><strong>Kịch bản AI đang chờ bạn xem</strong><p>Kết quả được giữ riêng để bảo toàn nội dung bạn đang chỉnh. Xem lại rồi chọn áp dụng vào đúng dự án.</p><div class="buttons">${[...pendingScriptResults.entries()].map(([id,result])=>button('Xem · '+esc(result.title),'view-script-result','small',`type="button" data-script-result="${id}"`)).join('')}</div></section>`);
}
async function requestProjectScript(provider='openai'){
 if(!requireLocal())return;
 if(!(provider==='gemini'?health.gemini_text:health.openai_text))throw new Error('Kết nối '+(provider==='gemini'?'Gemini':'OpenAI')+' trong Cài đặt trước khi viết kịch bản.');
 const revision=navigationRevision;
 const source=structuredClone(await saveDraft(true));
 const signature=draftSignature(source);
 toast((provider==='gemini'?'Gemini':'OpenAI')+' đang viết kịch bản…');
 const response=await api('/script','POST',{project_id:source.id,provider,expected_revision:source.revision});
 if(!Array.isArray(response.scenes)||!response.scenes.length)throw new Error('Máy chủ chưa trả về kịch bản hợp lệ.');
 if(draft?.id===source.id)syncDraft();
 if(draft?.id===source.id&&current===source.studio&&navigationRevision===revision&&draftSignature(draft)===signature){
  applyScenes(response.scenes);toast('Đã nhận kịch bản. Hãy duyệt nội dung và lưu bản nháp.');return;
 }
 const id=uid();pendingScriptResults.set(id,{project_id:source.id,title:source.title,scenes:structuredClone(response.scenes)});
 refreshPendingScripts();toast('Kịch bản cho '+source.title+' đã sẵn sàng trong mục chờ xem. Nội dung đang chỉnh được giữ nguyên.');
}
function showStartupUnavailable(){
 $('#mode-badge').textContent=backendExpected?'Chưa kết nối máy chủ':'Chưa tải được Studio';
 sidebar();
 $('#main').innerHTML=`${heading('CRAFTBYTE STUDIO',backendExpected?'Máy chủ chưa sẵn sàng':'Chưa tải được Studio',backendExpected?'Studio chưa tải được dữ liệu từ máy chủ. Hãy thử kết nối lại.':'Kiểm tra kết nối rồi tải lại giao diện.')}<section class="panel"><p role="alert">${esc(startupError)}</p>${button('Thử kết nối lại','retry-connection','primary','type="button"')}</section>`;
 setSidebarOpen(false);refreshPendingScripts();
}
async function startNewProject(studio='product') {
 if(draft && $('#studio-form')) {
  syncDraft();
  if(Object.values(draft.fields).some(value=>String(value).trim()) || draft.scenes.length) await saveDraft(true);
 }
 draft=makeDraft(studio);
 navigate(studio);
}
function importedProject(value) {
 const p=value?.project;
 if(value?.format!=='craftbyte-project-v1'||!p||!catalog.some(s=>s.id===p.studio)||!p.fields||typeof p.fields!=='object'||Array.isArray(p.fields)||!Array.isArray(p.scenes)) throw new Error('Định dạng dự án không hợp lệ.');
 const fields=Object.entries(p.fields);
 if(fields.length>20||fields.some(([key,text])=>key.length>100||typeof text!=='string'||text.length>20000)) throw new Error('Dự án có trường nội dung không hợp lệ hoặc quá dài.');
 const text=(key,fallback,max)=>{const v=p[key]??fallback;if(typeof v!=='string'||v.length>max)throw new Error('Thông tin '+key+' không hợp lệ.');return v;};
 const next={...makeDraft(p.studio),title:text('title','Dự án nhập',150),fields:Object.fromEntries(fields),brand:text('brand',prefs.brand,60),style:text('style','minimal',60),voice:text('voice','none',140)};
 if(!next.title.trim())throw new Error('Dự án cần có tên.');
 if(!/^(none|vi-VN-(HoaiMy|NamMinh)Neural|omnivoice:(vi|en|zh|khanh)|elevenlabs:[A-Za-z0-9_-]{1,128})$/.test(next.voice))throw new Error('Giọng đọc trong dự án không hợp lệ.');
 next.ratio=p.ratio??'9:16';next.accent=p.accent??prefs.accent;
 if(!['9:16','16:9','1:1'].includes(next.ratio)||!/^#[0-9a-fA-F]{6}$/.test(next.accent))throw new Error('Tỉ lệ hoặc màu của dự án không hợp lệ.');
 if(p.scenes.length>20)throw new Error('Dự án có quá 20 cảnh.');
 const missing=new Set();
 const media=(id,kind)=>{if(!id)return '';if(typeof id!=='string')throw new Error('Mã tài nguyên không hợp lệ.');if(assets.some(a=>a.id===id&&a.kind===kind))return id;missing.add(id);return '';};
 for(const kind of ['image','audio','video'])next[kind+'_id']=media(p[kind+'_id'],kind);
 next.scenes=p.scenes.map(scene=>{
  if(!scene||typeof scene.title!=='string'||typeof scene.text!=='string'||scene.title.length>90||scene.text.length>350||!Number.isFinite(scene.duration)||scene.duration<2||scene.duration>30)throw new Error('Mỗi cảnh cần tiêu đề, lời dẫn và thời lượng 2–30 giây hợp lệ.');
  return {title:scene.title,text:scene.text,duration:scene.duration,image_id:media(scene.image_id,'image')};
 });
 if(p.product_data!==undefined){
  if(!p.product_data||typeof p.product_data!=='object'||Array.isArray(p.product_data))throw new Error('Dữ liệu sản phẩm phải là một đối tượng JSON.');
  const stack=[[p.product_data,0]];let count=0;
  while(stack.length){const [item,depth]=stack.pop();if(depth>12||++count>6000)throw new Error('Dữ liệu sản phẩm quá lớn.');
   if(Array.isArray(item)){if(item.length>200)throw new Error('Danh sách dữ liệu sản phẩm quá dài.');for(const child of item)stack.push([child,depth+1]);}
   else if(item&&typeof item==='object'){const entries=Object.entries(item);if(entries.length>100||entries.some(([key])=>key.length>100))throw new Error('Khóa dữ liệu sản phẩm không hợp lệ.');for(const [,child] of entries)stack.push([child,depth+1]);}
   else if((typeof item==='string'&&item.length>20000)||(typeof item==='number'&&!Number.isFinite(item)))throw new Error('Dữ liệu sản phẩm không hợp lệ.');
  }
  if(new TextEncoder().encode(JSON.stringify(p.product_data)).length>128000)throw new Error('Dữ liệu sản phẩm tối đa 128 KB.');
  next.product_data=structuredClone(p.product_data);
 }
 if(p.root_id&&projects.some(project=>project.id===p.root_id))next.root_id=p.root_id;
 return {project:next,missingAssets:missing.size};
}
async function importProjectFile() {
 if(document.getElementById('studio-project-import'))return;
 const input=document.createElement('input');input.id='studio-project-import';input.type='file';input.hidden=true;input.accept='.json,application/json';input.setAttribute('aria-label','Nhập dự án JSON');
 const cleanup=()=>{input.onchange=null;input.oncancel=null;input.remove();};input.oncancel=cleanup;
 input.onchange=async()=>{try{
  const file=input.files[0];if(!file)return;if(file.size>1048576)throw new Error('JSON tối đa 1 MB.');
  const imported=importedProject(JSON.parse(await file.text()));
  const next=local?await api('/projects','POST',imported.project):imported.project;
  projects.unshift(structuredClone(next));persist();draft=next;navigate('project/'+next.id);
  const message='Đã nhập thành một dự án mới. '+(imported.missingAssets?`${imported.missingAssets} tài nguyên không có trong thư viện này; tải lại và chọn chúng trong dự án.`:'Đã giữ thông tin, kịch bản và tài nguyên còn có trong thư viện.');
  if(imported.missingAssets)modal('Cần bổ sung tài nguyên',`<p>${esc(message)}</p>${button('Đã hiểu','close-modal','primary')}`);else toast(message);
 }catch(error){toast(error.message);}finally{cleanup();}};
 document.body.appendChild(input);try{input.click();}catch(error){cleanup();toast(error.message);}
}
function persist() {try { localStorage.setItem(stateKey, JSON.stringify({projects:local ? [] : projects,schedules:local ? [] : schedules,prefs})); } catch { throw new Error('Bộ nhớ trình duyệt đã đầy. Hãy xuất JSON để sao lưu dự án.'); }}
async function api(path, method='GET', data) {const options={method}; if (data instanceof FormData) options.body=data; else if(data!==undefined){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(data);} const r=await fetch('/api'+path,options); if(!r.ok){let msg; try{const d=await r.json();msg=typeof d.detail==='string'?d.detail:JSON.stringify(d.detail);}catch{msg='Không thể hoàn tất yêu cầu.';}throw new Error(msg);} return r.json();}
function button(text, action, cls='', extra='') {return `<button class="btn ${cls}" data-action="${action}" ${extra}>${text}</button>`;}
function nav(text, id, ico, count='') {const active=current===id||(id==='story'&&current.startsWith('story/'))||(id==='video-short'&&current==='video-long');return `<button class="nav-item ${active?'active':''}" ${active?'aria-current="page"':''} data-nav="${id}">${icon(ico)}<span>${text}</span>${count!==''?`<span class="nav-count">${count}</span>`:''}</button>`;}
function sidebar(){ $('#sidebar').innerHTML=`<button type="button" class="icon-button mobile-nav-close" data-action="close-nav" aria-label="Đóng menu">×</button><a class="brand" href="#home"><img src="craftbyte-emblem.png" alt="" width="42" height="42"><span class="brand-name">craft<span>byte</span><small>Studio</small></span></a><div class="nav-scroll">${webScope?'<a class="nav-item" href="/web">Sản phẩm Shopee · Studio web</a>':''}${nav('Tổng quan','home','grid')}${nav('Tất cả studio','studios','layers',catalog.length)}${nav('Dự án của tôi','library','folder',projectCount())}${nav('Một link · Đa nền tảng','campaigns','zap')}${nav('Đăng video đa kênh','video-short','film')}${nav('Lịch đăng Facebook','publish','calendar')}${nav('Hàng đợi','queue','clock',jobs.filter(j=>['queued','running'].includes(j.status)).length)}<div class="nav-section">SẢN XUẤT NỘI DUNG</div>${webScope?'':nav('Story Studio','story','layers')}${catalog.filter(x=>['product','batch','muse','workflow','images','characters'].includes(x.id)).map(x=>nav(x.title,x.id,x.icon)).join('')}<div class="nav-section">ÂM THANH & HẬU KỲ</div>${catalog.filter(x=>['music','podcast','audio-lab','translate','dubbing','studio','clip','editor'].includes(x.id)).map(x=>nav(x.title,x.id,x.icon)).join('')}<div class="nav-section">SÁNG TẠO & VẬN HÀNH</div>${catalog.filter(x=>['game','dharma','autopilot','ai','projects','flow','lipsync','video-style','channels'].includes(x.id)).map(x=>nav(x.title,x.id,x.icon)).join('')}</div><div class="side-footer">${nav('Cài đặt','settings','settings')}${nav('Hướng dẫn sử dụng','guide','folder')}</div>`;}
const heading = (eyebrow,title,description) => `<div class="page-heading"><h1>${title}</h1><p>${description}</p></div>`;
const empty = (title,desc,action='') => `<div class="empty-state">${icon('folder')}<h3>${title}</h3><p>${desc}</p>${action}</div>`;
function studioCard(s){return `<button class="studio-card" data-nav="${s.id}"><div class="card-top"><span class="studio-icon">${icon(s.icon)}</span><span class="pill">${({video:'VIDEO',audio:'AUDIO',creative:'CREATIVE',automation:'AUTOMATION'})[s.group]}</span></div><h3>${s.title}</h3><p>${s.description}</p></button>`;}
function home(){const stats=[['Dự án đã lưu',projectCount(),'dự án','folder'],['Studio sáng tạo',catalog.length,'không gian','layers'],['Đang xử lý',jobs.filter(x=>['queued','running'].includes(x.status)).length,'tác vụ','clock'],['Đã xuất thành phẩm',jobs.filter(x=>x.status==='done').length,'tác vụ','check']]; return `<section class="hero dashboard-hero"><div><h1>Tổng quan sản xuất</h1><p>Theo dõi dự án, tác vụ đang chạy và thành phẩm.</p></div><div class="buttons">${button(icon('plus')+' Tạo dự án','new','primary')}${button('Tất cả studio','explore')}</div></section><section class="stats-grid">${stats.map(([t,n,l,i])=>`<div class="stat"><label>${t}${icon(i)}</label><strong>${n.toString().padStart(2,'0')}</strong><small>${l}</small></div>`).join('')}</section><div class="section-header"><div><h2>Không gian sáng tạo</h2></div><button class="text-button" data-nav="studios">Xem ${catalog.length} studio</button></div><section class="studio-grid">${['product','batch','muse','workflow','images','podcast'].map(id=>studioCard(catalog.find(x=>x.id===id))).join('')}</section><div class="section-header"><div><h2>Mẫu dự án</h2></div></div><section class="templates"><button class="template-card" data-template="product"><div class="template-art art-gold"><strong>Nhỏ gọn.<br>Đầy giá trị.</strong></div><div class="template-bottom"><span>Giới thiệu sản phẩm</span><span class="muted">9:16 · 3 cảnh</span></div></button><button class="template-card" data-template="dharma"><div class="template-art art-green"><strong>Một phút.<br>Bình yên.</strong></div><div class="template-bottom"><span>Chia sẻ & suy ngẫm</span><span class="muted">9:16 · 3 cảnh</span></div></button><button class="template-card" data-template="podcast"><div class="template-art art-violet"><strong>Chuyện<br>chưa kể.</strong></div><div class="template-bottom"><span>Podcast sóng âm</span><span class="muted">16:9 · Audio</span></div></button></section><div class="section-header"><h2>Dự án gần đây</h2><button class="text-button" data-nav="library">Mở thư viện</button></div>${projectList(projects.slice(0,3))}`;}
function studios(){return `${heading('EXPLORE YOUR POSSIBILITIES','Tất cả studio','Chọn công cụ theo nhóm hoặc tìm theo tên.')}<div class="toolbar"><div class="filter-tabs">${[['all','Tất cả'],['video','Video'],['audio','Âm thanh'],['creative','Sáng tạo'],['automation','Tự động hóa']].map(([v,t])=>`<button class="filter-tab ${filter===v?'active':''}" data-filter="${v}">${t}</button>`).join('')}</div><input class="search" id="studio-search" placeholder="Tìm studio…" aria-label="Tìm studio" value="${esc(query)}"></div><div class="studio-grid" id="studio-results">${filteredStudios()}</div>`;}
function filteredStudios(){const extra=webScope?[]:[{id:'story',icon:'layers',group:'creative',title:'Story Studio',description:'Kể chuyện bằng ảnh tĩnh · Explainer Video'}];return [...extra,...catalog].filter(s=>(filter==='all'||s.group===filter)&&(s.title+' '+s.description).toLowerCase().includes(query.toLowerCase())).map(studioCard).join('')||empty('Chưa tìm thấy studio','Thử tìm theo video, giọng đọc hoặc ảnh.');}
function projectList(list){return list.length?`<div class="project-list">${list.map(p=>{const s=catalog.find(x=>x.id===p.studio);return `<div class="project-row"><span class="studio-icon">${icon(s?.icon)}</span><div class="project-info"><h3>${esc(p.title)}</h3><small>${esc(s?.title || p.studio)} · ${p.studio==='game'?'':esc(p.ratio)+' · '}${new Date(p.updated).toLocaleString('vi-VN')}</small></div>${p.studio==='game'?'':`<span class="pill">${p.scenes?.length||0} cảnh</span>`}<div class="buttons"><a class="btn small" href="#project/${p.id}">Mở dự án</a><button class="btn small" data-export="${p.id}" aria-label="Xuất JSON ${esc(p.title)}">${icon('download')}</button>${projectTrashButton(p)}</div></div>`;}).join('')}</div>`:empty('Không gian cho ý tưởng tiếp theo','Tạo dự án đầu tiên của bạn. Mọi bản nháp sẽ được lưu tại đây.',button('Tạo dự án','new','primary'));}
function projectTrashButton(p){
  if(!local||current!=='library')return '';
  return button('Xóa dự án','trash-project','small trash-project','type="button" data-project="'+esc(p.id)+'" aria-label="Xóa dự án '+esc(p.title)+'"');
}
let storyProjects=[];
function projectCount(){return projects.length+(local?storyProjects.length:0);}
function trackStories(items){
  if(!Array.isArray(items))return;
  storyProjects=items;
  const count=$('[data-nav="library"] .nav-count');
  if(count)count.textContent=String(projectCount());
}
const projectDate=seconds=>new Date(seconds*1000).toLocaleString('vi-VN');
function displayProjects(query=''){
  const q=query.trim().toLocaleLowerCase('vi');
  const includes=p=>p.title.toLocaleLowerCase('vi').includes(q);
  const normal=projects.filter(includes), stories=storyProjects.filter(includes);
  const block=stories.map(p=>`<div class="project-row"><span class="studio-icon">${icon('layers')}</span>
    <div class="project-info"><h3>${esc(p.title)}</h3><small>Story Studio · ${esc(p.ratio)} · ${p.count} ảnh · ${new Date(p.created).toLocaleString('vi-VN')}</small></div>
    <div class="buttons"><a class="btn small" href="#story/${esc(p.id)}">Mở dự án</a>${projectTrashButton(p)}</div></div>`).join('');
  $('#project-results').innerHTML=(block?'<div class="project-list">'+block+'</div>':'')+
     (normal.length?projectList(normal):block?'':q?'<p class="muted">Không có dự án phù hợp.</p>':projectList([]));
}
async function loadProjectTrash(){
  const target=$('#project-recovery');
  if(!target)return;
  try{
    const [trash,stories]=await Promise.all([api('/project-trash'),api('/story/drafts')]);
    if(!target.isConnected)return;
    trackStories(stories);
    displayProjects($('#project-search').value);
    target.innerHTML=`<details class="panel"><summary>Thùng rác dự án (${trash.length})</summary>
      <p class="muted">Có thể khôi phục trong 15 ngày kể từ lúc xóa. Sau đó máy chủ tự xóa vĩnh viễn dự án và các tệp xuất riêng. Tài nguyên trong thư viện được giữ lại.</p>
      <div class="project-list">${trash.map(p=>`<div class="project-row"><div class="project-info"><h3>${esc(p.title)}</h3>
        <small>Đã xóa ${projectDate(p.deleted_at)} · ${p.expired?'Đã hết hạn khôi phục':'Khôi phục trước '+projectDate(p.purge_at)}</small></div>
        ${p.expired?'':button('Khôi phục','restore-project','small','type="button" data-project="'+esc(p.id)+'"')}</div>`).join('')||'<p class="muted">Thùng rác dự án đang trống.</p>'}</div></details>`;
  }catch(e){target.textContent='Không tải được Thùng rác dự án. Bấm Cập nhật để thử lại.';}
}
async function changeTrash(control,restore){
  if(!local||current!=='library')return;
  const id=control.dataset.project, item=[...projects,...storyProjects].find(p=>p.id===id);
  if(!restore&&(!item||!confirm('Chuyển “'+item.title+'” vào Thùng rác?\n\nBạn có 15 ngày để khôi phục. Sau đó VPS tự xóa vĩnh viễn dự án và các tệp xuất riêng. Tài nguyên trong thư viện vẫn được giữ.')))return;
  const result=await api('/projects/'+encodeURIComponent(id)+(restore?'/restore':'/trash'),'POST',restore?{}:{revision:item.revision});
  if(!restore){
    if(draft?.id===id)draft=null;
    for(const [key,r] of pendingScriptResults)if(r.project_id===id)pendingScriptResults.delete(key);
  }
  await reloadData();
  if(current==='library'){
    await render();
    if(restore){const panel=$('#project-recovery details');if(panel)panel.open=true;}
  }
  toast(restore?'Đã khôi phục dự án.':'Đã chuyển vào Thùng rác. Khôi phục trước '+projectDate(result.purge_at)+'.');
}
function library(){
  const visibleAssets=assets.filter(asset=>!asset.archived);
  const archivedAssets=assets.filter(asset=>asset.archived);
  return `${heading('YOUR CREATIVE LIBRARY','Thư viện dự án','Dự án, tài nguyên và thành phẩm của bạn.')}<div class="toolbar"><input class="search" id="project-search" placeholder="Tìm tên dự án…" aria-label="Tìm dự án"><div class="buttons">${button('Cập nhật','refresh','small')}${button(icon('upload')+' Nhập JSON','import')}${button(icon('plus')+' Tạo mới','new','primary')}</div></div><div id="project-recovery" aria-live="polite"></div><div id="project-results">${projectList(projects)}</div><div class="section-header"><h2>Ảnh, âm thanh & video</h2>${button(icon('upload')+' Tải tài nguyên','upload')}</div>${visibleAssets.length?`<div class="media-grid">${visibleAssets.map(a=>`<div class="media-card">${a.kind==='image'?`<img src="${esc(a.url)}" alt="${esc(a.name)}" loading="lazy">`:a.kind==='audio'?`<audio src="${esc(a.url)}" controls></audio>`:`<video src="${esc(a.url)}" controls preload="metadata"></video>`}<p>${esc(a.name)}</p><small class="muted">${(a.size/1048576).toFixed(2)} MB</small>${local?button('Đưa vào thùng rác','archive-asset','small','type="button" data-asset="'+esc(a.id)+'"'):''}</div>`).join('')}</div>`:empty('Chưa có tài nguyên','Tải ảnh sản phẩm, bản thu hoặc video để sử dụng trong các studio.')}
  ${archivedAssets.length?`<details class="panel"><summary>Thùng rác tài nguyên (${archivedAssets.length})</summary>
    <p>Các tệp ở đây vẫn dùng được trong dự án đã gắn tài nguyên.</p>
    <ul>${archivedAssets.map(asset=>`<li>${esc(asset.name)} ${button('Khôi phục','restore-asset','small','type="button" data-asset="'+esc(asset.id)+'"')}</li>`).join('')}</ul>
  </details>`:''}`;
}
async function setAssetArchived(control, archived) {
  const asset=assets.find(item=>item.id===control.dataset.asset);
  if(!asset || Boolean(asset.archived)===archived) return;
  if(archived && !confirm('Đưa '+asset.name+' vào thùng rác? Có thể khôi phục tệp trong Thư viện dự án.')) return;
  await api('/assets/'+encodeURIComponent(asset.id)+'/archive','POST',{archived});
  assets=await api('/assets');
  await render();
  toast(archived?'Đã đưa vào thùng rác.':'Đã khôi phục tài nguyên.');
}
function makeDraft(studio){return {id:uid(),studio,title:'',fields:{},ratio:prefs.ratio,accent:prefs.accent,brand:prefs.brand,style:'minimal',voice:'none',scenes:[],asset_ids:[],updated:new Date().toISOString()};}
function field(label,value='',name='',type='text',full=false){return `<label class="field ${full?'full':''}"><span>${esc(label)}</span>${type==='textarea'?`<textarea name="${esc(name)}" placeholder="${esc(label)}">${esc(value)}</textarea>`:`<input type="${type}" name="${esc(name)}" value="${esc(value)}" ${type==='number'?'min="0" step="0.1"':''} placeholder="${esc(label)}">`}</label>`;}
function engineLabel(e){return ({slideshow:'Dựng video MP4',batch:'Tạo các dự án',waveform:'Dựng video sóng âm',audio:'Xử lý âm thanh',dub:'Ghép bản lồng tiếng',tts:'Xuất giọng đọc',trim:'Cắt video',image:'Tạo ảnh AI',profile:'Lưu nhân vật',external:'Lưu dự án Lip Sync',style:'Lưu phong cách',channel:'Lưu kênh'})[e]||'Lưu';}
function assetOptions(kind,selected){return `<option value="">Chưa chọn</option>${assets.filter(x=>(!kind||x.kind===kind)&&(!x.archived||x.id===selected)).map(a=>`<option value="${a.id}" ${selected===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}`;}
function musicPage(){
  const v=draft.fields, mode=['track','fal'].includes(v.music_mode)?v.music_mode:'local';
  const select=(label,name,value,items)=>`<label class="field"><span>${label}</span><select name="${name}">${Object.entries(items).map(([k,t])=>`<option value="${k}" ${k===value?'selected':''}>${t}</option>`).join('')}</select></label>`;
  const btn=(label,action,cls='')=>button(label,action,cls,'type="button"');
  const modes={local:'Trên máy · Giọng tổng hợp hoặc nhạc nền',track:'Bản thu có sẵn · Giữ nguyên giọng',fal:'fal.ai · Chỉ xuất WAV, có phí'};
  const langs=['Tiếng Việt','Không lời','Tiếng Anh','Tiếng Trung','Tiếng Hàn'];
  return heading('ÂM THANH','NHẠC AI','Từ ý tưởng đến MV có lời. Dựng bằng CPU và FFmpeg trên máy chạy Studio.')+
  `<form id="studio-form" class="mv-form" data-mode="${mode}" data-project="${esc(draft.id)}" data-studio="music">
    <section class="panel mv-intro">
      <div><strong>Đèn bên sông</strong><p>Pop điện tử · 90 giây · 96 BPM</p></div>
      <div class="buttons">${btn('Dùng bài mẫu MCP','mv-sample','primary')}<a class="btn" href="/mcp" target="_blank" rel="noopener">Kết nối MCP</a></div>
    </section>
    <section class="panel">
      <h2>01 &nbsp; Sáng tác</h2>
      ${field('Ý tưởng hoặc câu chuyện',v.idea,'idea')}
      <div class="buttons">${btn('Soạn prompt Muse / ChatGPT','mv-brief')}${btn('Viết lời với Ollama','mv-ollama')}</div>
      <div class="form-grid">
        ${field('Tên bài hát',v['Tên bài hát'],'f0')}
        ${select('Ngôn ngữ','f3',v['Ngôn ngữ'],Object.fromEntries(langs.map(x=>[x,x])))}
      </div>
      <label class="field"><span>Lời bài hát · Mỗi câu một dòng</span><textarea name="f2" rows="9" placeholder="[Verse]&#10;Dán lời từ Muse hoặc ChatGPT vào đây…&#10;&#10;[Chorus]">${esc(v['Lời bài hát']||'')}</textarea></label>
      ${field('Mô tả phong cách cho prompt và fal.ai',v['Phong cách']||'Pop điện tử, ấm áp','f1')}
    </section>
    <section class="panel">
      <h2>02 &nbsp; Phối nhạc và dựng hình</h2>
      ${select('Nguồn âm thanh','music_mode',mode,modes)}
      <div class="mv-track"><label class="field"><span>Bản thu · 5–180 giây</span><select name="audio_id">${assetOptions('audio',draft.audio_id)}</select></label>
        <p>Giữ thời lượng bản thu. Phụ đề được chia đều theo câu, có khoảng mở và kết.</p></div>
      <div class="form-grid">
        <div class="mv-local">${select('Bản phối','arrangement',v.arrangement||'pop',{pop:'Pop điện tử',acoustic:'Acoustic',calm:'Chill',playful:'Vui nhộn',modern:'Hiện đại'})}</div>
        <label class="field mv-video"><span>Nhịp (BPM)</span><input name="bpm" type="number" min="65" max="150" value="${esc(v.bpm||'96')}"></label>
        <label class="field mv-time"><span>Thời lượng (giây)</span><input name="f4" type="number" min="30" max="180" value="${esc(v['Thời lượng (giây)']||'90')}"></label>
        <div class="mv-video">${select('Khung hình','ratio',draft.ratio,{'16:9':'16:9 · YouTube','9:16':'9:16 · Shorts, Reels','1:1':'1:1 · Vuông'})}</div>
      </div>
      <div class="mv-video">
        <label class="field"><span>Ảnh nền · Để trống dùng cảnh sông đêm</span><select name="image_id">${assetOptions('image',draft.image_id)}</select></label>
        <div class="buttons">${btn('Tải ảnh hoặc bản thu','upload')}${btn('Gợi ý cảnh qua MCP','mv-scenes')}</div>
        <p class="mv-local">Giọng điện tử tổng hợp tiếng Việt. Chọn Không lời để chỉ phối nhạc. Không cần khóa API.</p>
        <div class="buttons">${btn('Dựng MV + MP3','mv-render','primary')}${btn('Lưu bản nháp','save')}</div>
        <small>Tải MP4, MP3 và phụ đề nếu có trong Hàng đợi.</small>
      </div>
      <div class="mv-fal">
        <p>Gửi lời và phong cách tới fal.ai, dùng hạn mức có phí. Chế độ này chỉ tạo WAV.</p>
        <div class="buttons">${health.ai_settings?.saved?.FAL_KEY?btn('Tạo WAV có phí','mv-render','primary'):'<button type="button" class="btn" data-nav="settings">Cài đặt fal.ai</button>'}${btn('Lưu bản nháp','save')}</div>
      </div>
    </section>
  </form>`;
}
function studioPage(s){if(s.id==='translate')return translationPage();if(s.id==='muse')return musePage();if(!draft||draft.studio!==s.id)draft=makeDraft(s.id); if(s.id==='music')return musicPage(s);if(s.id==='game')return gamePage(s);if(s.id==='flow'&&typeof window.flowPage==='function')return window.flowPage(s); const e=s.engine;const isVideo=['slideshow','batch','waveform'].includes(e);return `${heading(s.group.toUpperCase()+' STUDIO',esc(s.title),esc(s.description))}${!local?`<div class="notice">Bạn đang dùng bản xem thử: có thể soạn, lưu và xuất dự án JSON. Dựng MP4 và gọi AI cần chạy bản Python trên máy.</div>`:''}${e==='external'?`<div class="notice">Studio này hiện lưu hồ sơ và tài nguyên. Tạo chuyển động môi chưa được triển khai; không có tác vụ AI nào được gửi đi.</div>`:''}${s.id==='product'?projectCampaignPanel(draft):''}${e==='slideshow'?pipelinePanel():''}<div class="editor-layout"><div><form id="studio-form" data-studio="${s.id}" data-project="${draft.id}" class="panel"><h3>${icon(s.icon)} Thiết lập ${esc(s.title.toLowerCase())}</h3><div class="form-grid">${s.fields.map((f,i)=>field(f,draft.fields[f]||'',`f${i}`,/Nội dung|Ý tưởng|Mô tả|nổi bật|Lời|Danh sách|Ngoại hình|Tính cách|Phụ đề/.test(f)?'textarea':/giây/.test(f)?'number':/Link|URL/.test(f)?'url':'text',i===0||/Nội dung|Ý tưởng|Mô tả|nổi bật|Lời|Danh sách|Phụ đề/.test(f))).join('')}${isVideo?`<label class="field"><span>Khung hình</span><select name="ratio">${['9:16','16:9','1:1'].map(x=>`<option ${draft.ratio===x?'selected':''}>${x}</option>`).join('')}</select></label>${voicePicker('Giọng đọc khi dựng video',draft.voice,'Không dùng giọng AI')}`:''}${['slideshow','profile','image'].includes(e)?`<label class="field full"><span>Ảnh ${e==='profile'?'tham chiếu':'chính'} (tùy chọn)</span><select name="image_id">${assetOptions('image',draft.image_id)}</select></label>`:''}${['waveform','audio','dub','slideshow'].includes(e)?`<label class="field full"><span>${e==='slideshow'?'Âm thanh nền / lời thu sẵn (tùy chọn)':'Âm thanh đầu vào'}</span><select name="audio_id">${assetOptions('audio',draft.audio_id)}</select></label>`:''}${['dub','trim'].includes(e)?`<label class="field full"><span>Video đầu vào</span><select name="video_id">${assetOptions('video',draft.video_id)}</select></label>`:''}${e==='tts'?`${voicePicker('Giọng xuất file',draft.voice,null)}`:''}${e==='image'?`<label class="field full"><span>Phong cách hình ảnh</span><select name="style">${['Ảnh sản phẩm','Điện ảnh','Minh họa','Tối giản'].map(x=>`<option ${draft.style===x?'selected':''}>${x}</option>`).join('')}</select></label>`:''}${e==='style'?field('Màu nhấn',draft.accent,'accent','color')+field('Tên thương hiệu',draft.brand,'brand'):''}</div><div class="buttons">${button(icon('upload')+' Tải tài nguyên','upload','small','type="button"')}${button('Lưu bản nháp','save','small','type="button"')}${button(icon('download')+' Xuất JSON','export-current','small','type="button"')}</div>${isVideo?`<div class="help-note">Ảnh và âm thanh được chọn từ tài nguyên bạn tải lên. Nếu không có ảnh, video dùng thẻ chữ. Dùng Extension Shopee trong Cài đặt để chọn và nhập nhiều ảnh sản phẩm.</div>`:''}</form>${['slideshow','batch'].includes(e)?`<section class="panel" style="margin-top:20px"><div class="section-header" style="margin-top:0"><h3 style="margin:0">Kịch bản & cảnh quay</h3></div><div class="buttons" style="margin-bottom:18px">${local&&s.id==='product'?button('18 mẫu bán hàng · MCP','mcp-sales','primary'):''}${button('Soạn theo mẫu','script','small')}${button('Viết bằng OpenAI','ai-script','small',local&&health.openai_text?'':'disabled title="Kết nối OpenAI trong Cài đặt để dùng"')}${!local||!health.openai_text?'<a class="btn small" href="#settings">Kết nối OpenAI</a>':''}${button('Brief cho ChatGPT','chatgpt-brief','small')}${button('Nhập kịch bản','paste-script','small')}${health.gemini_text?button('Gemini (tùy chọn)','gemini-script','small'):''}${button(icon('plus')+' Thêm cảnh','add-scene','small')}</div>${s.id==='workflow'?`<div class="workflow-strip" id="workflow-strip">${workflowNodes()}</div>`:''}<div id="scenes">${sceneCards()}</div></section>`:''}</div><aside class="panel"><div class="section-header" style="margin-top:0"><h3 style="margin:0">${['audio','tts','dub'].includes(e)?'Âm thanh của bạn':'Khung sáng tạo'}</h3></div><div class="preview-frame ${draft.ratio==='16:9'?'wide':draft.ratio==='1:1'?'square':''}" id="preview-frame"><span>${esc(draft.brand)}</span><strong id="preview-title">${esc(draft.title||s.title)}</strong></div>${['tts','waveform','dub'].includes(e)?button(icon('play')+' Nghe thử lời thoại','speak','small'):''}<div class="help-note">${engineHelp(e)}</div><div class="buttons">${button(icon(['profile','external','style','channel'].includes(e)?'check':'play')+' '+engineLabel(e),'run','primary','style="width:100%"')}</div>${e==='channel'?button('Mở lịch nội dung','calendar','small','style="width:100%;margin-top:10px"'):''}<p class="help-note">Lưu bản nháp trước khi chuyển studio.</p></aside></div>`;}
function engineHelp(e){return ({slideshow:'Dựng video từ ảnh/thẻ chữ và các cảnh đã duyệt. Chữ tiếng Việt được đưa trực tiếp vào video; kèm phụ đề SRT.',batch:'Mỗi dòng ý tưởng tạo một bản nháp riêng. Mở từng dự án để duyệt cảnh và dựng MP4.',waveform:'Chọn một file âm thanh để tạo video sóng âm. Bản hiện tại hỗ trợ visualizer dạng đường sóng.',audio:'Giảm nhiễu cơ bản và chuẩn hóa âm lượng bằng FFmpeg. Chưa có tách vocal bằng mô hình AI.',dub:'Ghép giọng thu sẵn thay âm thanh gốc. Video ngắn hơn audio sẽ kết thúc theo độ dài video.',trim:'Thời gian tính bằng giây. Đoạn kết phải lớn hơn đoạn bắt đầu và nằm trong video.',image:'Chọn Cài đặt → Gemini để nhập khóa và model tạo ảnh. Có thể phát sinh phí tại Google.',tts:'Chọn OmniVoice để xuất MP3 trên VPS khi model sẵn sàng. Nghe thử dùng giọng của trình duyệt.',external:'Lưu hồ sơ dự án. Chức năng tạo lip sync cần triển khai adapter riêng.',channel:'Lịch ở đây là kế hoạch đăng thủ công; chưa tự đăng lên mạng xã hội.',profile:'Ảnh và thông tin nhân vật được lưu thành một dự án, có thể mở lại hoặc xuất JSON.',style:'Lưu phong cách này làm mặc định cho các dự án mới.'})[e]||'Lưu cấu hình và nội dung của bạn.';}
function workflowNodes(){return (draft?.scenes||[]).map((s,i)=>`<div class="workflow-node"><small>CẢNH ${i+1} · ${s.duration}s</small><strong>${esc(s.title||'Cảnh mới')}</strong></div>`).join('');}
function sceneCards(){return draft.scenes.length?draft.scenes.map((s,i)=>`<div class="scene-card" data-scene="${i}"><div class="scene-head"><span>CẢNH ${String(i+1).padStart(2,'0')}</span><div class="buttons"><button class="btn small" data-move="${i}" data-dir="-1" aria-label="Đưa cảnh ${i+1} lên">↑</button><button class="btn small" data-move="${i}" data-dir="1" aria-label="Đưa cảnh ${i+1} xuống">↓</button><button class="btn small danger" data-remove-scene="${i}" aria-label="Xóa cảnh ${i+1}">×</button></div></div><input data-scene-field="title" aria-label="Tiêu đề cảnh ${i+1}" value="${esc(s.title)}" maxlength="90" style="margin-bottom:8px"><textarea data-scene-field="text" aria-label="Lời dẫn cảnh ${i+1}" maxlength="350">${esc(s.text)}</textarea><label>Ảnh của cảnh<select data-scene-field="image_id">${assetOptions('image',s.image_id)}</select></label><label>Thời lượng (giây)<input data-scene-field="duration" type="number" min="2" max="30" value="${s.duration}"></label></div>`).join(''):empty('Chưa có cảnh quay','Soạn theo mẫu, dùng OpenAI hoặc nhập JSON từ ChatGPT.');}
function syncDraft(){if(!draft)return; const s=catalog.find(x=>x.id===draft.studio), form=$('#studio-form');if(form&&form.dataset.project!==draft.id)return;if(form&&form.dataset.studio===draft.studio){const f=new FormData(form);s.fields.forEach((name,i)=>draft.fields[name]=String(f.get('f'+i)||'').trim());if(draft.studio==='music')for(const name of ['idea','music_mode','bpm','arrangement'])draft.fields[name]=String(f.get(name)||'').trim();for(const k of ['ratio','voice','image_id','audio_id','video_id','style','accent','brand'])if(f.has(k))draft[k]=f.get(k);draft.title=draft.fields[s.fields[0]]||s.title;} document.querySelectorAll('[data-scene]').forEach(el=>{const scene=draft.scenes[+el.dataset.scene];if(!scene)return;for(const k of ['title','text','duration','image_id']){const v=el.querySelector(`[data-scene-field="${k}"]`).value;scene[k]=k==='duration'?Math.max(2,Math.min(30,Number(v)||5)):v;}});draft.updated=new Date().toISOString();}
async function saveDraft(silent=false){
 syncDraft();if(!draft?.title)throw new Error('Hãy đặt tên dự án.');
 const source=structuredClone(draft),signature=draftSignature(source);
 const savedProject=local?await api('/projects','POST',source):source;
 let newerEdits=false;
 if(draft?.id===source.id){syncDraft();newerEdits=draftSignature(draft)!==signature;if(!newerEdits)draft=savedProject;else if('revision' in savedProject)draft.revision=savedProject.revision;}
 const i=projects.findIndex(project=>project.id===savedProject.id);
 if(i>=0)projects[i]=structuredClone(savedProject);else projects.unshift(structuredClone(savedProject));
 persist();sidebar();if(!silent)toast(newerEdits?'Đã lưu phiên bản khi bạn bấm. Các chỉnh sửa mới hơn vẫn cần lưu.':'Đã lưu '+savedProject.title+'.');return savedProject;
}
function makeScenes(p){const s=catalog.find(x=>x.id===p.studio);const body=Object.entries(p.fields).filter(([k])=>k!==s.fields[0]&&!/Link|URL|Giá/.test(k)).map(([,v])=>v).join('\n');const chunks=body.split(/\n\s*\n|\n|(?<=[.!?])\s+/).map(x=>x.trim()).filter(Boolean);const lines=(chunks.length?chunks:[p.title,'Thêm nội dung chi tiết cho cảnh này.','Tìm hiểu thêm thông tin trước khi lựa chọn.']).slice(0,12);return lines.map((text,i)=>({title:i===0?p.title:i===lines.length-1?'Khám phá thêm':`Góc nhìn ${i+1}`,text:text.slice(0,350),duration:Math.min(30,Math.max(5,Math.ceil(text.split(/\s+/).length/2.4)))}));}
function refreshScenes(){ $('#scenes').innerHTML=sceneCards();if($('#workflow-strip'))$('#workflow-strip').innerHTML=workflowNodes();}
function queue(){const names={queued:'Chờ xử lý',running:'Đang xử lý',done:'Hoàn tất',failed:'Cần kiểm tra',interrupted:'Bị gián đoạn'};return `${heading('PRODUCTION QUEUE','Hàng đợi xử lý','Theo dõi tiến độ, xem kết quả và tải tệp.')}<div class="buttons" style="margin-bottom:24px">${button('Cập nhật trạng thái','refresh','small')}</div>${jobs.length?`<div class="project-list">${jobs.map(j=>`<div class="project-row"><span class="studio-icon">${icon(j.status==='done'?'check':'film')}</span><div class="project-info"><h3>${esc(j.title)}</h3><small>${esc(j.message||'')}</small><div class="progress"><i style="width:${Number(j.progress)||0}%"></i></div></div><span class="status ${j.status}">${names[j.status]||esc(j.status)}</span><div class="buttons">${j.status==='done'?`<button class="btn small" data-result="${j.id}">Xem</button>${j.music_audio?`<a class="btn small" href="${esc(j.music_audio)}" download>MP3</a>`:''}${j.kind==='video'?sendFinishedVideo('local',j.id):''}<a class="btn small" href="/api/jobs/${j.id}/package" download>${icon('download')} ${j.engine==='translate'?'MP4 và phụ đề':'Gói đăng bài'}</a>`:['failed','interrupted'].includes(j.status)?`<button class="btn small" data-retry="${j.id}">Thử lại</button>`:''}</div></div>`).join('')}</div>`:empty('Chưa có tác vụ xử lý',local?'Bắt đầu dựng từ một studio để theo dõi tiến trình tại đây.':'Hàng đợi hoạt động khi chạy bản Python trên máy.')}`;}
function calendarPage(){const today=new Date(), monday=new Date(today);monday.setHours(0,0,0,0);monday.setDate(today.getDate()-((today.getDay()+6)%7));const days=Array.from({length:7},(_,i)=>new Date(+monday+i*86400000));return `${heading('CONTENT CALENDAR','Lịch nội dung','Lên kế hoạch đăng thủ công theo múi giờ máy của bạn. Lịch này không tự gửi bài đăng.')}<div class="buttons">${button(icon('plus')+' Thêm lịch đăng','add-schedule','primary')}${button(icon('download')+' Xuất lịch .ics','export-calendar')}${button('Quản lý kênh','channels')}</div><div class="schedule-grid">${days.map(d=>`<div class="day ${d.toDateString()===today.toDateString()?'today':''}"><label>${d.toLocaleDateString('vi-VN',{weekday:'short'})}</label><strong>${d.getDate()}</strong>${schedules.filter(s=>new Date(s.at).toDateString()===d.toDateString()).map(s=>`<button class="schedule-item" data-schedule="${s.id}">${new Date(s.at).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})} · ${esc(s.title)}</button>`).join('')}</div>`).join('')}</div><div class="section-header"><h2>Tất cả kế hoạch</h2></div>${schedules.length?`<div class="project-list">${[...schedules].sort((a,b)=>a.at.localeCompare(b.at)).map(s=>`<div class="project-row"><span class="studio-icon">${icon('calendar')}</span><div class="project-info"><h3>${esc(s.title)}</h3><small>${new Date(s.at).toLocaleString('vi-VN')} · ${esc(s.platform)}</small></div><span class="pill">Đăng thủ công</span><button class="btn small" data-schedule="${s.id}">Chi tiết</button></div>`).join('')}</div>`:empty('Lịch đang trống','Thêm dự kiến đăng cho video, podcast hoặc chiến dịch mới.')}`;}
function settings(){return `${heading('CRAFTBYTE STUDIO','Cài đặt','Quản lý kết nối AI và thiết lập cho dự án mới.')}${aiSettingsPanel()}<div class="settings-grid"><form id="settings-form" class="panel"><h3>Phong cách mặc định</h3>${field('Tên thương hiệu',prefs.brand,'brand')}${field('Màu nhấn của video',prefs.accent,'accent','color')}<label class="field"><span>Tỉ lệ video mới</span><select name="ratio">${['9:16','16:9','1:1'].map(r=>`<option ${prefs.ratio===r?'selected':''}>${r}</option>`).join('')}</select></label>${button('Lưu cài đặt','save-settings','primary','type="button"')}</form><div class="panel"><h3>Kiểm tra hệ thống</h3>${[['Chế độ chạy',local?'Backend Python':'Xem thử trên trình duyệt'],['FFmpeg',health.ffmpeg?'Sẵn sàng':'Cần bản Python + FFmpeg'],['Edge TTS',health.edge_tts?'Đã cài thư viện':'Chưa cài thư viện']].map(([t,v])=>`<div class="provider-row"><strong>${t}</strong><span class="pill">${v}</span></div>`).join('')}<div class="help-note">Các studio dùng chung cấu hình AI của máy chủ.</div></div></div>`;}
async function render(){if(startupUnavailable){showStartupUnavailable();return;}if(current==='accounts'){history.replaceState(null,'','#settings');current='settings';}if(current.startsWith('project/')){
  const id=current.slice(8);
  const saved=projects.find(item=>item.id===id);
  if(!saved){current='library';toast('Không tìm thấy dự án.');}
  else {draft=structuredClone(saved);current=draft.studio;}
}if(local)$('#mode-badge').textContent='Máy chủ đã kết nối';sidebar();
if(!webScope&&(current==='story'||current.startsWith('story/'))){
  $('#breadcrumb').textContent='Studio / Story Studio';
  setSidebarOpen(false);
  const host=document.createElement('section');
  host.className='stories';
  $('#main').replaceChildren(host);
  const mod=await import('./story/editor.mjs?v=vn3');
  if(host.isConnected)await mod.openEditor(host,current.split('/')[1],trackStories);
  return;
}
const s=catalog.find(x=>x.id===current);$('#breadcrumb').textContent=s?`Studio / ${s.title}`:({home:'Không gian sáng tạo',studios:'Khám phá studio',library:'Thư viện dự án',queue:'Hàng đợi xử lý',calendar:'Kế hoạch nội dung',settings:'Cài đặt',accounts:'Tài khoản & kết nối',guide:'Hướng dẫn','video-short':'Đăng video / Reels và Shorts','video-long':'Đăng video / Video dài',publish:'Đăng Facebook Page',campaigns:'Quy trình từ link sản phẩm'})[current]||'Không gian sáng tạo';$('#main').innerHTML=s?studioPage(s)+(draft?.studio===s.id && s.id!=='muse' ? projectSteps(draft) : '') :({home,studios,library,queue,calendar:calendarPage,settings,'video-short':videoPublicationPage,'video-long':videoPublicationPage,publish:publishPage,campaigns:campaignPage,guide}[current]||home)();if(studioHelp[current]){
  const header=$('#main .page-heading') || $('#main .hero');
  header?.insertAdjacentHTML('beforeend',button('Hướng dẫn chức năng này','page-help','small'));
}
setSidebarOpen(false);refreshPendingScripts();if(local&&current==='library')await loadProjectTrash();await updatePipeline();if(current==='video-short'||current==='video-long')await loadVideoHistory();else if(current==='campaigns')await loadCampaigns();else if($('#project-campaign'))await loadProjectCampaigns();}
function navigate(id){navigationRevision++;if(draft&&$('#studio-form'))syncDraft();if(location.hash==='#'+id){current=id;render().then(()=>$('#main').focus({preventScroll:true})).catch(error=>toast(error.message));}else location.hash=id;}
function download(name,text,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function modal(title,body){$('#modal-body').innerHTML=`<div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button" data-action="close-modal" aria-label="Đóng">×</button></div>${body}`;if(!$('#modal').open)$('#modal').showModal();}
async function upload(){
 if(!local){modal('Tài nguyên trên bản chạy máy',`<p class="muted">Bản xem thử lưu nội dung và kịch bản. Để tải media và dựng video, hãy chạy <code>start.bat</code> trong mã nguồn trên máy của bạn.</p>${button('Đã hiểu','close-modal','primary')}`);return;}
 if(document.getElementById('studio-asset-upload'))return;
 const input=document.createElement('input');
 input.id='studio-asset-upload';input.type='file';input.hidden=true;input.setAttribute('aria-label','Tải tài nguyên');
 input.accept='image/jpeg,.jfif,image/png,image/webp,audio/mpeg,audio/wav,audio/mp4,video/mp4,video/webm';
 const cleanup=()=>{input.onchange=null;input.oncancel=null;input.remove();};
 input.oncancel=cleanup;
 input.onchange=async()=>{
  try{
   const f=input.files[0];if(!f)return;
   if(f.size>100*1048576)throw new Error('Giới hạn mỗi file là 100 MB.');
   toast('Đang tải tài nguyên…');
   const body=new FormData();body.append('file',f);
   await api('/assets','POST',body);assets=await api('/assets');
   if(draft)syncDraft();render();toast('Đã tải tài nguyên. Chọn file trong biểu mẫu dự án.');
  }catch(e){toast(e.message);}finally{cleanup();}
 };
 document.body.appendChild(input);
 try{input.click();}catch(e){cleanup();toast(e.message);}
}
function requireLocal(){if(local)return true;modal('Chạy studio trên máy',`<p class="muted">Tác vụ này cần backend Python và FFmpeg. Bạn vẫn có thể lưu, chỉnh kịch bản và xuất JSON tại bản xem thử này.</p><div class="buttons">${button('Xem hướng dẫn','guide','primary')}${button('Đóng','close-modal')}</div>`);return false;}
async function run(){syncDraft();const s=catalog.find(x=>x.id===draft.studio);if(s.engine==='batch'){const lines=(draft.fields['Danh sách ý tưởng']||'').split('\n').map(x=>x.trim()).filter(Boolean);if(!lines.length)throw new Error('Nhập ít nhất một dòng ý tưởng.');if(lines.length>30)throw new Error('Tối đa 30 dự án mỗi lần.');const input=structuredClone(await saveDraft(true));for(const line of lines){draft=makeDraft('editor');draft.root_id=projectRoot(input);draft.title=line.slice(0,120);draft.fields={'Tên dự án':draft.title,'Nội dung':line};draft.scenes=makeScenes(draft);draft.ratio=input.ratio;if(local)draft=await api('/projects','POST',draft);projects.unshift(structuredClone(draft));}persist();draft=null;navigate('library');toast(`Đã tạo ${lines.length} dự án nháp.`);return;}
if(['planning','profile','external','channel','style'].includes(s.engine)){const project=await saveDraft();if(s.engine==='style'){prefs={...prefs,brand:project.brand,accent:project.accent,ratio:project.ratio};persist();toast('Đã lưu phong cách cho dự án mới.');}return;}if(!requireLocal())return;const project=await saveDraft(true);await api('/jobs','POST',{project_id:project.id});await reloadData();navigate('queue');toast('Đã thêm vào hàng đợi.');}
async function reloadData(){if(!local)return;[projects,jobs,assets,schedules]=await Promise.all([api('/projects'),api('/jobs'),api('/assets'),api('/schedules')]);await refreshIntegrations();}
function addSchedule(){modal('Thêm kế hoạch đăng',`<form id="schedule-form">${field('Tên nội dung','','title')}${field('Thời gian (múi giờ máy)','','at','datetime-local')}<label class="field"><span>Nền tảng</span><select name="platform"><option>YouTube</option><option>TikTok</option><option>Facebook</option><option>Instagram</option></select></label><label class="field"><span>Dự án</span><select name="project_id"><option value="">Chưa chọn</option>${projects.map(p=>`<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select></label>${button('Lưu kế hoạch','save-schedule','primary','type="button"')}</form>`);}
const actions={
 'trash-project':control=>changeTrash(control,false),
 'restore-project':control=>changeTrash(control,true),
 'archive-asset':control=>setAssetArchived(control,true),
 'restore-asset':control=>setAssetArchived(control,false),
 new:()=>startNewProject('product'),explore:()=>navigate('studios'),guide:()=>{$('#modal').close();navigate('guide');},channels:()=>navigate('channels'),calendar:()=>navigate('calendar'),upload,
 save:()=>saveDraft(),run, 'close-modal':()=>$('#modal').close(),
 'export-current':()=>{syncDraft();download('craftbyte-project.json',JSON.stringify({format:'craftbyte-project-v1',project:draft},null,2));},
 script:()=>{syncDraft();applyScenes(makeScenes(draft));toast('Đã soạn kịch bản theo mẫu. Hãy kiểm tra và chỉnh nội dung.');},
 'ai-script':()=>requestProjectScript('openai'),
 'add-scene':()=>{syncDraft();if(draft.scenes.length>=20)throw new Error('Tối đa 20 cảnh.');draft.scenes.push({title:'Cảnh mới',text:'',duration:5});refreshScenes();},
 'save-settings':()=>{const f=new FormData($('#settings-form'));prefs={...prefs,brand:String(f.get('brand')).slice(0,60),accent:f.get('accent'),ratio:f.get('ratio')};persist();toast('Đã lưu cài đặt.');},
 refresh:async()=>{await reloadData();render();toast('Đã cập nhật.');},
 speak:()=>{syncDraft();if(!('speechSynthesis'in window))throw new Error('Trình duyệt này không hỗ trợ nghe thử.');const text=draft.fields['Lời thoại']||draft.fields['Nội dung mô tả']||draft.title;if(!text)throw new Error('Hãy nhập lời thoại trước.');speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='vi-VN';speechSynthesis.speak(u);toast('Nghe thử bằng giọng của trình duyệt; không phải file TTS xuất ra.');},
 import:importProjectFile,
 'add-schedule':addSchedule,
 'save-schedule':async()=>{const f=new FormData($('#schedule-form'));if(!f.get('title')||!f.get('at'))throw new Error('Nhập tên nội dung và thời gian.');const item={id:uid(),title:String(f.get('title')).slice(0,150),at:new Date(f.get('at')).toISOString(),platform:f.get('platform'),project_id:f.get('project_id')};if(local)await api('/schedules','POST',item);schedules.push(item);persist();$('#modal').close();render();toast('Đã lưu lịch đăng thủ công.');},
 'export-calendar':()=>{const clean=t=>String(t).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');const stamp=d=>new Date(d).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z/,'Z');const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//craftbyte//Studio//VI',...schedules.flatMap(s=>['BEGIN:VEVENT',`UID:${s.id}@craftbyte.local`,`DTSTAMP:${stamp(new Date())}`,`DTSTART:${stamp(s.at)}`,`DTEND:${stamp(new Date(s.at).getTime()+1800000)}`,`SUMMARY:${clean(s.title)}`,`DESCRIPTION:${clean('Đăng thủ công trên '+s.platform)}`,'END:VEVENT']),'END:VCALENDAR'];download('craftbyte-calendar.ics',lines.join('\r\n')+'\r\n','text/calendar');}
};
document.addEventListener('click',async event=>{const b=event.target.closest('button,a');if(!b)return;try{if(b.dataset.nav){navigate(b.dataset.nav);return;}if(b.dataset.action){event.preventDefault();const action=actions[b.dataset.action];if(action)await runButtonAction(b,()=>action(b));return;}if(b.dataset.filter){filter=b.dataset.filter;render();return;}if(b.dataset.edit){if(local&&!projects.some(p=>p.id===b.dataset.edit))await reloadData();navigate('project/'+b.dataset.edit);return;}if(b.dataset.export){download('craftbyte-project.json',JSON.stringify({format:'craftbyte-project-v1',project:projects.find(p=>p.id===b.dataset.export)},null,2));return;}if(b.dataset.template){const id=b.dataset.template;draft=makeDraft(id);const s=catalog.find(x=>x.id===id);draft.fields[s.fields[0]]=({product:'Sản phẩm yêu thích của bạn',dharma:'Một phút bình yên',podcast:'Chuyện chưa kể'})[id];draft.title=draft.fields[s.fields[0]];if(id==='product')draft.fields['Điểm nổi bật']='Điều gì làm sản phẩm này khác biệt?\nĐiền thông số và công dụng đã kiểm chứng.\nXem thông tin sản phẩm tại liên kết của bạn.';if(id==='dharma')draft.fields['Nội dung']='Dừng lại một chút, hít thở thật chậm.\nChú ý đến những điều giản dị quanh bạn.\nDành một phút cho sự bình yên của chính mình.';if(id==='podcast')draft.ratio='16:9';else draft.scenes=makeScenes(draft);current=id;location.hash=id;render();return;}if(b.dataset.move!==undefined){syncDraft();const i=+b.dataset.move,j=i+Number(b.dataset.dir);if(j>=0&&j<draft.scenes.length)[draft.scenes[i],draft.scenes[j]]=[draft.scenes[j],draft.scenes[i]];refreshScenes();return;}if(b.dataset.removeScene!==undefined){syncDraft();draft.scenes.splice(+b.dataset.removeScene,1);refreshScenes();return;}if(b.dataset.result){const j=jobs.find(x=>x.id===b.dataset.result);modal(j.title,`${j.kind==='image'?`<img src="${esc(j.output)}" alt="Ảnh đã tạo">`:j.kind==='audio'?`<audio controls src="${esc(j.output)}" style="width:100%"></audio>`:`<video controls src="${esc(j.output)}"></video>`}<div class="buttons" style="margin-top:18px"><a class="btn primary" href="${esc(j.output)}" download>Tải thành phẩm</a><a class="btn" href="/api/jobs/${j.id}/package" download>${j.engine==='translate'?'MP4 và phụ đề':'Gói đăng bài'}</a></div>`);return;}if(b.dataset.retry){const j=jobs.find(x=>x.id===b.dataset.retry);await api('/jobs','POST',{project_id:j.project_id});await reloadData();render();return;}if(b.dataset.schedule){const s=schedules.find(x=>x.id===b.dataset.schedule);modal('Kế hoạch đăng',`<h3>${esc(s.title)}</h3><p>${new Date(s.at).toLocaleString('vi-VN')} · ${esc(s.platform)}</p><p class="muted">Đăng thủ công. Không có bài đăng nào được gửi tự động.</p>${s.project_id&&projects.some(p=>p.id===s.project_id)?`<button class="btn" data-edit="${s.project_id}" onclick="document.querySelector('#modal').close()">Mở dự án</button>`:''}`);}}catch(e){toast(e.message||'Có lỗi xảy ra.');}});
document.addEventListener('input',event=>{if(event.target.id==='studio-search'){query=event.target.value;$('#studio-results').innerHTML=filteredStudios();}if(event.target.id==='project-search')displayProjects(event.target.value);if(event.target.closest('#studio-form')){syncDraft();const title=$('#preview-title'),p=$('#preview-frame');if(title)title.textContent=draft.title;p?.classList.toggle('wide',draft.ratio==='16:9');p?.classList.toggle('square',draft.ratio==='1:1');}});
document.addEventListener('submit',e=>e.preventDefault());
const mobileNavigation=window.matchMedia('(max-width:640px)');
function setSidebarOpen(open,restoreFocus=false){
 const visible=mobileNavigation.matches&&open;
 $('#sidebar').classList.toggle('open',visible);$('#sidebar').inert=mobileNavigation.matches&&!visible;
 $('#menu-button').setAttribute('aria-expanded',String(visible));
 const backdrop=$('#nav-backdrop');if(backdrop)backdrop.hidden=!visible;
 document.body.classList.toggle('nav-open',visible);
 if(visible)$('#sidebar').querySelector('a,button')?.focus();else if(restoreFocus)$('#menu-button').focus();
}
$('#menu-button').onclick=()=>setSidebarOpen(!$('#sidebar').classList.contains('open'));
$('#nav-backdrop').onclick=()=>setSidebarOpen(false,true);
$('#skip-content').onclick=event=>{event.preventDefault();$('#main').focus();};
mobileNavigation.addEventListener('change',()=>setSidebarOpen(false));
document.addEventListener('keydown',event=>{
 if(!mobileNavigation.matches||!$('#sidebar').classList.contains('open'))return;
 if(event.key==='Escape'){event.preventDefault();setSidebarOpen(false,true);return;}
 if(event.key!=='Tab')return;
 const items=[...$('#sidebar').querySelectorAll('a[href],button:not([disabled])')];const first=items[0],last=items.at(-1);
 if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
 else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
});
actions['close-nav']=()=>setSidebarOpen(false,true);
$('#theme-button').onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('craftbyte-theme',t);}catch{}};
window.addEventListener('hashchange',()=>{navigationRevision++;current=location.hash.slice(1)||'home';render().then(()=>$('#main').focus({preventScroll:true})).catch(error=>toast(error.message));window.scrollTo(0,0);});
async function boot(){
 clearInterval(timer);startupUnavailable=false;startupError='';
 backendExpected=!(!['127.0.0.1','localhost','[::1]'].includes(location.hostname)&&!window.CRAFTBYTE_LOCAL);
 $('#mode-badge').textContent=backendExpected?'Đang kết nối máy chủ':'Đang mở Studio';
 try{
  const catalogResponse=await fetch('catalog.json',{cache:'no-cache'});
  if(!catalogResponse.ok)throw new Error('Không tải được danh mục Studio (HTTP '+catalogResponse.status+').');
  catalog=await catalogResponse.json();
  if(backendExpected){
   let response;
   try{response=await fetch('/api/health',{signal:AbortSignal.timeout(8000),cache:'no-store'});}
   catch{throw new Error('Máy chủ chưa phản hồi. Kiểm tra kết nối và thử lại sau ít giây.');}
   if(!response.ok)throw new Error('Máy chủ trả HTTP '+response.status+'. Kiểm tra phiên đăng nhập Studio và thử kết nối lại.');
   if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('Chưa nhận được phản hồi dữ liệu của Studio. Kiểm tra phiên đăng nhập rồi thử lại.');
   health=await response.json();
   if(health.app!=='craftbyte-studio')throw new Error('Phản hồi không phải máy chủ Studio. Kiểm tra địa chỉ đang mở.');
   local=true;await Promise.all([reloadData(),api('/story/drafts').then(trackStories).catch(()=>{})]);
  }else{
   local=false;projects=Array.isArray(saved.projects)?saved.projects:[];schedules=Array.isArray(saved.schedules)?saved.schedules:[];
  }
  $('#mode-badge').textContent=local?'Máy chủ đã kết nối':webScope?'STUDIO WEB':'BẢN XEM THỬ';
  try{document.documentElement.dataset.theme=localStorage.getItem('craftbyte-theme')||'dark';}catch{}
  current=location.hash.slice(1)||'home';await render();
  timer=setInterval(async()=>{if(local&&current==='queue'){try{jobs=await api('/jobs');await render();}catch(error){toast(error.message);}}},3500);
 }catch(error){startupUnavailable=true;startupError=error.message||'Không thể mở Studio lúc này.';showStartupUnavailable();}
}
actions['retry-connection']=()=>boot();
actions['view-script-result']=buttonEl=>{
 const id=buttonEl.dataset.scriptResult,result=pendingScriptResults.get(id);if(!result)throw new Error('Kết quả này không còn trong bộ nhớ.');
 const same=draft?.id===result.project_id&&Boolean($('#scenes'));
 modal('Kịch bản · '+result.title,`<p>Kết quả chưa thay thế nội dung của dự án. Xem lời dẫn trước khi áp dụng. Kết quả chờ xem được giữ trong tab hiện tại; sao chép JSON để lưu riêng.</p><textarea rows="12" readonly aria-label="Kịch bản JSON">${esc(JSON.stringify({scenes:result.scenes},null,2))}</textarea><div class="buttons">${button('Sao chép JSON','copy-script-result','small',`data-script-result="${id}"`)}${same?button('Thay cảnh bằng kịch bản này','apply-script-result','primary',`data-script-result="${id}"`):button('Mở đúng dự án','open-script-project','primary',`data-script-result="${id}"`)}</div>`);
};
actions['copy-script-result']=async buttonEl=>{const result=pendingScriptResults.get(buttonEl.dataset.scriptResult);if(!result)throw new Error('Không tìm thấy kết quả.');await navigator.clipboard.writeText(JSON.stringify({scenes:result.scenes},null,2));toast('Đã sao chép kịch bản JSON.');};
actions['open-script-project']=async buttonEl=>{
 const result=pendingScriptResults.get(buttonEl.dataset.scriptResult);if(!result)throw new Error('Không tìm thấy kết quả.');
 if(draft&&$('#studio-form'))await saveDraft(true);
 $('#modal').close();navigate('project/'+result.project_id);
};
actions['apply-script-result']=buttonEl=>{
 const id=buttonEl.dataset.scriptResult,result=pendingScriptResults.get(id);
 if(!result||draft?.id!==result.project_id||!$('#scenes'))throw new Error('Mở đúng dự án của kịch bản trước khi áp dụng.');
 syncDraft();applyScenes(result.scenes);pendingScriptResults.delete(id);$('#modal').close();refreshPendingScripts();toast('Đã áp dụng các cảnh. Hãy kiểm tra và lưu bản nháp.');
};
window.addEventListener('DOMContentLoaded',()=>boot());
