#!/usr/bin/env python3
"""Draws the starship tile pack: indexed PNGs + tilepack.json, all original, all from this code.
usage: build.py <package-dir>/tilepack [sheet.png]   (needs Pillow)"""
import json, os, random, sys, math
from PIL import Image, ImageDraw

out = sys.argv[1]
T = 64
os.makedirs(out, exist_ok=True)
imgs = {}

def hexc(h, a=255):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), a)

def ramp(*c):
    return [hexc(x) for x in c]

STEEL = ramp('#151b27', '#242e40', '#34425a', '#48597a', '#6d81a3')
PLATE = ramp('#1b2330', '#2b3648', '#3a4a61', '#4d6079', '#7288a3')
CORR = ramp('#22252e', '#373c4a', '#4c5364', '#646d81', '#8f99ad')
AMBER = ramp('#4a2708', '#8a4b0e', '#d07f1b', '#f2b04a', '#ffe3a0')
TEAL = ramp('#06262b', '#0d4a50', '#15808a', '#35c2c4', '#a6f3ee')
CARPET = ramp('#241f3d', '#332c56', '#443a70', '#57498a', '#7b6cb0')
SICK = ramp('#5d7077', '#8aa0a5', '#b3c6c8', '#d3e1e0', '#f1f8f6')
GRATE = ramp('#07090d', '#141a20', '#2c3439', '#4b565c', '#7d8a8f')
BAY = ramp('#25282c', '#3a3f45', '#50575e', '#687078', '#8d969d')
LIFT = ramp('#1f2a2e', '#2f4147', '#425a61', '#5b777e', '#86a4aa')
TUBE = ramp('#10150f', '#1f2b1e', '#33422e', '#4c5d40', '#73855c')
WARP = ramp('#050d1c', '#0a2140', '#103e6e', '#1d73ad', '#69d0f0')
CMD = ramp('#131a2c', '#1f2a45', '#2c3b5e', '#3d5079', '#5f78a6')

def canvas(w=T, h=T, c=(0, 0, 0, 0)):
    im = Image.new('RGBA', (w, h), c)
    return im, im.load()

def noise_fill(px, w, h, r, base, rng, p=0.12):
    for y in range(h):
        for x in range(w):
            v = rng.random()
            px[x, y] = r[base - 1] if v < p else r[base + 1] if v > 1 - p * 0.6 else r[base]

def rect(px, x0, y0, x1, y1, c, w=T, h=T):
    for y in range(y0, y1):
        for x in range(x0, x1):
            px[x % w, y % h] = c

