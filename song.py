"""Small CPU pop arranger and Vietnamese formant singer. No network or model downloads."""
from array import array
from functools import lru_cache
from math import sin, exp, tau, tanh
import random
import re
import sys
import unicodedata
import wave

RATE = 24000
DEMO = """[Verse]
Em qua cầu khi phố lên đèn
Gió nghiêng vai mang hương tóc mềm
Con sông dài như cuộn phim cũ
Chiếu hai ta vào một đêm mưa
[Chorus]
Đèn bên sông còn sáng không anh
Em còn nghe mùa hè trong veo
Một vòng xe một trời xanh biếc
Một lần yêu là nhớ bao nhiêu
[Verse]
Quán bên đường thay màu sơn mới
Chiếc ghế mây còn đợi ai ngồi
Em mua dù cho ngày nắng tới
Cất cơn mưa vào túi mang về
[Chorus]
Đèn bên sông còn sáng không anh
Em còn nghe mùa hè trong veo
Một vòng xe một trời xanh biếc
Một lần yêu là nhớ bao nhiêu"""

# Approximate vowel resonances, Hz. Crossfade within diphthongs and nasal codas.
FORMANTS = {
    'a':(850,1330,2750),'ă':(780,1400,2700),'â':(590,1450,2550),
    'e':(630,1930,2700),'ê':(460,2240,2970),'i':(310,2400,3100),
    'o':(625,945,2460),'ô':(460,855,2400),'ơ':(535,1360,2580),
    'u':(325,755,2370),'ư':(370,1470,2530),'~':(260,1050,2260)}
TONES = '\u0300\u0301\u0309\u0303\u0323'
N = 512


@lru_cache(maxsize=256)
def table(vowel, midi):
    hz = 440*2**((midi-69)/12)
    # A glottal harmonic source with a soft spectral slope and three resonances.
    row = [0.0]*N
    for k in range(1, int(5600/hz)+1):
        amp = (.12/k + sum(gain/(1+((k*hz-f)/width)**2)
               for gain, f, width in zip((1,.60,.25),FORMANTS[vowel],(100,140,180)))/k**.5)
        for i in range(N):
            row[i] += amp*sin(tau*i*k/N)
    scale = (.55 if vowel=='~' else 1)/max(map(abs,row))
    return [x*scale for x in row]


