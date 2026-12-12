"""CPU music video pipeline. User text only goes through Pillow, never filter syntax."""
import math
import random
from PIL import Image, ImageDraw, ImageOps, ImageFilter
from media import duration, ff, font, srt_time, wrap
from song import arrange, score, check_voice

SIZES={'9:16':(720,1280),'16:9':(1280,720),'1:1':(900,900)}
TEMPOS={'calm':78,'acoustic':96,'pop':96,'modern':110,'playful':104}


def inputs(p, asset):
    f=p['fields']
    mode=f['music_mode']
    style=f.get('arrangement','pop')
    if mode not in ('local','track') or style not in TEMPOS:
        raise ValueError('Chọn nguồn nhạc và bản phối trong Nhạc AI.')
    track=asset(p.get('audio_id'),'audio') if mode=='track' else None
    cover=asset(p['image_id'],'image') if p.get('image_id') else None
    try:
        seconds=duration(track) if track else int(f.get('Thời lượng (giây)') or 90)
        bpm=int(f.get('bpm') or TEMPOS[style])
    except (ValueError,TypeError) as exc:
        raise ValueError('Kiểm tra bản thu, thời lượng và BPM.') from exc
    if not (5 if track else 30)<=seconds<=180 or not 65<=bpm<=150:
        raise ValueError('Chọn 65–150 BPM, bài 30–180 giây hoặc bản thu 5–180 giây.')
    lang=f.get('Ngôn ngữ','Tiếng Việt')
    lyrics='' if lang=='Không lời' else f.get('Lời bài hát','')
    cues=score(lyrics,seconds,bpm)[1]
    if track is None and lang!='Không lời':
        if lang!='Tiếng Việt':
            raise ValueError('Giọng tổng hợp trên CPU hỗ trợ tiếng Việt. Có thể chọn bản thu cho ngôn ngữ khác.')
        check_voice(cues)
    return track,cover,seconds,bpm,style,cues


