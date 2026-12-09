const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

function setup(sourceStudio='flow') {
  const original = {
    id: crypto.randomUUID(), studio: sourceStudio, title: 'Sản phẩm đã duyệt', revision:'a'.repeat(64),
    root_id: crypto.randomUUID(), brand: 'bapblustore', accent: '#f4c85f',
    style: 'Ảnh sản phẩm', ratio: '9:16', voice: 'none', image_id:'product-photo', audio_id:'recorded-audio', video_id: 'returned-mp4',
    fields: {'Link affiliate': 'https://s.shopee.vn/original',
      'Link sản phẩm': 'https://shopee.vn/product/10/20', 'URL nguồn': 'https://shopee.vn/product/10/20'},
    product_data: {shop_id: '10', item_id: '20', images: ['image-a']},
    scenes: [{title: 'Cảnh', text: 'Lời đã duyệt', duration: 8, image_id:'product-photo'}]
  };
  const saved = [];
  const ctx = {
    console, structuredClone, crypto, local: true, draft: original, navigationRevision: 0,
    draftSignature: p => {const {updated,revision,...content}=p;return JSON.stringify(content);},
    syncDraft() {}, toast(message) {ctx.message=message;},
    projects: [structuredClone(original)], assets: [{id: 'returned-mp4', kind: 'video', duration: 8},
      {id:'product-photo',kind:'image'}, {id:'recorded-audio',kind:'audio'}],
    catalog: [
      {id: 'clip', engine: 'trim', fields: ['Tên video', 'Bắt đầu (giây)', 'Kết thúc (giây)']},
      {id: 'flow', engine: 'planning', fields: ['Tên kịch bản', 'Ý tưởng']},
      {id: 'muse', title:'Muse', engine:'planning', fields:['Tên ý tưởng','Prompt Muse','Lời thoại','Bối cảnh đời thường','URL dự án Muse','Ghi chú lần thử']},
      {id: 'other-plan', engine: 'planning', fields: ['Tên']},
    ],
    jobs: [], integrationState: {muse_jobs: []}, actions: {}, esc: String,
    button: () => '', $: () => null, persist() {}, navigate(value) {ctx.route = value;},
    saveDraft: async () => original,
    makeDraft: studio => ({id: crypto.randomUUID(), studio, fields: {}, scenes: []}),
    api: async (url, method, body) => {
      assert.equal(url, '/projects');
      assert.equal(method, 'POST');
      saved.push(structuredClone(body));
      return structuredClone(body);
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/linked.js'), 'utf8'), ctx);
  return {ctx, original, saved};
}

(async () => {
  {
    const {ctx, original, saved} = setup();
    await ctx.openLinkedStep('clip', '');
    const next = saved[0];
    assert.equal(next.root_id, original.root_id);
    assert.equal(next.video_id, 'returned-mp4');
    assert.equal(next.style, original.style);
    assert.equal(next.fields['Kết thúc (giây)'], '8');
    for (const key of ['Link affiliate', 'Link sản phẩm', 'URL nguồn'])
      assert.equal(next.fields[key], original.fields[key]);
    assert.deepEqual(next.product_data, original.product_data);
    ctx.draft.product_data.images.push('changed-in-child');
    assert.deepEqual(original.product_data.images, ['image-a']);
    assert.equal(ctx.projects.find(p => p.id === original.id).studio, 'flow');
  }
  {
    const {ctx, original, saved} = setup('product');
    Object.assign(original.fields, {'Prompt Muse':'Chuyển động chậm, giữ đúng ảnh tham chiếu.',
      'Lời thoại':'Lời đã duyệt.', 'Bối cảnh đời thường':'Bàn bếp',
      'Ý tưởng hình ảnh':'Nội dung Muse cũ cần giữ.', 'Điểm nổi bật':'Trường riêng của studio nguồn'});
    await ctx.openLinkedStep('muse', '');
    assert.equal(saved.length,1,'handoff must save a child project without contacting a provider');
    const next=saved[0];
    assert.equal(next.studio,'muse','Muse web work must use a real Muse draft, never images');
    assert.notEqual(next.id,original.id);
    assert.equal(next.root_id,original.root_id);
    assert.equal(next.fields['Tên ý tưởng'],original.title);
    for(const key of ['Prompt Muse','Lời thoại','Bối cảnh đời thường','Ý tưởng hình ảnh','Link affiliate','Link sản phẩm','URL nguồn'])
      assert.equal(next.fields[key],original.fields[key]);
    assert.equal(next.fields['Điểm nổi bật'],undefined,'only matching schema/legacy/reference fields should be copied');
    for(const key of ['image_id','brand','accent','style','ratio'])
      assert.equal(next[key],original[key]);
    assert.equal(next.video_id,'');
    assert.equal(next.audio_id,'');
    assert.equal(next.voice,'none');
    assert.deepEqual(next.product_data,original.product_data);
    assert.deepEqual(next.scenes,original.scenes);
    assert.equal('revision' in next,false,'a new child must not inherit the source revision');
    assert.equal(ctx.route,'project/'+next.id);
    assert.equal(ctx.projects.find(project=>project.id===original.id).studio,'product');
    ctx.draft.product_data.images.push('child-only');
    assert.deepEqual(original.product_data.images,['image-a']);
  }
  {
    const {ctx, original, saved} = setup('product');
    ctx.jobs.push({id:'image-job',kind:'image',status:'done'});
    const calls=[];
    ctx.api=async (url,method,body)=>{
      calls.push({url,method});
      assert.equal(method,'POST');
      if(url==='/linked-assets/jobs/image-job')return {id:'finished-image',kind:'image'};
      assert.equal(url,'/projects','handoff must not invoke any provider or render endpoint');
      saved.push(structuredClone(body));return structuredClone(body);
    };
    await ctx.openLinkedStep('muse','jobs/image-job');
    assert.deepEqual(calls.map(call=>call.url),['/linked-assets/jobs/image-job','/projects']);
    assert.equal(saved[0].studio,'muse');
    assert.equal(saved[0].image_id,'finished-image');
    assert.equal(saved[0].video_id,'','a source video must not appear as a returned Muse result');
    assert.equal(saved[0].audio_id,'');
    assert.equal(saved[0].fields['Link affiliate'],original.fields['Link affiliate']);
    assert.equal(ctx.route,'project/'+saved[0].id);
  }
  {
    const {ctx,original,saved}=setup('flow');
    original.voice='vi-VN-HoaiMyNeural';
    ctx.projects[0]=structuredClone(original);
    const before=structuredClone(original);
    await ctx.openLinkedStep('muse','');
    assert.equal(saved[0].video_id,'','Flow MP4 must not be relabeled as a Muse result');
    assert.equal(saved[0].audio_id,'','Muse creates native audio independently of the source recording');
    assert.equal(saved[0].voice,'none');
    assert.equal(saved[0].root_id,original.root_id);
    assert.equal(saved[0].image_id,original.image_id);
    assert.deepEqual(saved[0].scenes,original.scenes);
    assert.deepEqual(saved[0].product_data,original.product_data);
    assert.equal(saved[0].fields['Link affiliate'],original.fields['Link affiliate']);
    assert.deepEqual(original,before,'source media and selected voice must remain intact');
    assert.deepEqual(ctx.projects.find(project=>project.id===original.id),before);
  }
  {
    const {ctx,saved}=setup('product');
    ctx.jobs.push({id:'video-job',kind:'video',status:'done'});
    await assert.rejects(ctx.openLinkedStep('muse','jobs/video-job'),/không nhận loại thành phẩm/);
    assert.equal(saved.length,0,'Muse output selection accepts images only');
  }
  {
    const {ctx, saved} = setup();
    ctx.jobs.push({id: 'image-job', kind: 'image', status: 'done'});
    await assert.rejects(ctx.openLinkedStep('clip', 'jobs/image-job'), /không nhận loại thành phẩm/);
    assert.equal(saved.length, 0);
  }
  {
    const {ctx, saved} = setup();
    ctx.jobs.push({id: 'video-job', kind: 'video', status: 'done'});
    await assert.rejects(ctx.openLinkedStep('other-plan', 'jobs/video-job'), /không nhận loại thành phẩm/);
    assert.equal(saved.length, 0);
  }
  for (const target of ['clip','muse']) for (const change of ['navigate','edit']) {
    const {ctx, original} = setup(target==='muse'?'product':'flow');
    let release, child;
    ctx.api=async (url, method, body) => {
      child=structuredClone(body);
      return await new Promise(resolve=>{release=()=>resolve(child);});
    };
    const pending=ctx.openLinkedStep(target,'');
    await new Promise(resolve=>setImmediate(resolve));
    if(change==='navigate'){
      ctx.navigationRevision++;
      ctx.draft={...structuredClone(original),id:crypto.randomUUID(),title:'Dự án khác đang chỉnh'};
    }else ctx.draft.fields['Ghi chú mới']='Nội dung vừa nhập sau khi bấm';
    const active=structuredClone(ctx.draft);
    release();await pending;
    assert.deepEqual(ctx.draft,active);
    assert.equal(ctx.route,undefined);
    assert.ok(ctx.projects.some(p=>p.id===child.id));
    assert.match(ctx.message,/Dự án của tôi/);
  }
  {
    const {ctx,original,saved}=setup('product');
    const initial=structuredClone(original);
    let finishSourceSave;
    ctx.saveDraft=()=>new Promise(resolve=>{finishSourceSave=()=>resolve(initial);});
    const pending=ctx.openLinkedStep('muse','');
    original.fields['Ghi chú mới']='Edit while the source save is pending';
    finishSourceSave();await pending;
    assert.equal(ctx.draft,original);
    assert.equal(ctx.route,undefined);
    assert.equal(saved[0].studio,'muse');
    assert(ctx.projects.some(project=>project.id===saved[0].id));
  }
  console.log('PASS linked Flow-to-trim and real Muse child drafts, media/affiliate provenance, input boundaries and async guards.');
})().catch(error => {console.error(error); process.exitCode = 1;});
