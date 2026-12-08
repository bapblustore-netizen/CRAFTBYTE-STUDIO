const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');

function setup() {
  const original = {
    id: crypto.randomUUID(), studio: 'flow', title: 'Sản phẩm đã duyệt',
    root_id: crypto.randomUUID(), brand: 'bapblustore', accent: '#f4c85f',
    style: 'Ảnh sản phẩm', ratio: '9:16', voice: 'none', video_id: 'returned-mp4',
    fields: {'Link affiliate': 'https://s.shopee.vn/original',
      'Link sản phẩm': 'https://shopee.vn/product/10/20', 'URL nguồn': 'https://shopee.vn/product/10/20'},
    product_data: {shop_id: '10', item_id: '20', images: ['image-a']},
    scenes: [{title: 'Cảnh', text: 'Lời đã duyệt', duration: 8}]
  };
  const saved = [];
  const ctx = {
    console, structuredClone, crypto, local: true, draft: original, navigationRevision: 0,
    draftSignature: p => {const {updated,...content}=p;return JSON.stringify(content);},
    syncDraft() {}, toast(message) {ctx.message=message;},
    projects: [structuredClone(original)], assets: [{id: 'returned-mp4', kind: 'video', duration: 8}],
    catalog: [
      {id: 'clip', engine: 'trim', fields: ['Tên video', 'Bắt đầu (giây)', 'Kết thúc (giây)']},
      {id: 'flow', engine: 'planning', fields: ['Tên kịch bản', 'Ý tưởng']},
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
  for (const change of ['navigate','edit']) {
    const {ctx, original} = setup();
    let release, child;
    ctx.api=async (url, method, body) => {
      child=structuredClone(body);
      return await new Promise(resolve=>{release=()=>resolve(child);});
    };
    const pending=ctx.openLinkedStep('clip','');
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
  console.log('PASS linked Flow-to-trim identity, affiliate, source data, duration and input-kind boundaries.');
})().catch(error => {console.error(error); process.exitCode = 1;});