def plates(r, size, seed, rivet=True, grip=False):
    im, px = canvas(); rng = random.Random(seed)
    noise_fill(px, T, T, r, 2, rng, 0.09)
    for gy in range(0, T, size):
        for gx in range(0, T, size):
            tone = rng.choice([0, 0, 1, -1])
            for y in range(size):
                for x in range(size):
                    if tone and rng.random() < 0.55: px[gx+x, gy+y] = r[2+tone]
            rect(px, gx, gy, gx+size, gy+1, r[3]); rect(px, gx, gy, gx+1, gy+size, r[3])
            rect(px, gx, gy+size-1, gx+size, gy+size, r[0]); rect(px, gx+size-1, gy, gx+size, gy+size, r[0])
            if rivet:
                for cx, cy in ((3, 3), (size-5, 3), (3, size-5), (size-5, size-5)):
                    px[gx+cx, gy+cy] = r[4]; px[gx+cx+1, gy+cy+1] = r[0]
            if grip:
                for y in range(7, size-6, 5):
                    for x in range(7, size-7, 6):
                        o = 3 if (y // 5) % 2 else 0
                        px[gx+x+o, gy+y] = r[3]; px[gx+x+o+1, gy+y-1] = r[3]; px[gx+x+o+1, gy+y+1] = r[1]
            for _ in range(2):
                x, y, n = rng.randrange(4, size-9), rng.randrange(4, size-4), rng.randrange(3, 7)
                for i in range(n): px[gx+x+i, gy+y] = r[3]
    return im

def corridor():
    im, px = canvas(); rng = random.Random(3)
    noise_fill(px, T, T, CORR, 2, rng, 0.1)
    for g in range(0, T, 32):
        rect(px, g, 0, g+1, T, CORR[0]); rect(px, g+1, 0, g+2, T, CORR[3])
        rect(px, 0, g, T, g+1, CORR[0]); rect(px, 0, g+1, T, g+2, CORR[3])
        for h in range(0, T, 32):
            # inset panel with chamfered corners
            a, b = g+6, h+6
            for i in range(20):
                px[a+i, b] = CORR[1]; px[a+i, b+19] = CORR[3]; px[a, b+i] = CORR[1]; px[a+19, b+i] = CORR[3]
            for cx, cy in ((a, b), (a+19, b), (a, b+19), (a+19, b+19)): px[cx, cy] = CORR[2]
            # guide light
            rect(px, a+8, b+9, a+12, b+11, TEAL[2]); px[a+9, b+9] = TEAL[4]; px[a+10, b+9] = TEAL[3]
    return im

def carpet():
    im, px = canvas(); rng = random.Random(4)
    noise_fill(px, T, T, CARPET, 2, rng, 0.22)
    for y in range(T):
        for x in range(T):
            d = abs((x % 16) - 8) + abs((y % 16) - 8)
            if d == 8 and (x + y) % 2 == 0: px[x, y] = CARPET[3]
            if d == 2: px[x, y] = CARPET[1]
            if d == 0: px[x, y] = AMBER[2]
    return im

def sickbay():
    im, px = canvas(); rng = random.Random(5)
    noise_fill(px, T, T, SICK, 3, rng, 0.07)
    for y in range(T):
        for x in range(T):
            if x % 16 == 0 or y % 16 == 0: px[x, y] = SICK[1]
            elif x % 16 == 1 or y % 16 == 1: px[x, y] = SICK[4]
    for gx, gy in ((24, 24), (56, 56)):
        rect(px, gx-1, gy-4, gx+2, gy+5, TEAL[2]); rect(px, gx-4, gy-1, gx+5, gy+2, TEAL[2]); px[gx, gy] = TEAL[4]
    return im

def grating():
    im, px = canvas(); rng = random.Random(6)
    for y in range(T):
        for x in range(T):
            # pipes glimpsed under the bars
            c = GRATE[0]
            if 10 <= y % 32 <= 15: c = [AMBER[0], AMBER[1], AMBER[2], AMBER[1], AMBER[0], AMBER[0]][y % 32 - 10]
            if 24 <= y % 32 <= 27: c = [TEAL[0], TEAL[2], TEAL[1], TEAL[0]][y % 32 - 24]
            if x % 6 == 0: c = GRATE[3]
            elif x % 6 == 1: c = GRATE[2]
            if y % 8 == 0: c = GRATE[4] if x % 6 == 0 else GRATE[3]
            elif y % 8 == 1: c = GRATE[1]
            px[x, y] = c
    for g in (0, 32):
        rect(px, g, 0, g+2, T, GRATE[2]); rect(px, g, 0, g+1, T, GRATE[4])
    return im

def bay():
    im = plates(BAY, 32, 7, rivet=True); px = im.load()
    # hazard band and landing marks
    for y in range(28, 34):
        for x in range(T):
            px[x, y] = AMBER[2] if ((x + y) // 5) % 2 else GRATE[1]
    rect(px, 0, 27, T, 28, GRATE[0]); rect(px, 0, 34, T, 35, GRATE[0])
    rng = random.Random(9)
    for _ in range(10):
        x, y = rng.randrange(T), rng.randrange(40, 60)
        for dx in range(rng.randrange(2, 7)):
            for dy in range(2): px[(x+dx) % T, y+dy] = BAY[1]
    return im

def lift():
    im, px = canvas(); rng = random.Random(8)
    noise_fill(px, T, T, LIFT, 2, rng, 0.06)
    for g in range(0, T, 32):
        for h in range(0, T, 32):
            for y in range(32):
                for x in range(32):
                    d = math.hypot(x - 15.5, y - 15.5)
                    if 12 <= d < 13.2: px[g+x, h+y] = TEAL[3]
                    elif 13.2 <= d < 14.3: px[g+x, h+y] = LIFT[0]
                    elif 7 <= d < 8: px[g+x, h+y] = TEAL[2]
                    elif d < 3: px[g+x, h+y] = TEAL[4] if d < 1.6 else TEAL[3]
                    elif (x + y) % 4 == 0 and d < 12: px[g+x, h+y] = LIFT[1]
    return im

def tube():
    im, px = canvas(); rng = random.Random(10)
    noise_fill(px, T, T, TUBE, 1, rng, 0.15)
    for x in range(T):
        for y in range(T):
            m = x % 16
            if m in (0, 1): px[x, y] = TUBE[3 + (m == 0)]
            elif m == 2: px[x, y] = TUBE[0]
            if y % 32 in (6, 7): px[x, y] = [AMBER[2], AMBER[1]][y % 32 - 6]
            if y % 32 in (20, 21, 22): px[x, y] = [TEAL[3], TEAL[2], TEAL[0]][y % 32 - 20]
            if m == 8 and y % 8 == 3: px[x, y] = TUBE[4]
    return im

def warp():
    im, px = canvas()
    for y in range(T):
        for x in range(T):
            u, v = x % 32, y % 32
            d = math.hypot(u - 15.5, v - 15.5)
            s = math.sin(d * 0.75) * 0.5 + 0.5
            i = 0 if s < 0.25 else 1 if s < 0.6 else 2 if s < 0.88 else 3
            if (x + y) % 2 and 0.55 < s < 0.65: i = 2
            px[x, y] = WARP[i]
            if u == 0 or v == 0: px[x, y] = GRATE[2]
            if u in (1,) or v in (1,): px[x, y] = WARP[0]
    return im

def command():
    im = plates(CMD, 32, 11, rivet=False); px = im.load()
    for g in range(0, T, 32):
        for i in range(8, 24):
            for (a, b) in ((i, 8), (i, 23), (8, i), (23, i)):
                if i < 12 or i > 19: px[a + g, b] = AMBER[2]; px[a + g, b + 32] = AMBER[2]
    return im

def stars():
    im, px = canvas(); rng = random.Random(12)
    for y in range(T):
        for x in range(T):
            n = math.sin(x * math.pi / 32) * math.cos(y * math.pi / 32 + 1) + math.sin((x + 2 * y) * math.pi / 32) * 0.6
            px[x, y] = hexc('#04060f') if n < 0.1 else hexc('#0a0f24') if n < 0.75 else hexc('#171442')
    for _ in range(85):
        x, y = rng.randrange(T), rng.randrange(T)
        px[x, y] = rng.choice([hexc('#4f6190'), hexc('#8da5d8'), hexc('#dce9ff'), hexc('#ffe3a0')])
    for _ in range(5):
        x, y = rng.randrange(2, T-2), rng.randrange(2, T-2)
        px[x, y] = hexc('#ffffff')
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)): px[x+dx, y+dy] = hexc('#6f8fd0')
    return im

