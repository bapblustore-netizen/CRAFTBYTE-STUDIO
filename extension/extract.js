/* Injected only after the user clicks Capture on an active Shopee page. */
function extractShopeeProduct() {
  if (!['shopee.vn','www.shopee.vn'].includes(location.hostname)) throw new Error('Mở trang sản phẩm trên shopee.vn trước.');
  const safe = value => {
    try { const u=new URL(value,location.href);return u.protocol==='https:'&&!u.username&&!u.password&&((u.hostname.endsWith('.susercontent.com')||u.hostname==='susercontent.com')||u.hostname==='cf.shopee.vn')?u.href:null; } catch { return null; }
  };
  const products=[];
  function visit(o,depth=0){if(!o||typeof o!=='object'||depth>8)return;if(Array.isArray(o)){o.forEach(v=>visit(v,depth+1));return;}const t=o['@type'];if(t==='Product'||Array.isArray(t)&&t.includes('Product'))products.push(o);if(o['@graph'])visit(o['@graph'],depth+1);}
  document.querySelectorAll('script[type="application/ld+json"]').forEach(e=>{try{visit(JSON.parse(e.textContent));}catch{}});
  const p=products[0]||{}, meta=name=>document.querySelector(`meta[property="${name}"]`)?.content||'';
  const title=String(p.name||meta('og:title')||document.querySelector('h1')?.textContent||document.title).trim().slice(0,150);
  const images=[];const seen=new Set();
  function add(value,source){const url=safe(typeof value==='string'?value:value?.url||value?.contentUrl);if(!url||seen.has(url)||images.length>=40)return;seen.add(url);images.push({url,source});}
  (Array.isArray(p.image)?p.image:[p.image]).filter(Boolean).forEach(x=>add(x,'Dữ liệu sản phẩm'));
  add(meta('og:image'),'Ảnh chia sẻ của trang');
  // Conservative fallback: large images in the top product area; user selects them explicitly.
  if(images.length<2)document.querySelectorAll('main img, [role="main"] img').forEach(img=>{
    const r=img.getBoundingClientRect();if(r.width>=100&&r.height>=100&&r.top+scrollY<1500)add(img.currentSrc||img.src,'Ảnh trang — cần kiểm tra');
  });
  const offers=Array.isArray(p.offers)?p.offers[0]:p.offers;
  const price=offers?.price?`${offers.price} ${offers.priceCurrency||''}`.trim():'';
  return {title,price,url:location.origin+location.pathname,images,import_id:crypto.randomUUID()};
}
