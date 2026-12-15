#!/usr/bin/env python3
"""export.json (from export.html) -> indexed PNGs + world.json, and a preview sheet.
usage: build.py export.json <out-dir> <preview.png>"""
import json, base64, sys, os
from PIL import Image, ImageDraw
src, out, preview = sys.argv[1:4]
d = json.load(open(src))
ramps = d['ramps']
hx = lambda h: tuple(int(h[i:i+2], 16) for i in (1, 3, 5))
man = {'format': 1, 'tileSize': 64, 'cell': 32, 'pixelScale': 3, 'assets': {}}
imgs = {}
for a in d['assets']:
    pal = [(0, 0, 0)]; slots = {}
    for i, (slot, shade, ramp) in enumerate(a['pal'], 1):
        if slot == 'fixed':
            pal.append(hx(shade)); slots.setdefault('fixed', []).append(i)
        else:
            pal.append(hx(ramps[ramp][shade]))
            slots.setdefault(slot, {}).setdefault(str(shade), []).append(i)
    im = Image.frombytes('P', (a['w'], a['h']), base64.b64decode(a['data']))
    im.putpalette([c for rgb in pal for c in rgb])
    p = os.path.join(out, a['path']); os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, transparency=0, optimize=True)
    e = {'size': [a['w'], a['h']], 'anchor': a['anchor'], 'slots': slots}
    for k, v in a['extra'].items():
        if k not in ('rename', 'token'): e[k] = v
    man['assets'][a['path']] = e
    imgs[a['path']] = im
json.dump(man, open(os.path.join(out, 'world.json'), 'w'), indent=1)

def recolour(path, slot, ramp):
    im = imgs[path].copy(); pal = im.getpalette()
    for shade, idx in man['assets'][path]['slots'][slot].items():
        for i in idx: pal[i*3:i*3+3] = hx(ramps[ramp][int(shade)])
    im.putpalette(pal); im.info['transparency'] = 0; return im

S = 3; W = 1500
sheet = Image.new('RGB', (W, 2400), (8, 17, 32)); dr = ImageDraw.Draw(sheet)
x, y, rowh = 16, 16, 0
def put(im, label, s=S):
    global x, y, rowh
    im = im.convert('RGBA'); im = im.resize((im.width*s, im.height*s), Image.NEAREST)
    w = max(im.width, len(label)*6) + 18
    if x + w > W: x = 16; y += rowh + 34; rowh = 0
    sheet.paste(im, (x, y+16), im); dr.text((x, y), label, fill=(150, 205, 215))
    x += w; rowh = max(rowh, im.height)
def br():
    global x, y, rowh
    x = 16; y += rowh + 48; rowh = 0
last = None
for path, im in imgs.items():
    k = path.split('/')[0]
    if last and k != last: br()
    last = k
    im.info['transparency'] = 0
    put(im, path.split('/')[-1][:-4], 2 if k in ('terrain', 'walls', 'buildings') else 3)
br()
dr.text((16, y), 'SAME FILES, palette slots changed from code (no extra art):', fill=(94, 234, 212)); y += 24
put(recolour('buildings/tavern.png', 'roof', 'roofB'), 'tavern roof -> teal', 2)
put(recolour('buildings/tavern.png', 'roof', 'roofD'), 'tavern roof -> violet', 2)
for r in ('roofA', 'roofD', 'leaf'): put(recolour('tokens/ranger.png', 'cloth', r), 'ranger cloth -> ' + r)
for r in ('roofB', 'roofA'): put(recolour('tokens/mage.png', 'cloth', r), 'mage cloth -> ' + r)
put(recolour('props/boat.png', 'hull', 'roofA'), 'boat hull -> red')
sheet.crop((0, 0, W, y + rowh + 40)).save(preview)
print('assets:', len(imgs), ' non-seamless pixels per material:', d['seamless'])