terrain = {
    'cave': ('plating', plates(PLATE, 32, 1, grip=True)),
    'catacomb': ('corridor', corridor()),
    'ruins': ('quarters', carpet()),
    'snow': ('sickbay', sickbay()),
    'sewer': ('grating', grating()),
    'sand': ('shuttlebay', bay()),
    'rock': ('turbolift', lift()),
    'swamp': ('jefferies', tube()),
    'lava': ('warp-floor', warp()),
    'deep': ('command', command()),
    'sky': ('viewscreen', stars()),
}

# ---- walls and doors (pieces)
def wall(vertical):
    w, h = T, 7
    im, px = canvas(w, h)
    rows = [STEEL[0], STEEL[4], STEEL[3], STEEL[2], STEEL[2], STEEL[1], STEEL[0]]
    for x in range(w):
        for y in range(h):
            c = rows[y]
            if x % 16 == 0 and 0 < y < 6: c = STEEL[0]
            elif x % 16 == 1 and 0 < y < 6: c = STEEL[4]
            if y == 3 and 6 <= x % 16 <= 10: c = TEAL[3] if x % 16 == 8 else TEAL[2]
            px[x, y] = c
    return im.transpose(Image.Transpose.TRANSPOSE) if vertical else im

def door(vertical, sealed):
    w, h = 32, 9
    im, px = canvas(w, h)
    r = ramp('#3d0a0c', '#7d1519', '#c4332f', '#f06a52', '#ffd0b8') if sealed else STEEL
    for x in range(w):
        for y in range(h):
            c = r[2]
            if y in (0, h-1): c = r[0]
            elif y == 1: c = r[4]
            elif y == h-2: c = r[1]
            if sealed and 2 <= y <= h-3 and ((x + y) // 4) % 2: c = AMBER[3]
            gap = 0 if sealed else 9
            if abs(x - 15.5) < gap: c = (0, 0, 0, 0)
            elif not sealed and abs(x - 15.5) < gap + 2 and 1 < y < h-2: c = TEAL[3]
            if sealed and x in (15, 16): c = r[0]
            px[x, y] = c
    return im.transpose(Image.Transpose.TRANSPOSE) if vertical else im

pieces = {
    'wall-h': ('walls/bulkhead-h', wall(False)), 'wall-v': ('walls/bulkhead-v', wall(True)),
    'door-h': ('walls/door-open-h', door(False, False)), 'door-v': ('walls/door-open-v', door(True, False)),
    'door-sealed-h': ('walls/door-sealed-h', door(False, True)), 'door-sealed-v': ('walls/door-sealed-v', door(True, True)),
}

# ---- sprites
OUT = hexc('#0b0d14')
def outline(im):
    w, h = im.size; src = im.load(); o = im.copy(); px = o.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] == 0 and any(0 <= x+dx < w and 0 <= y+dy < h and src[x+dx, y+dy][3] == 255 and src[x+dx, y+dy] != OUT for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))):
                px[x, y] = OUT
    return o

