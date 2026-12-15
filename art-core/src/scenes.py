"""The composed preview scenes (../preview): placed symbols with a theme's colours baked in."""
import os, re

F = 'font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif"'
M = 'font-family="SF Mono,Menlo,Consolas,monospace"'
P = 64

# 12 x 8 cells: a town on the left and top, wilds in the middle, a dungeon on the right.
TER = dict(i='indoor', c='city', r='road', f='forest', g='field', h='hills', m='mountain', w='water', k='cave', d='desert', u='unknown')
GRID = [
 'f f . i c i . h m m . u',
 'f g g . r . . h h m k .',
 '. g i c r c i . h k k k',
 'w . c r r r c . . . k k',
 'w w i c r c i g g . k .',
 'w w . f r . . g . k k k',
 '. w f f r r r d d k . k',
 '. . f . . . r d d . k k',
]
NAMES = {}

def rooms():
    out = {}
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row.split()):
            if ch != '.': out[(x, y)] = TER[ch]
    return out

def use(syms, pal, resolve, id_, x, y, s=1, rot=0, text=None):
    l = syms[id_]
    m = resolve(l['svg'], pal)
    if text is not None: m = re.sub(r'>[^<>]*</text>', f'>{text}</text>', m)
    t = f'translate({x:g} {y:g})' + (f' rotate({rot})' if rot else '') + (f' scale({s:g})' if s != 1 else '')
    return f'<g transform="{t}">{m}</g>'

def words(x, y, t, size, fill, weight=500, anchor='start', font=F, extra=''):
    return f'<text x="{x}" y="{y}" {font} font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}" {extra}>{t}</text>'

