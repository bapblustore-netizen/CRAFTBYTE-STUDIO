"""FFmpeg engines and Pillow typography. No untrusted strings in shell commands."""
from __future__ import annotations
import asyncio
import json
import math
import os
import shutil
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps


def executable(name):
    if name=='ffmpeg':
        return os.getenv('FFMPEG_PATH') or 'ffmpeg'
    ffmpeg=os.getenv('FFMPEG_PATH')
    if ffmpeg:
        sibling=Path(ffmpeg).with_name('ffprobe.exe' if os.name=='nt' else 'ffprobe')
        if sibling.is_file():
            return str(sibling)
    return 'ffprobe'

def command(args, timeout=1200, cwd=None):
    try:
        r=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False,cwd=cwd,
                         creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
    except subprocess.TimeoutExpired as ex:
        raise ValueError('Xử lý quá thời gian cho phép. Hãy dùng file ngắn hơn.') from ex
    except OSError as ex:
        raise ValueError('Không chạy được FFmpeg/FFprobe. Kiểm tra cài đặt và PATH.') from ex
    if r.returncode:
        raise ValueError('FFmpeg không xử lý được tài nguyên. Kiểm tra codec, thời lượng và dung lượng trống.')
    return r.stdout

def ff(*args):
    return command([executable('ffmpeg'),'-hide_banner','-loglevel','error','-y',*[str(x) for x in args]])

def probe(path):
    try:
        data=json.loads(command([executable('ffprobe'),'-v','error','-show_format','-show_streams','-of','json',str(path)],timeout=30))
        duration=float(data.get('format',{}).get('duration',0))
        if not math.isfinite(duration) or duration<=0 or duration>3600:
            raise ValueError('Media cần dài hơn 0 giây và không quá 60 phút.')
        return data
    except (json.JSONDecodeError,KeyError,TypeError) as ex:
        raise ValueError('Không đọc được thông tin media.') from ex

def duration(path):
    return float(probe(path)['format']['duration'])

def font(size,bold=False):
    win=os.environ.get('WINDIR','C:/Windows')
    candidates=[os.getenv('STUDIO_FONT',''),str(Path(win)/'Fonts'/('arialbd.ttf' if bold else 'arial.ttf')),
                '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
                '/System/Library/Fonts/Supplemental/Arial.ttf']
    for p in candidates:
        if p and Path(p).is_file():
            return ImageFont.truetype(p,size)
    raise ValueError('Chưa tìm thấy font tiếng Việt. Đặt STUDIO_FONT đến một file .ttf trong .env.')

def wrap(text, face, max_width):
    lines=[]
    for paragraph in text.splitlines() or ['']:
        line=''
        for word in paragraph.split():
            # Break exceptionally long tokens as well as ordinary words.
            if face.getlength(word)>max_width:
                if line: lines.append(line);line=''
                for ch in word:
                    if face.getlength(line+ch)>max_width:
                        lines.append(line);line=''
                    line+=ch
            elif face.getlength((line+' '+word).strip())>max_width:
                lines.append(line);line=word
            else:
                line=(line+' '+word).strip()
        if line:lines.append(line)
    return lines or ['']

def draw_text_fit(draw,text,box,max_size,color,bold=False):
    x,y,w,h=box
    for size in range(max_size,13,-1):
        f=font(size,bold);lines=wrap(text,f,w);step=int(size*1.5)
        if len(lines)*step<=h:
            break
    else:
        raise ValueError('Nội dung quá dài để hiển thị. Rút gọn chữ hoặc tách thêm cảnh.')
    for line in lines:
        draw.text((x,y),line,font=f,fill=color,stroke_width=0)
        y+=step