def crew(body, hair, skin, trim=AMBER[3], kit=None, long=False):
    im, px = canvas(18, 30)
    b = ramp(*body)
    def R(x0, y0, x1, y1, c):
        for y in range(y0, y1):
            for x in range(x0, x1): px[x, y] = c
    sk, skd = hexc(skin[0]), hexc(skin[1])
    hr, hrl = hexc(hair[0]), hexc(hair[1])
    R(6, 3, 12, 11, sk); R(11, 4, 12, 11, skd)
    R(5, 1, 13, 4, hr); R(6, 1, 10, 2, hrl); R(5, 4, 6, 7, hr); R(12, 4, 13, 7, hr)
    if long: R(4, 3, 6, 13, hr); R(12, 3, 14, 13, hr)
    px[7, 6] = OUT; px[10, 6] = OUT; px[8, 9] = skd; px[9, 9] = skd
    R(7, 11, 11, 12, skd)
    R(4, 12, 14, 21, b[2]); R(4, 12, 14, 13, b[3]); R(11, 13, 14, 21, b[1])
    R(8, 12, 10, 21, b[0]); R(4, 19, 14, 20, hexc('#14161d')); px[8, 19] = trim; px[9, 19] = trim
    R(2, 13, 4, 20, b[3]); R(14, 13, 16, 20, b[1]); R(2, 20, 4, 22, sk); R(14, 20, 16, 22, skd)
    px[6, 14] = trim; px[6, 15] = trim; px[5, 15] = trim; px[7, 15] = trim
    R(2, 18, 4, 19, trim); R(14, 18, 16, 19, trim)
    legs, legd = hexc('#2b303d'), hexc('#1d212b')
    R(5, 21, 9, 27, legs); R(9, 21, 13, 27, legd)
    R(4, 27, 9, 29, hexc('#14161d')); R(9, 27, 14, 29, hexc('#14161d')); px[5, 27] = hexc('#4a5163')
    if kit: R(13, 19, 17, 24, hexc(kit)); px[14, 20] = hexc('#ffffff')
    return outline(im)

