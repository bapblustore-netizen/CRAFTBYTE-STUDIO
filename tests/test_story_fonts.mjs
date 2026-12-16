// Run with Node and the Story renderer dependencies installed.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {faces, normalizeText} from '../dist/story/type.mjs';
import {drawCard} from '../dist/story/cards.mjs';
process.env.DISABLE_SYSTEM_FONTS_LOAD = '1';
const {GlobalFonts, createCanvas} = createRequire(import.meta.url)('@napi-rs/canvas');
const title = 'Giấc mơ nào bị đánh dấu bằng mực đỏ?';
assert.equal(normalizeText(title.normalize('NFD')),title);
assert.equal(faces.length,3);
const ctx = createCanvas(1080,1350).getContext('2d');
for (const [family,weight,data] of faces) {
  assert(GlobalFonts.register(Buffer.from(data,'base64'),family));
  ctx.font = weight+' 48px '+family;
  assert(ctx.measureText(title).width > 400);
}
const lines = [];
const brand = 'Dấu vết văn minh';
const st = {ctx,W:1080,H:1350,drawText:(s,x,y,o)=>lines.push([s,o.family])};
drawCard(st,{brand:brand.normalize('NFD'),title,style:'illustrated-civilization-story',
  cards:[{art:'stars',heading:title.normalize('NFD'),text:'Ảnh minh họa'.normalize('NFD')}]},0,[],null);
assert(lines.every(([s])=>s===s.normalize('NFC')));
assert.equal(lines.filter(([,f])=>f.startsWith('StorySerif')).map(([s])=>s).join(' '),title);
assert.equal(lines[0][0],brand.toUpperCase());
console.log('Vietnamese text and embedded font checks passed.');