def card(project,scene,out,image_path=None):
    w,h={'9:16':(720,1280),'16:9':(1280,720),'1:1':(900,900)}[project['ratio']]
    im=Image.new('RGB',(w,h),(17,16,11))
    d=ImageDraw.Draw(im)
    for y in range(h):
        t=1-y/h
        d.line((0,y,w,y),fill=(int(17+19*t),int(16+13*t),int(11+5*t)))
    margin=int(w*.07)
    if image_path:
        with Image.open(image_path) as original:
            pic=ImageOps.fit(original.convert('RGB'),(w,h),method=Image.Resampling.LANCZOS)
        shade=Image.new('RGB',(w,h),(12,11,8))
        im=Image.blend(pic,shade,.62);d=ImageDraw.Draw(im)
    accent=project['accent']
    d.rounded_rectangle((margin,margin,margin+45,margin+5),radius=2,fill=accent)
    draw_text_fit(d,project.get('brand','craftbyte'),(margin,margin+25,w-2*margin,h*.1),22,accent)
    draw_text_fit(d,scene['title'],(margin,h*.25,w-2*margin,h*.22),int(w*.07),'#fbf4db',True)
    draw_text_fit(d,scene['text'],(margin,h*.52,w-2*margin,h*.30),int(w*.045),'#e1d9c5')
    price=project.get('fields',{}).get('Giá hiển thị','')
    if price:
        draw_text_fit(d,price,(margin,h*.87,w-2*margin,h*.07),26,accent,True)
    im.save(out)
    return w,h