def canvas_draw(w, h):
    im = Image.new('RGBA', (w, h)); return im, ImageDraw.Draw(im)

def warp_core():
    im, d = canvas_draw(30, 66)
    d.ellipse((1, 54, 28, 65), STEEL[1], OUT); d.ellipse((3, 52, 26, 61), STEEL[3], STEEL[0])
    d.rectangle((8, 6, 21, 56), WARP[2], OUT)
    for x, c in zip(range(9, 21), [WARP[1], WARP[2], WARP[3], WARP[4], hexc('#e8fdff'), hexc('#ffffff'), hexc('#e8fdff'), WARP[4], WARP[3], WARP[3], WARP[2], WARP[1]]):
        d.line((x, 7, x, 55), c)
    for y in range(12, 54, 8):
        d.rectangle((5, y, 24, y+3), STEEL[2], OUT); d.line((6, y+1, 23, y+1), STEEL[4])
    d.rectangle((6, 28, 23, 35), AMBER[2], OUT); d.line((7, 29, 22, 29), AMBER[4]); d.ellipse((12, 30, 17, 34), hexc('#ffffff'), AMBER[1])
    d.ellipse((4, 0, 25, 10), STEEL[3], OUT); d.ellipse((8, 2, 21, 7), STEEL[4], STEEL[1])
    return im

def console(screen=TEAL):
    im, d = canvas_draw(28, 26)
    d.polygon([(2, 12), (25, 12), (27, 25), (0, 25)], STEEL[2], OUT)
    d.line((3, 13, 24, 13), STEEL[4])
    d.polygon([(4, 1), (23, 1), (25, 13), (2, 13)], STEEL[1], OUT)
    d.polygon([(6, 3), (21, 3), (22, 11), (5, 11)], screen[0])
    for i, w in enumerate((10, 6, 12)):
        d.line((7, 4+i*2, 7+w, 4+i*2), screen[3])
    d.rectangle((17, 6, 20, 9), AMBER[3]); d.point((8, 10), screen[4])
    for x, c in zip(range(5, 23, 4), [AMBER[3], screen[3], hexc('#e05a4f'), screen[4], AMBER[2]]): d.rectangle((x, 17, x+1, 18), c)
    return im

def chair():
    im, d = canvas_draw(22, 28)
    d.rectangle((9, 19, 12, 24), STEEL[1], OUT); d.ellipse((4, 22, 17, 27), STEEL[2], OUT)
    d.rounded_rectangle((4, 0, 17, 18), 4, CARPET[2], OUT); d.rectangle((7, 3, 14, 13), CARPET[3]); d.line((8, 3, 13, 3), CARPET[4])
    d.rectangle((1, 12, 5, 20), STEEL[3], OUT); d.rectangle((16, 12, 20, 20), STEEL[3], OUT); d.point((3, 14), AMBER[3]); d.point((18, 14), TEAL[3])
    d.rectangle((4, 16, 17, 20), CARPET[1], OUT)
    return im

def viewscreen():
    im, d = canvas_draw(44, 28)
    d.rounded_rectangle((0, 0, 43, 25), 5, STEEL[2], OUT); d.rectangle((3, 3, 40, 22), hexc('#04060f'), STEEL[0])
    rng = random.Random(2)
    for _ in range(26): d.point((rng.randrange(5, 39), rng.randrange(5, 21)), rng.choice([hexc('#8da5d8'), hexc('#ffffff'), hexc('#4f6190')]))
    d.ellipse((22, 7, 35, 20), hexc('#b5652a')); d.arc((22, 7, 35, 20), 100, 260, hexc('#f2b04a')); d.line((18, 16, 39, 10), hexc('#e9cfa0'))
    d.line((14, 26, 29, 26), STEEL[4])
    return im