def syllable(word, midi, seconds, rng):
    raw = unicodedata.normalize('NFD',word.lower())
    tone = next((c for c in raw if c in TONES),'')
    bare = unicodedata.normalize('NFC',''.join(c for c in raw if c not in TONES)).replace('y','i')
    vowels = [c for c in bare if c in FORMANTS] or ['ơ']
    onset = bare.split(vowels[0])[0]
    nasal = bare.endswith(('m','n','ng','nh'))
    stop = bare.endswith(('p','c','ch','t'))
    if bare.startswith('gi') and len(vowels)>1:
        onset='gi'
        vowels=vowels[1:]
    a,b = table(vowels[0],midi),table(vowels[-1],midi)
    hum = table('~',midi)
    hiss = onset in ('s','x','th','ch','tr','v','f','ph','kh','h','d','gi','r')
    voiced = onset in ('n','nh','m','ng','ngh','l')
    count = int(seconds*RATE*(.73 if stop else .95))
    lead = min(int(RATE*(.065 if hiss or voiced else .026)), count//4) if onset else 0
    out = array('f')
    hz = 440*2**((midi-69)/12)
    phase = old = 0
    start,end = {'̀':(.015,-.09),'́':(-.045,.098),'̉':(-.03,.04),
                 '̃':(-.02,.06),'̣':(.0,-.12)}.get(tone,(-.02,.005))
    for i in range(count):
        t=i/RATE
        x=i/count
        bend=start+(end-start)*x-.045*exp(-32*x)
        if tone=='̉':
            bend-=.07*sin(x*3.14)
        phase += hz*(1+bend+.008*sin(34*t)*min(t*4,1))/RATE
        j=int(phase*N)%N
        noise=rng.uniform(-1,1)
        if i<lead:
            v=hum[j] if voiced else (noise-old)*(.18 if hiss else .13)*sin(3.14*i/lead)
        else:
            mix=max(0,min(1,(x-.32)*2.5))
            v=a[j]+(b[j]-a[j])*mix
            if nasal:
                v+=(hum[j]-v)*max(0,min(1,(x-.65)*6))
            v=v*min(1,(i-lead)/300)+.012*noise
            if tone=='̃' and .35<x<.5:
                v*=.45
        old=noise
        out.append(v*min(1,i/130,(count-i)/min(1200,count*.24)))
    return out


def score(text, seconds, bpm):
    lines = [s.strip() for s in text.splitlines() if s.strip() and not re.fullmatch(r'\[.*\]',s.strip())]
    if any(len(line)>90 for line in lines) or len(lines)>60:
        raise ValueError('Tối đa 60 dòng, mỗi dòng tối đa 90 ký tự.')
    bars=max(8,round(seconds*bpm/240))
    bar=seconds/bars
    intro=2 if bars>=16 else 1
    step=(bars-2*intro)*bar/max(1,len(lines))
    return bar, [(intro*bar+i*step, intro*bar+(i+1)*step,line) for i,line in enumerate(lines)]


def check_voice(cues):
    if not cues:
        raise ValueError('Nhập lời tiếng Việt hoặc chọn Không lời.')
    for start,end,line in cues:
        words=re.findall(r'[^\W\d_]+',line)
        if not words or len(words)*.235>end-start:
            raise ValueError('Mỗi dòng cần có chữ. Hãy rút gọn câu hoặc tăng thời lượng để hát rõ hơn.')


def arrange(path, seconds, bpm, cues, style, progress):
    bar=score('',seconds,bpm)[0]
    beat=bar/4
    bars=round(seconds/bar)
    rng=random.Random(44)
    bus=array('f',[0])*(RATE*seconds)
    calm=style in ('calm','acoustic')
    shift={'calm':-2,'playful':2,'modern':-3,'acoustic':-1}.get(style,0)
    chords=[(41,57,60,64,67),(43,55,59,62,69),(45,57,60,64,67),(40,55,59,62,64)]
    hooks=[(69,72,69,67,64,67,69),(71,69,67,62,67,69,67),
           (72,71,69,64,67,69,72),(71,67,64,62,64,67,64)]
    def add(start,sound,gain):
        off=round(start*RATE)
        for i in range(min(len(sound),len(bus)-off)):
            bus[off+i]+=gain*sound[i]

    @lru_cache(maxsize=128)
    def sample(name,note,beats):
        dur=beats*beat
        out=array('f')
        noise=random.Random(709)
        prev=0
        omega=tau*440*2**((note+shift-69)/12)
        for i in range(int(dur*RATE)):
            t=i/RATE
            p=omega*t
            if name=='kick':
                val=sin(tau*(51*t+3.3*(1-exp(-45*t))))*exp(-9*t)
            elif name in ('hat','snare'):
                v=noise.uniform(-1,1)
                val=(v-prev)*exp((-50 if name=='hat' else -19)*t)
                if name=='snare':
                    val+=.7*sin(tau*185*t)*exp(-23*t)
                prev=v
            elif name=='bass':
                val=(sin(p)+.32*sin(2*p)+.13*sin(3*p))*exp(-1.9*t)
            elif name=='pad':
                val=(sin(p)+sin(p*1.004)+.4*sin(2*p))*min(t*5,1)*min((dur-t)*4,1)
            else:
                val=(sin(p+.9*sin(2*p)*exp(-8*t))+.32*sin(2.003*p)+.12*sin(3*p))*exp(-3.8*t)
            out.append(val*min(1,i/100,(dur-t)*24))
        return out

    for index in range(bars):
        start=index*bar
        section=index%4
        root,*keys=chords[section]
        full=bars*.26<=index<bars*.52 or index>=bars*.70
        ending=index>=bars-2
        if index==bars-1:
            root,*keys=(36,55,60,64,67)
        for k,key in enumerate(keys):
            add(start,sample('pad',key,4.25),.043 if full else .031)
            add(start+k*.018,sample('keys',key,2),.092)
        for tick,k in enumerate((0,2,1,3,0,2,3,1)):
            if ending and tick>2:
                break
            if tick%2 or full or index<2:
                add(start+tick*beat/2+.013,sample('keys',keys[k]+12,1.4),.047 if cues else .078)
        if not cues or index<2 or ending:
            for tick,k in enumerate((0,1,3,2)):
                add(start+tick*beat,sample('keys',keys[k]+12,1.8),.117)
        for tick in ([0] if ending or index<2 else [0,1.5,2.5,3.5]):
            add(start+tick*beat,sample('bass',root+(12 if tick==3.5 else 0),1.45 if not tick else .59),.205)
        if index<2 or ending or index==bars//2:
            continue
        for tick in ([0,1,2,3] if full and not calm else [0,2.5]):
            add(start+tick*beat,sample('kick',0,.72),.32 if calm else .45)
        for tick in (1,3):
            add(start+tick*beat+.012,sample('snare',0,.45),.075 if calm else .131)
        for tick in range(8):
            add(start+tick*beat/2+.007,sample('hat',0,.2),.057 if tick%2 else .025)
    progress(29,'Đang ghép giai điệu và giọng tổng hợp' if cues else 'Đang phối nhạc không lời')
    for line,(start,end,text) in enumerate(cues):
        words=re.findall(r'[^\W\d_]+',text)
        hook=line%8>=4
        weights=[1]*len(words)
        if len(words)==7:
            weights=[1,.72,1.28,1,.65,1.15,2.2]
        else:
            weights[-1]=1.65
        unit=(end-start)*.95/sum(weights)
        pos=start
        for idx,word in enumerate(words):
            duration=unit*weights[idx]
            note=hooks[int((pos+.001)/bar)%4][(idx+(2 if hook else 0))%7]+shift
            if hook:
                note=((64,67,69,67,64,60,64),(67,69,71,69,67,62,67),
                      (69,67,64,60,64,67,69),(67,64,62,59,62,64,64))[int((pos+.001)/bar)%4][idx%7]+shift
            else:
                note-=12
            sound=syllable(word,note,duration,rng)
            add(pos,sound,.34)
            add(pos+beat*.75,sound,.046)
            add(pos+beat*1.5,sound,.02)
            pos+=duration
    progress(45,'Đang cân bằng âm lượng')
    pcm=array('h',(round(31000*tanh(v*1.25)*min(1,(len(bus)-i)/(RATE*1.5))) for i,v in enumerate(bus)))
    if sys.byteorder=='big':
        pcm.byteswap()
    with wave.open(str(path),'wb') as wav:
        wav.setparams((1,2,RATE,0,'NONE','NONE'))
        wav.writeframes(pcm.tobytes())
