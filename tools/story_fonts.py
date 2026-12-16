"""Optional rebuild with fonttools and Debian fonts-dejavu-core. No runtime dependencies."""
from base64 import b64encode
from io import BytesIO
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

target = Path(__file__).resolve().parents[1]/'dist/story/fonts'
target.mkdir(exist_ok=True)
for name, family, weight in (('DejaVuSans','StorySans','Regular'),
                             ('DejaVuSans-Bold','StorySans','Bold'),
                             ('DejaVuSerif-Bold','StorySerif','Bold')):
    font = TTFont('/usr/share/fonts/truetype/dejavu/'+name+'.ttf')
    if name == 'DejaVuSans':
        (target/'LICENSE.txt').write_text('\n'.join(line.rstrip() for line in font['name'].getDebugName(13).strip().splitlines())+'\n')
    options = subset.Options()
    options.name_IDs = [0,1,2,3,4,5,6,13,14,16,17]
    options.hinting = False
    options.drop_tables += ['FFTM']
    selection = subset.Subsetter(options=options)
    selection.populate(unicodes=list(range(32,384))+list(range(0x1a0,0x1a2))+
        [0x1af,0x1b0]+list(range(0x300,0x370))+list(range(0x1e00,0x1f00))+
        list(range(0x2000,0x2070))+list(range(0x20a0,0x20d0))+[0x2192,0x2212,0x2605,0x2713])
    selection.subset(font)
    assert set(range(0x1ea0,0x1efa)).issubset(font.getBestCmap())
    for record in font['name'].names:
        label = {1:family,2:weight,3:family+'-'+weight,4:family+' '+weight,6:family+'-'+weight,
                 16:family,17:weight}.get(record.nameID)
        if label:
            record.string = label.encode(record.getEncoding())
    buf = BytesIO()
    font.save(buf)
    data = b64encode(buf.getvalue()).decode('ascii')
    (target/(family+weight+'.mjs')).write_text("// Vietnamese subset of "+name+" — see LICENSE.txt\nexport default '"+data+"';\n")