def biobed():
    im, d = canvas_draw(30, 30)
    d.rectangle((3, 0, 26, 10), STEEL[2], OUT); d.rectangle((5, 2, 24, 8), TEAL[0])
    pts = [(6, 6), (10, 6), (12, 3), (14, 8), (16, 5), (23, 5)]
    d.line(pts, hexc('#6dff9a'))
    d.rounded_rectangle((1, 12, 28, 24), 4, SICK[3], OUT); d.rectangle((4, 14, 11, 20), SICK[4], SICK[1]); d.rectangle((13, 13, 26, 22), TEAL[2]); d.line((14, 14, 25, 14), TEAL[4])
    d.rectangle((6, 24, 9, 29), STEEL[2], OUT); d.rectangle((20, 24, 23, 29), STEEL[2], OUT)
    return im

def shuttle():
    im, d = canvas_draw(84, 48)
    d.polygon([(10, 30), (4, 41), (30, 41), (34, 33)], STEEL[1], OUT)
    d.rounded_rectangle((2, 36, 46, 45), 4, STEEL[2], OUT); d.ellipse((3, 37, 12, 44), TEAL[4], TEAL[1]); d.line((14, 38, 43, 38), STEEL[4])
    d.polygon([(6, 8), (52, 5), (70, 12), (81, 25), (80, 33), (66, 37), (8, 37), (3, 28), (3, 14)], SICK[2], OUT)
    d.polygon([(8, 10), (51, 7), (66, 13), (12, 15)], SICK[4])
    d.polygon([(5, 30), (79, 30), (66, 35), (9, 35)], SICK[1])
    d.polygon([(54, 11), (68, 15), (76, 24), (56, 24)], TEAL[1], OUT); d.line((57, 14, 66, 17), TEAL[4]); d.line((58, 17, 63, 18), TEAL[3])
    d.rounded_rectangle((28, 14, 45, 29), 3, SICK[3], SICK[0]); d.line((36, 15, 36, 28), SICK[0])
    d.rectangle((8, 25, 25, 27), AMBER[2]); d.rectangle((48, 27, 76, 28), AMBER[2])
    for x in (10, 15, 20): d.rectangle((x, 17, x+2, 21), SICK[0])
    d.ellipse((14, 0, 26, 9), STEEL[3], OUT); d.ellipse((17, 2, 23, 6), hexc('#e05a4f'))
    return im

def transporter():
    im, d = canvas_draw(30, 58)
    for i in range(30):
        a = int(70 * (1 - abs(i - 14.5) / 15))
        d.line((i, 6, i, 48), (120, 230, 240, a))
    d.ellipse((0, 40, 29, 57), STEEL[2], OUT); d.ellipse((3, 42, 26, 54), TEAL[2], TEAL[0]); d.ellipse((8, 44, 21, 52), TEAL[4], TEAL[3])
    d.ellipse((2, 0, 27, 13), STEEL[3], OUT); d.ellipse((7, 3, 22, 10), TEAL[3], TEAL[1])
    rng = random.Random(3)
    for _ in range(14): d.point((rng.randrange(6, 24), rng.randrange(14, 42)), hexc('#e8fdff'))
    return im

def ladder():
    im, d = canvas_draw(22, 31)
    d.ellipse((0, 19, 21, 30), hexc('#05070a'), AMBER[2])
    for x in (5, 15): d.rectangle((x, 0, x+2, 25), STEEL[3], OUT)
    for y in range(3, 24, 5): d.rectangle((7, y, 15, y+2), STEEL[4], OUT)
    return im