def landscape(w,h,scene):
    rng=random.Random(29)
    def gradient(im,stops):
        d=ImageDraw.Draw(im)
        for (y1,a),(y2,b) in zip(stops,stops[1:]):
            for y in range(y1,y2):
                d.line((0,y,w,y),fill=tuple(round(x+(z-x)*(y-y1)/(y2-y1)) for x,z in zip(a,b)))
    im=Image.new('RGB',(w,h))
    horizon=int(h*.58)
    cx=w//2
    cy=int(h*.357)
    r=int(min(w,h)*.139)
    high,mid,low=[((8,14,43),(76,67,147),(255,150,133)),
                  ((11,15,50),(35,98,142),(255,190,143)),
                  ((21,12,50),(127,59,131),(255,144,100))][scene]
    gradient(im,[(0,high),(int(.35*h),mid),(horizon,low)])
    d=ImageDraw.Draw(im,'RGBA')
    for i in range(560):
        x,y=rng.randrange(w),rng.randrange(horizon)
        size=rng.choice([0,0,1,1,2])
        d.ellipse((x,y,x+size,y+size),fill=(245,241,227,rng.randint(80,239)))
        if i%47==0:
            d.line((x-3,y,x+3,y),fill=(255,255,255,150))
            d.line((x,y-4,x,y+4),fill=(255,255,255,150))
    for i in range(68,18,-1):
        radius=i*r/20
        d.ellipse((cx-radius,cy-radius,cx+radius,cy+radius),fill=(255,165,128,1+int(10*(1-i/68)**2)))
    d.ellipse((cx-r,cy-r,cx+r,cy+r),fill=(255,240,196))
    for y in range(cy,cy+r):
        dx=int(math.sqrt(r*r-(y-cy)**2))
        d.line((cx-dx,y,cx+dx,y),fill=(255,112,96,int(180*(y-cy)/r)))
    for i in range(74):
        x,y=rng.randint(0,w),rng.randint(int(.29*h),horizon)
        length=rng.randrange(25,230)
        d.polygon([(x-length,y),(x,y-rng.randrange(1,7)),(x+length,y)],fill=(*low,rng.randrange(10,64)))
    for layer,color in enumerate([(103,72,129),(67,57,110),(37,38,81),(15,23,56)]):
        pts=[]
        offset=rng.random()*30
        for x in range(0,w+6,5):
            t=x/w
            z=.22*abs(t-.5)+.028*math.sin(13*t+offset)+.022*math.sin(29*t+offset)+.012*math.sin(61*t)
            y=horizon-h*((4-layer)*(.018+z*.28)+rng.uniform(-.005,.005))
            pts.append((x,int(min(horizon,y))))
        d.polygon([(0,horizon),*pts,(w,horizon)],fill=color)
    for i in range(w//6):
        x=rng.randrange(w)
        height=int(rng.uniform(.008,.074)*h*(.32+abs(x/w-.5)))
        width=rng.randint(4,18)
        d.rectangle((x,horizon-height,x+width,horizon),fill=(12,21,48))
        for y in range(horizon-height+3,horizon,5):
            if rng.random()<.52:
                d.line((x+2,y,x+4,y),fill=(255,192,109,rng.randint(85,255)))
    # Arc lights on a suspension bridge across the water.
    for x in range(w):
        y=horizon-7-int(.05*h*math.cos(x/w*math.pi*2)**2)
        d.point((x,y),fill=(255,173,108))
        if x%11==0:
            d.line((x,y,x,horizon-4),fill=(238,139,112,105))
            d.point((x,horizon-6),fill='white')
    d.line((0,horizon-4,w,horizon-4),fill=(255,201,132),width=2)
    water=ImageOps.flip(im.crop((0,0,w,horizon))).resize((w,h-horizon)).filter(ImageFilter.GaussianBlur(3))
    im.paste(water,(0,horizon))
    for y in range(horizon,h):
        t=(y-horizon)/(h-horizon)
        d.line((0,y,w,y),fill=(5,11,32,min(245,int(52+430*t))))
        for i in range(11):
            x=rng.randrange(w)
            length=rng.randint(3,75)
            d.line((x,y,x+length,y),fill=(*mid,int(85*(1-t))))
        if t<.6:
            x=cx+rng.gauss(0,r*(t+.29))
            length=rng.randrange(4,50)
            d.line((x-length,y,x+length,y),fill=(255,184,121,int(195*(1-t/.6)**2)))
    return im


def caption(path,w,h,text,title):
    im=Image.new('RGBA',(w,h),(0,0,0,0))
    d=ImageDraw.Draw(im)
    def center(string,y,size,bold,color):
        for n in range(size,12,-1):
            face=font(n,bold)
            lines=wrap(string,face,w*.86)
            if len(lines)*n*1.34<=h*.16:
                break
        for i,line in enumerate(lines):
            d.text((w/2,y+(i-(len(lines)-1)/2)*n*1.34),line,font=face,fill=color,
                   stroke_width=2,stroke_fill=(10,10,33,140),anchor='mm')
    center(title.upper() if text else 'C R A F T B Y T E    /    M U S I C',h*.115,18,False,'#ffe5c5')
    center(text or title,h*.768,43 if text else 60,True,'#fff4df')
    im.save(path)


def video(out, title, ratio, seconds, cues, cover, progress):
    w,h=SIZES[ratio]
    W,H=w+96,h+48
    progress(59,'Đang dựng cảnh và đặt lời theo nhịp')
    for i in range(1 if cover else 3):
        if cover:
            with Image.open(cover) as src:
                im=ImageOps.fit(src.convert('RGB'),(W,H))
            d=ImageDraw.Draw(im,'RGBA')
            for y in range(H):
                d.line((0,y,W,y),fill=(4,9,27,int(195*min(1,(abs(y/H-.43)*3)**2))))
        else:
            im=landscape(W,H,i)
        im.save(out/f'bg{i}.png')
    def timeline(name,entries):
        rows=['ffconcat version 1.0']
        for filename,length in entries:
            rows.extend(['file '+filename, f'duration {length:.6f}'])
        rows.append('file '+entries[-1][0])
        (out/name).write_text('\n'.join(rows)+'\n',encoding='ascii')
    timeline('scene.txt',[('bg0.png',seconds)] if cover else
             [(f'bg{i}.png',seconds/4) for i in [0,1,2,0]])
    caption(out/'title.png',w,h,'',title)
    labels=[('title.png',cues[0][0] if cues else seconds)]
    if cues:
        subs=[]
        for i,(start,end,line) in enumerate(cues):
            caption(out/f'line{i}.png',w,h,line,title)
            labels.append((f'line{i}.png',end-start))
            subs.append(f'{i+1}\n{srt_time(start)} --> {srt_time(end)}\n{line}\n')
        labels.append(('title.png',seconds-cues[-1][1]))
        (out/'subtitles.srt').write_text('\n'.join(subs),encoding='utf8')
    timeline('labels.txt',labels)
    progress(74,'Đang ghép MP4, nhạc và phổ âm thanh')
    graph=(f'[0:v]fps=25,crop={w}:{h}:48+44*sin(t/6):24+20*cos(t/4)[bg];'
           '[1:v]format=rgba[words];[bg][words]overlay=0:0[scene];'
           '[2:a]aformat=channel_layouts=mono,showfreqs=s=140x44:mode=bar:ascale=sqrt:'
           'fscale=log:win_size=2048:colors=0xffce92:rate=25,format=rgba,'
           'colorkey=black:0.1:0.05,scale=420:44:flags=neighbor[bars];'
           f'[scene][bars]overlay=(W-w)/2:H*0.91-h,fade=in:d=0.55,fade=out:st={seconds-1}:d=1[v]')
    ff('-filter_complex_threads',2,'-f','concat','-i',out/'scene.txt','-f','concat','-i',out/'labels.txt',
       '-i',out/'song.mp3','-filter_complex',graph,'-map','[v]','-map','2:a','-t',seconds,
       '-c:v','libx264','-threads',3,'-preset','veryfast','-crf',19,'-pix_fmt','yuv420p',
       '-c:a','aac','-b:a','192k','-movflags','+faststart',out/'music.mp4')
    if abs(duration(out/'music.mp4')-seconds)>.2:
        raise ValueError('Thời lượng MV không khớp với bản nhạc.')
    return 'music.mp4','video'


def render(p,out,asset,progress):
    track,cover,seconds,bpm,style,cues=inputs(p,asset)
    if not track:
        track=out/'raw.wav'
        arrange(track,seconds,bpm,cues,style,progress)
    progress(50,'Đang xuất MP3')
    fx=[] if p['fields']['music_mode']=='track' else ['-af',
        'highpass=f=36,lowpass=f=9800,pan=stereo|c0=c0|c1=c0,'
        'aecho=0.85:0.87:43|79|137:0.14|0.085|0.06,extrastereo=m=1.3,'
        'acompressor=threshold=0.18:ratio=2.4:attack=16:release=130:makeup=1.4,alimiter=limit=0.91:level=0']
    ff('-i',track,'-vn',*fx,'-ar',44100,'-t',seconds,'-c:a','libmp3lame','-b:a','192k',out/'song.mp3')
    return video(out,p['title'],p['ratio'],seconds,cues,cover,progress)