def map_scene(u, pal, title, sub):
    R = rooms(); ox, oy = 84, 150
    pos = lambda c: (ox + c[0]*P, oy + c[1]*P)
    W, H = 2*ox + 11*P, oy + 7*P + 118
    out = [f'<rect width="{W}" height="{H}" rx="16" fill="{pal["bg"]}"/>']
    for gx in range(12):
        for gy in range(8):
            x, y = pos((gx, gy))
            out.append(f'<circle cx="{x}" cy="{y}" r="1.3" fill="{pal["line"]}"/>')
    out.append(words(32, 42, title, 20, pal['ink'], 650))
    out.append(words(32, 63, sub, 12.5, pal['ink_dim']))
    out.append(f'<rect x="32" y="76" width="34" height="3" rx="1.5" fill="{pal["accent"]}"/>')
    one = {((4, 6), (4, 7)), ((10, 2), (9, 2))}
    special = ((6, 3), (6, 4))
    skip = {((0, 0), (0, 1)), ((3, 3), (3, 4)), ((5, 3), (5, 4)), ((2, 2), (2, 3)), ((6, 3), (6, 4)), ((7, 4), (7, 5)), ((10, 3), (10, 4)), ((9, 5), (10, 6)), ((10, 6), (11, 6)), ((0, 3), (1, 4)), ((0, 4), (1, 5))}
    edges = []
    for (x, y) in R:
        for d in ((1, 0), (0, 1)):
            b = (x+d[0], y+d[1])
            if b in R and ((x, y), b) not in skip: edges.append(((x, y), b))
    diag = [((1, 0), (2, 1)), ((7, 1), (8, 2)), ((8, 2), (9, 1)), ((9, 1), (10, 2)), ((8, 4), (9, 5)), ((2, 6), (1, 5)), ((2, 2), (1, 1)), ((3, 5), (4, 4)), ((9, 6), (8, 7)), ((2, 7), (2, 6)), ((10, 5), (10, 5))]
    for a, b in diag:
        if a in R and b in R and a != b: edges.append((a, b))
    import math
    for a, b in edges:
        (x1, y1), (x2, y2) = pos(a), pos(b)
        dg = a[0] != b[0] and a[1] != b[1]
        ow = (a, b) in one or (b, a) in one
        if (b, a) in one: (x1, y1), (x2, y2) = (x2, y2), (x1, y1)
        rot = round(math.degrees(math.atan2(y2-y1, x2-x1)))
        sid = 'exit.oneway' if ow else 'exit.straight'
        if dg: sid += '.diagonal' if ow else ''; sid = 'exit.diagonal' if not ow else 'exit.oneway.diagonal'
        out.append(u(pal, sid, (x1+x2)/2, (y1+y2)/2, rot=rot))
    x1, y1 = pos(special[0]); x2, y2 = pos(special[1])
    out.append(u(pal, 'exit.special', (x1+x2)/2, (y1+y2)/2, rot=90))
    out.append(u(pal, 'exit.stub', pos((11, 6))[0]+31, pos((11, 6))[1], s=1))
    out.append(u(pal, 'exit.stub', pos((0, 4))[0]-31, pos((0, 4))[1], rot=180))
    cur = (4, 3)
    out.append(u(pal, 'state.current', *pos(cur)))
    for c, t in R.items(): out.append(u(pal, 'room.' + t, *pos(c)))
    unvisited = [(11, 6), (10, 7), (11, 7), (11, 5), (11, 2), (11, 3), (11, 0), (10, 4), (2, 7)]
    dark = [(9, 5), (10, 5), (9, 2)]
    for c in unvisited:
        if c in R: out.append(u(pal, 'state.unvisited', *pos(c)))
    for c in dark: out.append(u(pal, 'state.dark', *pos(c)))
    for c in [(3, 4), (7, 4), (2, 1), (6, 6)]:
        if c in R: out.append(u(pal, 'state.visited', *pos(c)))
    out.append(u(pal, 'state.selected', *pos((10, 2))))
    def door(kind, a, b):
        (x1, y1), (x2, y2) = pos(a), pos(b)
        out.append(u(pal, 'door.' + kind, (x1+x2)/2, (y1+y2)/2, s=.62 if kind == 'locked' else .72, rot=0 if y1 == y2 or kind == 'locked' else 90))
    door('open', (2, 4), (3, 4)); door('closed', (5, 2), (6, 2)); door('closed', (4, 0), (4, 1) if (4,1) in R else (3,0)); door('locked', (9, 2), (9, 3) if (9,3) in R else (9, 1))
    def mark(kind, c, dx, dy, s=.43, text=None):
        x, y = pos(c); out.append(u(pal, 'marker.' + kind, x+dx, y+dy, s=s))
        if text: out.append(u(pal, 'marker.badge.count', x+dx, y+dy, s=s, text=text))
    def vert(kind, c):
        x, y = pos(c); out.append(u(pal, kind, x-16, y+16, s=.4))
    vert('stairs.down', (10, 1)); vert('stairs.up', (10, 7)); vert('portal.in', (6, 4)); vert('portal.out', (7, 0))
    out.append(u(pal, 'marker.you', *pos(cur), s=.72))
    mark('party', (4, 4), 17, -17); mark('badge', (4, 4), -17, -17, .4, '3')
    mark('shop', (3, 2), 17, -17); mark('shop', (5, 0), 17, -17)
    mark('player', (5, 3) if (5,3) in R else (6,3), 17, -17)
    mark('player', (2, 3), 17, -17) if (2,3) in R else None
    mark('note', (8, 1) if (8,1) in R else (7,1), 17, -17)
    mark('mob', (10, 3), 17, -17); mark('mob', (9, 6), 17, -17); mark('badge', (9, 6), -17, -17, .4, '5'); mark('mob', (3, 6), 17, -17)
    mark('note', (8, 7), 17, -17)
    # legend
    y = H - 34; x = 40
    for sid, label in [('marker.you', 'You'), ('marker.party', 'Party'), ('marker.player', 'Player'), ('marker.mob', 'Mob'), ('marker.shop', 'Shop'), ('marker.note', 'Note'), ('door.locked', 'Locked'), ('stairs.down', 'Stairs'), ('state.dark', 'Dark')]:
        out.append(u(pal, sid, x, y, s=.42 if sid != 'door.locked' else .5))
        out.append(words(x+15, y+4, label, 11.5, pal['ink_dim']))
        x += 34 + 7.0*len(label) + 14
    return W, H, ''.join(out)