def liftdoor():
    im, d = canvas_draw(24, 32)
    d.rounded_rectangle((0, 0, 23, 31), 6, STEEL[2], OUT)
    d.rectangle((3, 8, 20, 29), LIFT[1], OUT)
    d.rectangle((4, 9, 11, 28), LIFT[3]); d.rectangle((13, 9, 19, 28), LIFT[2]); d.line((12, 9, 12, 29), OUT)
    d.line((5, 10, 5, 27), LIFT[4]); d.line((14, 10, 14, 27), LIFT[3])
    d.rectangle((7, 2, 16, 5), TEAL[0], OUT); d.point((9, 4), TEAL[4]); d.point((12, 3), TEAL[4]); d.point((14, 4), TEAL[3])
    return im

def crates():
    im, d = canvas_draw(30, 30)
    def box(x, y, w, h, r):
        d.rectangle((x, y, x+w, y+h), r[2], OUT); d.rectangle((x+1, y+1, x+w-1, y+4), r[3]); d.rectangle((x+w//2-3, y+7, x+w//2+3, y+9), r[0])
    box(0, 13, 17, 16, BAY); box(17, 17, 12, 12, AMBER); box(4, 0, 17, 13, TEAL)
    return im

def plant():
    im, d = canvas_draw(28, 38)
    d.polygon([(6, 26), (21, 26), (19, 37), (8, 37)], STEEL[3], OUT)
    g = ramp('#0e3320', '#1d6234', '#37984a', '#78cf6b')
    for cx, cy, r in ((9, 17, 9), (19, 16, 9), (14, 9, 10), (14, 21, 8)):
        d.ellipse((cx-r, cy-r, cx+r, cy+r), g[1], g[0]); d.ellipse((cx-r+2, cy-r+1, cx+r-4, cy+r-5), g[2])
    for x, y in ((9, 7), (18, 12), (7, 17), (15, 4)): d.point((x, y), g[3])
    d.point((20, 19), hexc('#ff8fb0')); d.point((8, 12), hexc('#ffe06a'))
    return im

def table():
    im, d = canvas_draw(30, 28)
    d.rectangle((13, 14, 16, 25), STEEL[1], OUT); d.ellipse((7, 21, 22, 27), STEEL[2], OUT)
    d.ellipse((0, 3, 29, 19), STEEL[3], OUT); d.ellipse((3, 5, 26, 15), STEEL[4])
    d.ellipse((7, 6, 14, 11), SICK[4], SICK[1]); d.ellipse((17, 8, 23, 13), SICK[4], SICK[1]); d.point((10, 8), AMBER[2]); d.point((20, 10), hexc('#78cf6b'))
    return im

def bunk():
    im, d = canvas_draw(28, 32)
    for y in (0, 15):
        d.rectangle((0, y, 27, y+14), STEEL[2], OUT); d.rectangle((2, y+5, 25, y+11), CARPET[3], CARPET[0]); d.rectangle((3, y+4, 10, y+9), SICK[4], SICK[1])
    d.point((24, 2), AMBER[3]); d.point((24, 17), TEAL[3])
    return im

def rack():
    im, d = canvas_draw(28, 46)
    d.rectangle((0, 0, 27, 45), STEEL[1], OUT)
    rng = random.Random(5)
    for y in range(4, 42, 6):
        d.rectangle((3, y, 24, y+3), STEEL[0])
        for x in range(5, 23, 3): d.rectangle((x, y+1, x+1, y+2), rng.choice([TEAL[3], TEAL[2], AMBER[3], TEAL[4], hexc('#e05a4f')]))
    d.line((1, 1, 26, 1), STEEL[4])
    return im

def beacon():
    im, d = canvas_draw(20, 27)
    for r, a in ((9, 30), (7, 50), (5, 80)): d.ellipse((10-r, 9-r, 10+r, 9+r), (255, 40, 30, a))
    d.rectangle((8, 13, 12, 23), STEEL[2], OUT); d.ellipse((4, 20, 16, 26), STEEL[2], OUT)
    d.rounded_rectangle((6, 3, 14, 15), 3, hexc('#e0241c'), OUT); d.rectangle((8, 6, 9, 10), hexc('#ffb3a8')); d.line((12, 7, 12, 12), hexc('#8d0d0a'))
    return im

SK1, SK2, SK3 = ('#e8b592', '#bd8465'), ('#a56b48', '#7a4a30'), ('#f0c8a8', '#c9977a')
sprites = {
    'you': crew(('#3f2a05', '#7c520c', '#c48a17', '#e9b844'), ('#3a2418', '#6b4630'), SK1, trim=hexc('#fff2b8')),
    'party': crew(('#0b2340', '#14477e', '#2375bd', '#57a6e4'), ('#14161d', '#3b4253'), SK2, kit='#7d8a8f'),
    'npc': crew(('#3c0f12', '#74191d', '#b33034', '#db6055'), ('#7b3a16', '#c2702e'), SK3, long=True),
    'crew-science': crew(('#0b2340', '#14477e', '#2375bd', '#57a6e4'), ('#14161d', '#3b4253'), SK2, kit='#7d8a8f'),
    'crew-medical': crew(('#06322e', '#0f6459', '#1aa08b', '#59d6c0'), ('#8c6a2a', '#d8ae5a'), SK3, kit='#e05a4f', long=True),
    'crew-security': crew(('#3c0f12', '#74191d', '#b33034', '#db6055'), ('#14161d', '#3b4253'), SK1, kit='#3b4253'),
    'crew-engineering': crew(('#3d1d05', '#7d3d0a', '#c96a14', '#f09b45'), ('#7b3a16', '#c2702e'), SK2, kit='#f2b04a'),
    'crew-ops': crew(('#24163f', '#47297a', '#7047b5', '#9f7be0'), ('#2a1a12', '#57382a'), SK1, long=True),
    'warp-core': warp_core(), 'console': console(), 'console-amber': console(AMBER), 'chair': chair(), 'viewer': viewscreen(),
    'biobed': biobed(), 'shuttle': shuttle(), 'transporter': transporter(), 'ladder': ladder(), 'turbolift': liftdoor(),
    'crates': crates(), 'plant': plant(), 'table': table(), 'bunk': bunk(), 'rack': rack(), 'beacon': beacon(),
}

def save(im, name):
    p = os.path.join(out, name + '.png'); os.makedirs(os.path.dirname(p), exist_ok=True)
    q = im.quantize(colors=128, method=Image.Quantize.FASTOCTREE)
    q.save(p, optimize=True)
    imgs[name] = im
    return name + '.png'

man = {'format': 1, 'name': 'Starship', 'author': 'WaypointMU', 'tile': 64, 'cell': 32,
       'terrain': {}, 'aliases': {}, 'pieces': {}, 'sprites': {}, 'sprite': {}}
for mat, (name, im) in terrain.items():
    man['terrain'][mat] = save(im, 'terrain/' + name)
    man['aliases'][name] = mat
for k, (name, im) in pieces.items(): man['pieces'][k] = save(im, name)
for k, im in sprites.items():
    folder = 'crew/' if k in ('you', 'party', 'npc') or k.startswith('crew-') else 'props/'
    man['sprites'][k] = save(im, folder + k)
    man['sprite'][k] = {'anchor': [im.width // 2, im.height - 2]}
json.dump(man, open(os.path.join(out, 'tilepack.json'), 'w'), indent=1)

if len(sys.argv) > 2:
    S = 3; W = 1560
    sheet = Image.new('RGBA', (W, 2000), (8, 11, 20, 255)); d = ImageDraw.Draw(sheet)
    x = y = 16; rowh = 0
    for name, im in imgs.items():
        s = 2 if name.startswith('terrain') else 3
        t = im.resize((im.width*s, im.height*s), Image.NEAREST); w = max(t.width, len(name)*6) + 20
        if x + w > W: x = 16; y += rowh + 34; rowh = 0
        sheet.alpha_composite(t, (x, y+14)); d.text((x, y), name.split('/')[-1], fill=(150, 205, 215, 255))
        x += w; rowh = max(rowh, t.height)
    sheet.crop((0, 0, W, y + rowh + 40)).save(sys.argv[2])
print(len(imgs), 'pictures')
