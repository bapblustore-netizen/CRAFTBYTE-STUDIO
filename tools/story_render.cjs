// Only the bundled, reviewed renderer is evaluated. Story content is JSON data.
const fs = require("node:fs");
const path = require("node:path");
const { createCanvas, DOMPoint, loadImage, GlobalFonts } = require("@napi-rs/canvas");
global.DOMPoint = DOMPoint;
global.window = { location: { search: "" }, addEventListener(){} };
(async()=>{
  const { faces } = await import("../dist/story/type.mjs");
  for (const [family,,data] of faces) {
    if (!GlobalFonts.register(Buffer.from(data, 'base64'), family)) throw Error('Font ' + family);
  }
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const { ExplainerStage } = await import("../dist/story/engine/stage.js");
  const { drawCard, checkFrame } = await import("../dist/story/cards.mjs");
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname,"../dist/story/styles.json")));
  const palette = catalog.find(s=>s.id===input.style).palette;
  class PrintStage extends ExplainerStage {
    _setupDOM(){ this.canvas=createCanvas(1,1); this.ctx=this.canvas.getContext("2d"); this.domLayer={style:{},children:[]}; }
    _fitViewport(){}
  }
  const stage=new PrintStage({container:{}, capture:true, aspect:input.ratio, duration:input.cards.length});
  let art;
  stage.renderCallback = (t,s)=>drawCard(s,input,Math.floor(t),palette,art);
  for(let i=0;i<input.cards.length;i++){
    const src=input.cards[i].image;
    art = src ? await loadImage(Buffer.from(src.split(",")[1],"base64")) : null;
    stage.seekTo(i+0.5);
    const issues = checkFrame(window.__EXPLAINER_READCHECK__());
    if(issues.length) throw Error("Layout "+(i+1)+" "+issues.join(","));
    fs.writeFileSync(path.join(process.argv[2],String(i+1).padStart(2,"0")+".jpg"),stage.canvas.toBuffer("image/jpeg",94));
  }
})().catch(e=>{console.error(e);process.exitCode=1});