def srt_time(seconds):
    ms=round(seconds*1000);h,ms=divmod(ms,3600000);m,ms=divmod(ms,60000);s,ms=divmod(ms,1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'

def subtitles(scenes,out):
    clock=0; blocks=[]
    for i,s in enumerate(scenes,1):
        end=clock+s['duration']
        blocks.append(f"{i}\n{srt_time(clock)} --> {srt_time(end)}\n{s['text']}\n")
        clock=end
    out.write_text('\n'.join(blocks),encoding='utf8')

async def speak(text,voice,path):
    if voice in {"omnivoice:vi", "omnivoice:khanh"}:
        from voices import synthesize_omnivoice
        return await synthesize_omnivoice(text, path, voice)
    if voice.startswith("elevenlabs:"):
        from voices import synthesize_eleven
        return await synthesize_eleven(text, voice, path)
    try:
        import edge_tts
    except ImportError as ex:
        raise ValueError('Cài requirements-voice.txt để dùng Edge TTS.') from ex
    try:
        await asyncio.wait_for(edge_tts.Communicate(text,voice if voice!='none' else 'vi-VN-HoaiMyNeural').save(str(path)),timeout=120)
    except Exception as ex:
        raise ValueError('Không tạo được giọng đọc. Kiểm tra internet và dịch vụ Edge TTS.') from ex

def render(p,engine,out,asset,progress,stage=lambda *args: None):
    video_args=['-c:v','libx264','-preset','veryfast','-crf','22','-pix_fmt','yuv420p','-movflags','+faststart','-threads','2']
    # Source clips may have odd dimensions. Round up for yuv420p; scale adjusts
    # sample aspect ratio to preserve display proportions after autorotation.
    source_video_filter='scale=ceil(iw/2)*2:ceil(ih/2)*2'
    if engine=='tts':
        text=p['fields'].get('Lời thoại','').strip()
        if not text:
            raise ValueError('Nhập lời thoại trước khi xuất.')
        asyncio.run(speak(text,p['voice'],out/'voice.mp3'))
        return 'voice.mp3','audio'
    if engine=='slideshow':
        scenes=[dict(s) for s in p['scenes']]
        picture=asset(p['image_id'],'image') if p.get('image_id') else None
        stage('voice','running' if p['voice']!='none' else 'done' if p.get('audio_id') else 'skipped','Đang tạo giọng đọc' if p['voice']!='none' else 'Dùng bản thu có sẵn' if p.get('audio_id') else 'Không dùng giọng đọc')
        if p['voice']!='none':
            for i,s in enumerate(scenes):
                asyncio.run(speak(s['text'],p['voice'],out/f'voice-{i}.mp3'))
                s['duration']=max(s['duration'],duration(out/f'voice-{i}.mp3')+.25)
            stage('voice','done','Đã tạo giọng đọc cho tất cả cảnh')
        stage('visuals','running','Đang dựng khung hình từ ảnh và nội dung đã chọn')
        for i,s in enumerate(scenes):
            card(p,s,out/f'frame-{i}.png',asset(s['image_id'],'image') if s.get('image_id') else picture)
            progress(10+int((i+1)/len(scenes)*25),f'Đã dựng hình {i+1}/{len(scenes)}')
        stage('visuals','done','Đã dựng khung hình cho tất cả cảnh; không tự sinh ảnh AI')
        stage('compose','running','Đang mã hóa và ghép video')
        for i,s in enumerate(scenes):
            args=['-loop','1','-framerate','24','-i',out/f'frame-{i}.png']
            if p['voice']!='none':
                args+=['-i',out/f'voice-{i}.mp3','-af','apad','-c:a','aac','-ar','48000','-ac','2']
            args+=['-t',s['duration'],*video_args,out/f'part-{i}.mp4']
            ff(*args)
            progress(35+int((i+1)/len(scenes)*40),f'Đã mã hóa {i+1}/{len(scenes)} cảnh')
        (out/'concat.txt').write_text('\n'.join(f"file 'part-{i}.mp4'" for i in range(len(scenes))),encoding='utf8')
        ff('-f','concat','-safe','1','-i',out/'concat.txt','-c','copy',out/'joined.mp4')
        if p.get('audio_id'):
            audio=asset(p['audio_id'],'audio')
            ff('-i',out/'joined.mp4','-i',audio,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-af','apad','-t',sum(s['duration'] for s in scenes),'-movflags','+faststart',out/'video.mp4')
        else:
            shutil.copyfile(out/'joined.mp4',out/'video.mp4')
        stage('compose','done','Đã ghép video MP4 và âm thanh')
        subtitles(scenes,out/'subtitles.srt')
        return 'video.mp4','video'
    if engine=='waveform':
        audio=asset(p['audio_id'],'audio');length=duration(audio)
        if length>600:
            raise ValueError('Bản hiện tại giới hạn podcast/Muse tối đa 10 phút mỗi tác vụ.')
        w,h=card(p,{'title':p['title'],'text':p['fields'].get('Nội dung mô tả',p['fields'].get('Ý tưởng hình ảnh',''))[:350]},out/'cover.png')
        waveh=int(h*.15)//2*2
        color=p['accent'].replace('#','0x')
        graph=f'[1:a]aformat=channel_layouts=mono,showwaves=s={w}x{waveh}:mode=line:colors={color}:r=24[wave];[0:v][wave]overlay=0:H-h-30:shortest=1[v]'
        ff('-loop','1','-framerate','24','-i',out/'cover.png','-i',audio,'-filter_complex',graph,'-map','[v]','-map','1:a:0','-t',length,*video_args,'-c:a','aac',out/'podcast.mp4')
        return 'podcast.mp4','video'
    if engine=='audio':
        ff('-i',asset(p['audio_id'],'audio'),'-vn','-af','highpass=f=70,afftdn=nf=-25,loudnorm=I=-16:TP=-1.5:LRA=11','-ar','48000',out/'audio.wav')
        srt=p['fields'].get('Phụ đề SRT','').strip()
        if srt:
            (out/'subtitles.srt').write_text(srt,encoding='utf8')
        return 'audio.wav','audio'
    if engine=='trim':
        src=asset(p['video_id'],'video');start=float(p['fields'].get('Bắt đầu (giây)') or 0);end=float(p['fields'].get('Kết thúc (giây)') or 0)
        if end>duration(src)+.05:
            raise ValueError('Điểm kết thúc vượt quá thời lượng video.')
        ff('-ss',start,'-i',src,'-t',end-start,'-map','0:v:0','-map','0:a:0?','-vf',source_video_filter,*video_args,'-c:a','aac',out/'clip.mp4')
        return 'clip.mp4','video'
    if engine=='dub':
        src=asset(p['video_id'],'video');audio=asset(p['audio_id'],'audio');length=duration(src)
        ff('-i',src,'-i',audio,'-map','0:v:0','-map','1:a:0','-vf',source_video_filter,*video_args,'-c:a','aac','-af','apad','-t',length,out/'dubbed.mp4')
        return 'dubbed.mp4','video'
    raise ValueError('Chưa có engine cho studio này.')