def room_kit(u, pal):
    W = 880; out = []
    ters = list(TER.values())
    out.append(words(32, 42, 'Rooms: every terrain', 20, pal['ink'], 650))
    out.append(words(32, 63, 'Each at 48, 24 and 16 px. Every colour is a theme slot.', 12.5, pal['ink_dim']))
    for i, t in enumerate(ters):
        x = 40 + (i % 4)*208; y = 100 + (i//4)*100
        out.append(f'<rect x="{x-12}" y="{y-12}" width="196" height="84" rx="12" fill="{pal["surface"]}" stroke="{pal["line"]}"/>')
        out.append(u(pal, 'room.'+t, x+29, y+27, s=48/40))
        out.append(u(pal, 'room.'+t, x+82, y+38, s=24/40))
        out.append(u(pal, 'room.'+t, x+114, y+42, s=16/40))
        out.append(words(x+68, y+12, t, 12.5, pal['ink'], 600))
    y0 = 436
    out.append(words(32, y0, 'States', 17, pal['ink'], 650))
    for i, (st, t) in enumerate([('current', 'city'), ('visited', 'forest'), ('unvisited', 'hills'), ('selected', 'water'), ('dark', 'cave')]):
        x = 110 + i*165; y = y0 + 78
        if st == 'current': out.append(u(pal, 'state.current', x, y, s=1.3))
        out.append(u(pal, 'room.'+t, x, y, s=1.3))
        if st != 'current': out.append(u(pal, 'state.'+st, x, y, s=1.3))
        else: out.append(u(pal, 'marker.you', x, y, s=.9))
        out.append(words(x, y+56, st, 12.5, pal['ink_dim'], 500, 'middle'))
    return W, 610, f'<rect width="{W}" height="610" rx="16" fill="{pal["bg"]}"/>' + ''.join(out)

def marker_kit(u, pal):
    W, H = 880, 640; out = [f'<rect width="{W}" height="{H}" rx="16" fill="{pal["bg"]}"/>']
    def head(y, t): out.append(words(32, y, t, 17, pal['ink'], 650))
    def cell(i, y, sid, label, big=1.0, text=None):
        x = 32 + i*138
        out.append(f'<rect x="{x}" y="{y}" width="126" height="128" rx="12" fill="{pal["surface"]}" stroke="{pal["line"]}"/>')
        ids = [(x+63, y+48, big), (x+48, y+92, 24/48), (x+80, y+92, 16/48)]
        for px, py, s in ids:
            out.append(u(pal, sid, px, py, s=s))
            if text: out.append(u(pal, 'marker.badge.count', px, py, s=s, text=text))
        out.append(words(x+63, y+119, label, 11.5, pal['ink_dim'], 500, 'middle'))
    head(42, 'Markers')
    for i, k in enumerate(['you', 'party', 'player', 'mob', 'shop', 'note']): cell(i, 60, 'marker.'+k, k)
    head(228, 'Doors, levels, count badge')
    for i, (sid, l) in enumerate([('door.open', 'door open'), ('door.closed', 'door closed'), ('door.locked', 'door locked'), ('stairs.up', 'stairs up'), ('stairs.down', 'stairs down'), ('marker.badge', 'count badge')]):
        cell(i, 246, sid, l, text='7' if sid == 'marker.badge' else None)
    head(414, 'In, out and exits')
    cell(0, 432, 'portal.in', 'in'); cell(1, 432, 'portal.out', 'out')
    x0 = 32 + 2*138
    out.append(f'<rect x="{x0}" y="432" width="540" height="186" rx="12" fill="{pal["surface"]}" stroke="{pal["line"]}"/>')
    def room(x, y, t='indoor'): out.append(u(pal, 'room.'+t, x, y))
    ax, ay = x0+54, 478
    out.append(u(pal, 'exit.straight', ax+32, ay)); room(ax, ay); room(ax+64, ay)
    out.append(words(ax+32, ay+46, 'exit', 11.5, pal['ink_dim'], 500, 'middle'))
    ax += 140
    out.append(u(pal, 'exit.diagonal', ax+32, ay+32, rot=45)); room(ax, ay, 'forest'); room(ax+64, ay+64, 'forest')
    out.append(words(ax+64, ay+10, 'diagonal', 11.5, pal['ink_dim'], 500, 'middle'))
    ax += 140
    out.append(u(pal, 'exit.oneway', ax+32, ay)); room(ax, ay, 'cave'); room(ax+64, ay, 'cave')
    out.append(words(ax+32, ay+46, 'one way', 11.5, pal['ink_dim'], 500, 'middle'))
    ax, ay = x0+54, 574
    out.append(u(pal, 'exit.special', ax+32, ay)); room(ax, ay, 'water'); room(ax+64, ay, 'water')
    out.append(words(ax+136, ay+4, 'special exit', 11.5, pal['ink_dim']))
    ax += 290
    out.append(u(pal, 'exit.stub', ax+31, ay)); room(ax, ay, 'unknown')
    out.append(words(ax+56, ay+4, 'unexplored exit', 11.5, pal['ink_dim']))
    return W, H, ''.join(out)

def widgets(u, w, pal):
    W, H = 1120, 640; c = pal; o = [f'<rect width="{W}" height="{H}" rx="16" fill="{c["bg"]}"/>']
    o.append(f'<rect x="20" y="20" width="700" height="600" rx="14" fill="{c["surface"]}" stroke="{c["line"]}"/>')
    L = [('accent', 'The Lantern Square'), ('ink', 'Rain ticks on the awnings of the night market. A lamplighter'), ('ink', 'works his way along the north wall, and the smell of fried'), ('ink', 'dough drifts over from a cart beside the dry fountain.'), ('ink_dim', 'Exits: north, east, south, west, down'), ('party', 'Mirela the cleric is here, counting out coins.'), ('mob', 'A cutpurse watches you from the arcade.'), ('', ''), ('ink_dim', '&gt; look board'), ('ink', 'Three notices are pinned to the board. The newest is still wet:'), ('shop', '  REWARD. 400 gold for whatever is living under the old cistern.'), ('', ''), ('note', '[Group] Tovin: I have the key, meet me at the stairs'), ('ink', 'You say, "Give me a minute, I want to buy torches first."'), ('ink', 'Mirela nods and shoulders her pack.')]
    for i, (k, t) in enumerate(L):
        if t: o.append(words(44, 66 + i*27, t, 14, c[k], 500, font=M))
    o.append(f'<rect x="36" y="540" width="668" height="64" rx="10" fill="{c["bg"]}" stroke="{c["accent"]}" stroke-opacity=".6"/>')
    o.append(words(54, 578, 'buy 5 torches', 14, c['ink'], font=M))
    X = 740
    def panel(y, h, title):
        o.append(f'<rect x="{X}" y="{y}" width="360" height="{h}" rx="14" fill="{c["surface"]}" stroke="{c["line"]}"/>')
        o.append(words(X+20, y+28, title, 11, c['ink_dim'], 650, extra='letter-spacing="1.6"'))
    def at(id_, x, y, s=1, width=None, text=None):
        m = u(pal, id_, x, y, s=s, text=text)
        if width is not None: m = re.sub(r'width="[\d.]+"', f'width="{width}"', m, count=1)
        o.append(m)
    panel(20, 152, 'VITALS')
    for i, (k, v, f) in enumerate([('hp', '412 / 520', .79), ('mp', '188 / 340', .55), ('mv', '96 / 104', .92)]):
        y = 66 + i*32
        at('icon.'+k, X+33, y+8, s=.5); at('bar.track', X+54, y); at('bar.'+k, X+54, y, width=round(236*f))
        o.append(words(X+342, y+12, v.split(' ')[0], 12, c['ink'], 600, 'end'))
    panel(184, 206, 'PARTY')
    for i, (ini, nm, d, hp, mp) in enumerate([('M', 'Mirela', 'Cleric 24', 158, 120), ('T', 'Tovin', 'Ranger 22', 74, 166)]):
        y = 226 + i*80; x = X+40
        at('party.card', x, y)
        at('party.card.initial', x, y, text=ini); at('party.card.name', x, y, text=nm); at('party.card.detail', x, y, text=d)
        at('party.card.hp', x, y, width=hp); at('party.card.mp', x, y, width=mp)
        if i == 0: at('party.leader', x+16, y+15, s=.48)
    panel(402, 218, '')
    tx, ty = X+12, 414
    at('tabs.strip', tx, ty, width=336)
    at('tab.active', tx+3, ty+3); at('tab.active.label', tx+3, ty+3)
    at('tab.idle.label', tx+87, ty+3, text='Group'); at('tab.idle.label', tx+171, ty+3, text='Public'); at('tab.idle.label', tx+248, ty+3, text='Tells')
    at('tab.unread', tx+160, ty+7); at('tab.unread.count', tx+160, ty+7)
    o.append(words(X+20, 478, 'Tovin', 12, c['note'], 650)); o.append(words(X+62, 478, 'I have the key, meet me at the stairs', 12, c['ink']))
    o.append(words(X+20, 500, 'Mirela', 12, c['party'], 650)); o.append(words(X+68, 500, 'on my way', 12, c['ink']))
    o.append(words(X+20, 540, 'INVENTORY', 11, c['ink_dim'], 650, extra='letter-spacing="1.6"'))
    items = ['weapon', 'armor', 'helmet', 'shield', 'potion', 'food', 'scroll', 'key', 'ring', 'gem', 'coins', 'bag', 'torch', 'misc']
    for i, k in enumerate(items):
        x = X + 36 + (i % 7)*48; y = 572 + (i//7)*0
        if i >= 7: y = 572
    for i, k in enumerate(items[:7] ):
        at('row.plate', X+36+i*48, 578, s=.95); at('item.'+k, X+36+i*48, 578, s=.66)
    return W, H + 0, ''.join(o)

def items_strip(u, pal):
    W, H = 880, 330; o = [f'<rect width="{W}" height="{H}" rx="16" fill="{pal["bg"]}"/>', words(32, 42, 'Inventory icons', 20, pal['ink'], 650)]
    items = ['weapon', 'armor', 'helmet', 'shield', 'potion', 'food', 'scroll', 'key', 'ring', 'gem', 'coins', 'bag', 'torch', 'misc']
    for i, k in enumerate(items):
        x = 32 + (i % 7)*118; y = 66 + (i//7)*130
        o.append(f'<rect x="{x}" y="{y}" width="108" height="118" rx="12" fill="{pal["surface"]}" stroke="{pal["line"]}"/>')
        for px, py, s in [(x+54, y+42, 1), (x+38, y+80, .5), (x+72, y+80, 16/48)]:
            o.append(u(pal, 'row.plate', px, py, s=s)); o.append(u(pal, 'item.'+k, px, py, s=s*.74))
        o.append(words(x+54, y+110, k, 11.5, pal['ink_dim'], 500, 'middle'))
    return W, H, ''.join(o)

def make(ALL, THEMES, resolve, studio, root):
    syms = {l['id']: l for k in ALL for l in ALL[k]}
    u = lambda pal, id_, x, y, s=1, rot=0, text=None: use(syms, pal, resolve, id_, x, y, s, rot, text)
    d = os.path.join(root, 'preview'); os.makedirs(d, exist_ok=True)
    scenes = {}
    for n, key, t in [('01-map-waypointmu', 'default', 'WaypointMU'), ('02-map-dungeon', 'dungeon', 'Dungeon'), ('03-map-sci-fi', 'scifi', 'Sci-fi'), ('04-map-parchment', 'parchment', 'Parchment'), ('05-map-high-contrast', 'contrast', 'High contrast')]:
        scenes[n] = map_scene(u, THEMES[key], 'Lantern Square and the Old Cistern', t + ' theme  -  same art, theme colours only')
    D = THEMES['default']
    scenes['06-widgets'] = widgets(u, None, D)
    scenes['07-room-kit'] = room_kit(u, D)
    scenes['08-markers-and-doors'] = marker_kit(u, D)
    scenes['09-inventory-icons'] = items_strip(u, D)
    for n, (W, H, body) in scenes.items():
        p = os.path.join(d, n + '.svg')
        open(p, 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">\n{body}\n</svg>\n')
        studio(p)
