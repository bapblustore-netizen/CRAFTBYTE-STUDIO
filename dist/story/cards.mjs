// Craftbyte still plates. Units are ExplainerStage pixels; identical scene logic on the VPS and in previews.
import { normalizeText } from './type.mjs';
const serif = 'StorySerif,serif';
const sans = 'StorySans,sans-serif';
const paper='#fff4d9',gold='#efc679',base='#071924';
const tau=Math.PI*2;
const mix=(a,b,f)=>'rgb('+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-f)+parseInt(b.slice(i,i+2),16)*f)).join(',')+')';
function wrap(ctx,s,maxWidth,size,family,weight){
  ctx.font=weight+' '+size+'px '+family;
  const lines=[];
  for(const p of normalizeText(s).trim().split('\n')){
    let line='';
    for(const word of p.split(/\s+/)){
      const next=line?line+' '+word:word;
      if(line && ctx.measureText(next).width>maxWidth){lines.push(line);line=word}
      else line=next;
    }
    if(line)lines.push(line)
  }
  return lines;
}
function plate(g,art,accent,ink,w,h){
  const cx=w/2,cy=h*.31;
  const grad=g.createRadialGradient(cx,cy,12,cx,cy,h*.65);
  grad.addColorStop(0,mix(ink,accent,.135));grad.addColorStop(.72,ink);grad.addColorStop(1,'#031017');
  g.fillStyle=grad;g.fillRect(0,0,w,h);
  g.save();g.translate(cx,cy);g.scale(h>1500?1.22:1,h>1500?1.22:1);
  const ellipse=(x,y,rx,ry,color,stroke=0)=>{
    g.beginPath();g.ellipse(x,y,rx,ry,0,0,tau);
    if(stroke){g.strokeStyle=color;g.lineWidth=stroke;g.stroke()}else{g.fillStyle=color;g.fill()}
  };
  const line=(coords,color,l=2)=>{
    g.beginPath();coords.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.strokeStyle=color;g.lineWidth=l;g.stroke();
  };
  let seed=761;
  const rnd=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
  for(let i=0;i<650;i++){
    let x=rnd()*1240-620,y=rnd()*1120-620,r=rnd()**3*2.3+.4;
    g.globalAlpha=.17+rnd()*.7;ellipse(x,y,r,r,accent);
    if(i%35===0){line([[x-8,y],[x+8,y]],accent,1);line([[x,y-9],[x,y+9]],accent,1)}
  }
  g.globalAlpha=1;
  for(const r of [244,253,282])ellipse(0,0,r,r,accent+'66',1.3);
  for(let i=0;i<120;i++){g.rotate(tau/120);line([[0,260],[0,i%5?264:275]],accent+'aa',1.4)}
  const metal=g.createLinearGradient(-120,-150,110,140);
  for(let [t,c] of [[0,'#a9652d'],[.22,paper],[.43,accent],[.76,'#a96428'],[1,accent]])metal.addColorStop(t,c);
  if(art==='mirror'){
    g.fillStyle=metal;g.fillRect(-13,106,26,158);
    ellipse(0,255,25,10,metal);
    ellipse(0,-31,168,168,metal);ellipse(0,-31,155,155,ink);
    ellipse(0,-31,148,148,metal,2);
    for(let k=-1;k<=1;k+=2){
      g.beginPath();g.moveTo(-114,-28);g.quadraticCurveTo(-8,-28+85*k,112,-28);g.strokeStyle=metal;g.lineWidth=6;g.stroke()
    }
    ellipse(0,-28,40,40,metal);ellipse(0,-28,22,22,ink);ellipse(6,-37,6,6,paper);
    line([[-64,11],[-58,68]],accent,7);line([[99,-35],[141,-35]],accent,5)
  }else if(art==='dawn'){
    ellipse(0,2,156,156,metal);
    for(let i=0;i<39;i++){let a=Math.PI+i*Math.PI/38;line([[Math.cos(a)*168,Math.sin(a)*168],[Math.cos(a)*(i%2?192:216),Math.sin(a)*(i%2?192:216)]],accent,2)}
    g.fillStyle=ink;g.fillRect(-320,4,640,210);
    for(let i=0;i<13;i++){
      let y=10+i*15;
      let points=Array.from({length:91},(_,j)=>[(j-45)*(6-i*.22),y+Math.sin(j*.41+i*.35)*(1+i*.38)]);
      line(points,i%3?accent+'7f':accent,2.5);
      line(points.slice(35+i%4,55-i%3),metal,5)
    }
    for(const x of [-233,223])for(let i=0;i<7;i++){
      let b=x+(i-3)*6,a=x+(i-3)*18,tip=-28-rnd()*82;
      line([[b,52],[b+(a-b)*.5,tip*.5],[a,tip]],accent,2);
      ellipse(a,tip,5,13,metal)
    }
  }else{
    ellipse(-25,-9,139,139,metal);ellipse(24,-46,130,130,ink);
    for(let i=0;i<8;i++){g.save();g.translate(78,-34);g.rotate(tau/8*i);line([[0,0],[0,i%2?29:62]],paper,2.6);g.restore()}
    for(let k of [-1,1]){g.save();g.scale(k,1);
      for(let i=0;i<16;i++){
        let x=68+i*18,y=145-i*4;
        line([[x,y],[x+35,y-10],[x+47,y-22]],accent+'ba',2)
      }
      g.restore()
    }
  }
  g.restore();
}
export function drawCard(st,story,i,palette,image){
  const g=st.ctx,w=st.W,h=st.H,c=story.cards[i],tall=h>1500;
  const classic=story.style==='illustrated-civilization-story';
  const accent=classic?gold:mix(palette[3],gold,.39),ink=classic?base:mix(base,palette[0],.14);
  const left=74,limit=tall?884:928,bottom=tall?260:82,top=tall?171:89;
  const text=(s,x,y,size,color=paper,opts={})=>st.drawText(normalizeText(s),x,y,{family:sans,size,color,weight:400,maxWidth:limit,...opts});
  const rule=(x,y,width,color)=>{g.fillStyle=color;g.fillRect(x,y,width,2)};
  if(image){
    const scale=Math.max(w/image.width,h*.85/image.height);
    g.fillStyle=ink;g.fillRect(0,0,w,h);
    g.drawImage(image,(w-image.width*scale)/2,0,image.width*scale,image.height*scale);
    const mask=g.createLinearGradient(0,0,0,h);
    for(const [t,a] of [[0,.72],[.19,.05],[.43,0],[.61,.55],[.82,1],[1,1]])mask.addColorStop(t,'rgba(3,15,24,'+a+')');
    g.fillStyle=mask;g.fillRect(0,0,w,h);
  }else plate(g,c.art,accent,ink,w,h);
  const no=String(i+1).padStart(2,'0')+'  /  '+String(story.cards.length).padStart(2,'0');
  text(story.brand.toUpperCase(),left,top,25,paper,{weight:700,maxWidth:710,letterSpacing:3});
  text(no,w-left,top,25,paper,{align:'right',maxWidth:156});
  rule(left,top+28,w-2*left,'#ffffff66');
  let title,body,titleSize,bodySize,depth;
  for(let n=0;n<=25;n++){
    titleSize=(i===0?86:70)-n*1.65;bodySize=40-n*.52;
    title=wrap(g,c.heading,limit-10,titleSize,serif,700);
    body=wrap(g,c.text,limit-10,bodySize,sans,400);
    depth=title.length*titleSize*1.26+(body.length?32+body.length*bodySize*1.43:0);
    if(depth<(tall?584:455))break
  }
  const start=h-bottom-depth-76;
  if(start<h*.44)throw Error('Rút ngắn nội dung ảnh '+(i+1));
  if(image&&start<h*.60){
    const extra=g.createLinearGradient(0,start-188,0,start+160);
    extra.addColorStop(0,'#03111a00');extra.addColorStop(1,'#03111aba');
    g.fillStyle=extra;g.fillRect(0,start-188,w,h-start+188);
  }
  if(c.label){
    rule(left,start-41,49,accent);
    text(c.label.toUpperCase(),left+70,start-32,26,accent,{letterSpacing:2,weight:700,maxWidth:limit-90});
  }
  let y=start;
  for(const l of title){text(l,left,y+titleSize,titleSize,paper,{family:serif,weight:700});y+=titleSize*1.26}
  if(body.length)y+=32;
  for(const l of body){text(l,left,y+bodySize,bodySize,'#edece4');y+=bodySize*1.43}
  const length=w-2*left;
  rule(left,h-bottom-24,length,'#ffffff55');
  rule(left,h-bottom-24,length*(i+1)/story.cards.length,accent);
  text(c.note||story.title,left,h-bottom+26,24,'#dfd4bb',{maxWidth:length-12});
}
export function checkFrame(snap){
  const issues=[];
  for(const [i,b] of snap.texts.entries()){
    if(b.x0<32||b.x1>snap.width-32||b.y0<32||b.y1>snap.height-32)issues.push('mép');
    for(const a of snap.texts.slice(0,i))
      if(Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>3 && Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>4)issues.push('chồng chữ')
  }
  return issues
}
