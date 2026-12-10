'use strict';
const $=id=>document.getElementById(id);
let me,busy=false,jobs=[];
const say=t=>{$('music-status').textContent=t;};
async function api(path,data){
 const options={credentials:'same-origin',cache:'no-store'};
 if(data!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json','X-Craftbyte-Web':'1','X-Studio-User':me.id},body:JSON.stringify(data)});
 const r=await fetch('/web-api/'+path,options);
 if(r.redirected||!r.headers.get('content-type')?.includes('application/json'))throw Error('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.');
 const v=await r.json();if(!r.ok)throw Error(v.error||'Không hoàn tất yêu cầu.');return v;
}
const labels={queued:'Đang xếp hàng',running:'Đang tạo nhạc',succeeded:'Đã hoàn tất',failed:'Tạo nhạc thất bại'};
function render(){
 const host=$('music-jobs');host.replaceChildren();
 if(!jobs.length){host.innerHTML='<p class="muted">Chưa có bài nhạc. Hãy tạo bản đầu tiên.</p>';return;}
 for(const j of jobs){
  const card=document.createElement('article');card.className='music-job';
  const h=document.createElement('h3');h.textContent=j.title;card.append(h);
  const p=document.createElement('p');p.className='pill';p.textContent=labels[j.status]||j.status;card.append(p);
  const meta=document.createElement('small');meta.textContent=[j.language.toUpperCase(),j.duration+' giây',new Date(j.created_at).toLocaleString('vi-VN')].join(' · ');card.append(meta);
  if(j.error){const e=document.createElement('p');e.textContent=j.error;card.append(e);}
  if(j.audio_ready){const audio=document.createElement('audio');audio.controls=true;audio.preload='none';audio.src='/web-api/music/audio/'+encodeURIComponent(j.id);card.append(audio);
   const a=document.createElement('a');a.className='btn small';a.href=audio.src;a.download='nhac-ai-'+j.id+'.mp3';a.textContent='Tải audio';card.append(a);}
  host.append(card);
 }
}
async function refresh(){
 jobs=await api('music/jobs');render();
 const pending=jobs.filter(j=>['queued','running'].includes(j.status));
 if(pending.length){await Promise.all(pending.map(async j=>{try{await api('music/jobs/'+encodeURIComponent(j.id));}catch(e){say(e.message);}}));jobs=await api('music/jobs');render();}
 if(jobs.some(j=>['queued','running'].includes(j.status)))setTimeout(()=>refresh().catch(e=>say(e.message)),5000);
}
$('music-form').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;
 const f=new FormData(e.currentTarget),instrumental=f.get('instrumental')==='on';
 const data={title:f.get('title'),language:f.get('language'),duration:Number(f.get('duration')),tags:f.get('tags'),lyrics:f.get('lyrics'),instrumental};
 if(!instrumental&&!String(data.lyrics||'').trim()){say('Nhập lyrics hoặc chọn nhạc không lời.');return;}
 busy=true;$('generate').disabled=true;say('Đang gửi yêu cầu đến ACE-Step Cloud...');
 try{const j=await api('music/jobs',data);say('Đã gửi tác vụ. Mã: '+j.id);e.currentTarget.reset();e.currentTarget.elements.tags.value='Vietnamese pop ballad, emotional, cinematic, memorable chorus';await refresh();}
 catch(err){say(err.message);}
 finally{busy=false;$('generate').disabled=false;}
});
$('refresh').addEventListener('click',()=>refresh().catch(e=>say(e.message)));
(async()=>{me=await api('me');$('who').textContent=me.email||'Đã đăng nhập';await refresh();})().catch(e=>say(e.message));
