#!/usr/bin/env python3
"""Builds the WaypointMU core art library.

Writes ../pack/{map-kit,widget-kit}.mudart (gmcpkg document 14) and the SVG sources
{map-kit,widget-kit}.svg beside this file. Every colour is a named palette slot; the
themes are states of each file (theme.<name>) that set those slots on tag:kit.
Same input, same bytes.  Usage: python3 build.py
"""
import json, os, re, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STUDIO = os.environ.get('STUDIO', 'studio')

def mix(a, b, t):
    a, b = [int(a[i:i+2], 16) for i in (1, 3, 5)], [int(b[i:i+2], 16) for i in (1, 3, 5)]
    return '#' + ''.join('%02x' % round(x + (y - x) * t) for x, y in zip(a, b))

TERRAINS = ['indoor', 'city', 'road', 'forest', 'field', 'hills',
            'mountain', 'water', 'cave', 'desert', 'unknown']
HUES = dict(indoor='#7f9cc4', city='#9b8fe0', road='#8fa3b3', forest='#35b37e', field='#9bc04a',
            hills='#c2a14e', mountain='#a9b8c9', water='#2f8fe8', cave='#a77bb5', desert='#e8a04c',
            unknown='#64748b')

def palette(bg, surface, surface_hi, line, ink, ink_dim, accent, accent_ink, exit_, terr,
            **kw):
    p = dict(bg=bg, surface=surface, surface_hi=surface_hi, line=line, ink=ink, ink_dim=ink_dim,
             accent=accent, accent_ink=accent_ink, exit=exit_,
             danger='#ff6b78', warn='#f5b84b', ok='#3ecf8e',
             hp='#f0616d', mp='#4d8dff', mv='#3ecf8e',
             you=accent, party='#3ecf8e', player='#8e9bff', mob='#ff6b78', shop='#f5b84b',
             note='#d98cf0', marker_ink='#06121f')
    p.update(kw)
    for t in TERRAINS:
        f, e, i = terr(t, HUES[t])
        p['terrain_' + t], p['terrain_' + t + '_edge'], p['terrain_' + t + '_ink'] = f, e, i
    return p

def dark_terrain(base, fill=.22, edge=.62, ink='#ffffff', it=.42, tint=None, tt=0):
    def f(t, h):
        if tint: h = mix(h, tint, tt)
        return mix(base, h, fill), mix(base, h, edge), mix(h, ink, it)
    return f

THEMES = {
 'default': palette('#091426', '#0f1f38', '#17304f', '#22405f', '#e6f1f8', '#8aa5bd', '#5fd0e0', '#04131c',
                    '#4d7391', dark_terrain('#0c1a30')),
 'dungeon': palette('#12100e', '#1d1915', '#2c251e', '#40362b', '#eee5d6', '#a3937d', '#f0a04b', '#1a0f04',
                    '#7b6750', dark_terrain('#1a1613', .20, .54, '#fff3dc', .40, '#9a7a55', .42),
                    player='#c9b38f', party='#a7c46a', mp='#5b86c9', mv='#8fb354'),
 'scifi': palette('#07060f', '#100e22', '#1b1738', '#322a5e', '#eeeaff', '#9d94c9', '#c77dff', '#12001f',
                  '#5b4d9c', dark_terrain('#0b0918', .24, .78, '#ffffff', .48, '#5b6cff', .3),
                  player='#38d9ff', party='#3dffb5', shop='#ffd166', note='#ff7ad9', hp='#ff4f8b', mp='#38d9ff', mv='#3dffb5'),
 'parchment': palette('#efe4c9', '#e6d7b3', '#dcc99e', '#bfa877', '#3b2d1a', '#75613f', '#0f7480', '#fdf8ea',
                      '#8a7048', lambda t, h: (mix('#f6edd5', h, .26), mix('#5b4526', h, .42), mix('#2f2212', h, .38)),
                      danger='#a8322d', warn='#a66a00', ok='#3d7a37', hp='#ad3a34', mp='#2f5f9e', mv='#4d7f2f',
                      party='#3d7a37', player='#4d4f9e', mob='#a8322d', shop='#a66a00', note='#8a3f8f', marker_ink='#fdf8ea'),
 'contrast': palette('#000000', '#000000', '#141414', '#ffffff', '#ffffff', '#e0e0e0', '#ffe600', '#000000',
                     '#c8c8c8', lambda t, h: ('#000000', mix(h, '#ffffff', .45), '#ffffff'),
                     danger='#ff5c5c', warn='#ffb000', ok='#4dff88', hp='#ff5c5c', mp='#5cb3ff', mv='#4dff88',
                     party='#4dff88', player='#5cb3ff', mob='#ff5c5c', shop='#ffb000', note='#ff7dff', marker_ink='#000000'),
}
P = THEMES['default']

layers = []
def sym(id_, svg, box=(-24, -24, 48, 48), tags=(), values='', tag='g'):
    """svg uses $name for a palette colour. values: slots besides the colours (text, width)."""
    layers.append(dict(id=id_, svg=re.sub(r'\s+', ' ', svg).strip(), box=box, tags=list(tags), values=values))

def rrect(s, r, a=''):
    return f'<rect x="{-s}" y="{-s}" width="{2*s}" height="{2*s}" rx="{r}" {a}/>'
def chamfer(s, c, a=''):
    return f'<path d="M{-s+c} {-s}H{s-c}L{s} {-s+c}V{s-c}L{s-c} {s}H{-s+c}L{-s} {s-c}V{-s+c}Z" {a}/>'
def circle(s, a=''):
    return f'<circle r="{s}" {a}/>'

def map_kit():
    R = 19
    shape = {
     'indoor': lambda a: rrect(R, 5, a), 'city': lambda a: chamfer(R, 7, a), 'road': lambda a: rrect(R, 5, a),
     'forest': lambda a: rrect(R, 15, a), 'field': lambda a: rrect(R, 12, a), 'hills': lambda a: rrect(R, 14, a),
     'mountain': lambda a: f'<path d="M-6 -20Q0 -24 6 -20L17 -11Q19 -9 19 -6V13Q19 19 13 19H-13Q-19 19 -19 13V-6Q-19 -9 -17 -11Z" {a}/>',
     'water': lambda a: circle(20, a), 'cave': lambda a: chamfer(R, 12, a), 'desert': lambda a: rrect(R, 12, a),
     'unknown': lambda a: rrect(R, 9, a)}
    def L(t, d, w=2.8, extra=''):
        return f'<path d="{d}" fill="none" stroke="$terrain_{t}_ink" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" {extra}/>'
    def F(t, d):
        return f'<path d="{d}" fill="$terrain_{t}_ink"/>'
    icon = {
     'indoor': L('indoor', 'M-13 -1L0 -12L13 -1M-9.5 -2.5V11H9.5V-2.5') + F('indoor', 'M-3.5 11V1.5H3.5V11Z'),
     'city': F('city', 'M-12 11V-2L-5 -8L2 -2V11ZM4 11V-11H12V11Z') + '<path d="M-6.8 2H-3.2V6H-6.8ZM6.4 -7H9.6V-3.5H6.4ZM6.4 0H9.6V3.5H6.4Z" fill="$terrain_city"/>',
     'road': L('road', 'M-6 -12V12M6 -12V12') + L('road', 'M0 -10V-5M0 -1.5V3.5M0 7V11', 2.4),
     'forest': F('forest', 'M-5 -13L4 0H0.5L6 8H-1.5V13H-8.5V8H-16L-10.5 0H-14Z') + '<path d="M9 -6L16 4H13L17 9H11V13H7.5V9H5L9 3L5.6 -1Z" fill="$terrain_forest_ink" opacity=".62"/>',
     'field': L('field', 'M0 12V-10M0 -3Q-8 -3 -8 -11Q0 -11 0 -3M0 -3Q8 -3 8 -11Q0 -11 0 -3M0 6Q-9 6 -9 -2Q0 -2 0 6M0 6Q9 6 9 -2Q0 -2 0 6', 2.5),
     'hills': '<path d="M-2 10Q6 -10 14 10Z" fill="$terrain_hills_ink" opacity=".58"/>' + F('hills', 'M-15 10Q-5 -16 6 10Z'),
     'mountain': F('mountain', 'M-15 12L-1 -13L13 12Z') + '<path d="M-1 -7.6L3.6 0.6L1 -1.4L-1 1L-3.2 -1.4L-5.6 0.6Z" fill="$terrain_mountain"/><path d="M7 1L11 -5L17 12H15.5Z" fill="$terrain_mountain_ink" opacity=".6"/>',
     'water': L('water', 'M-12 -5Q-8 -9 -4 -5T4 -5T12 -5M-12 3Q-8 -1 -4 3T4 3T12 3', 2.8) + L('water', 'M-6 10Q-3 7.5 0 10T6 10', 2.4, 'opacity=".6"'),
     'cave': F('cave', 'M-15 12V2Q-15 -13 0 -13Q15 -13 15 2V12Z') + '<path d="M-9 12V3Q-9 -6.5 0 -6.5Q9 -6.5 9 3V12Z" fill="$terrain_cave"/>' + F('cave', 'M-6 -4.5L-3.5 2L-1 -6.4ZM1 -6.4L3.5 0L6 -4.5Z'),
     'desert': L('desert', 'M-2 12V-9M-2 2H-6Q-10 2 -10 -2V-5M-2 -1H2Q6 -1 6 -5V-8M-13 12H13', 3.4) + '<circle cx="11.5" cy="-10" r="3.6" fill="$terrain_desert_ink" opacity=".6"/>',
     'unknown': L('unknown', 'M-5.5 -5.5Q-5.5 -11 0 -11Q6 -11 6 -5.5Q6 -1.5 0 1.5V4', 3) + '<circle cy="10.5" r="2.2" fill="$terrain_unknown_ink"/>',
    }
    for t in TERRAINS:
        dash = ' stroke-dasharray="5 3.4"' if t == 'unknown' else ''
        g = shape[t](f'fill="$terrain_{t}" stroke="$terrain_{t}_edge" stroke-width="2"{dash}')
        sym('room.' + t, g + icon[t], tags=['room', 'terrain:' + t])
    # state overlays, drawn above (or for .current partly around) a room tile
    sym('state.current',
        rrect(30, 16, 'fill="$accent" opacity=".07"') + rrect(27, 14, 'fill="none" stroke="$accent" stroke-width="3" opacity=".16"')
        + rrect(24, 11, 'fill="none" stroke="$accent" stroke-width="2.6"'), (-30, -30, 60, 60), ['state'])
    sym('state.visited', '<circle cx="15.5" cy="15.5" r="4.2" fill="$accent" stroke="$bg" stroke-width="1.8"/>', tags=['state'])
    sym('state.unvisited', rrect(21, 9, 'fill="$bg" opacity=".56"') + rrect(21, 9, 'fill="none" stroke="$ink_dim" stroke-width="1.6" stroke-dasharray="3.5 3.5" opacity=".75"'), tags=['state'])
    c = 'fill="none" stroke="$ink" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"'
    sym('state.selected', f'<path d="M-25 -14V-20Q-25 -25 -20 -25H-14M14 -25H20Q25 -25 25 -20V-14M25 14V20Q25 25 20 25H14M-14 25H-20Q-25 25 -25 20V14" {c}/>', (-27, -27, 54, 54), ['state'])
    sym('state.dark', rrect(20.5, 9, 'fill="$bg" opacity=".72"') + '<path d="M3 -11A11.5 11.5 0 1 0 11 8A9 9 0 0 1 3 -11Z" fill="$ink_dim"/>', tags=['state'])

    # exits: drawn along x, centred on the middle of the gap between two rooms; rows set x, y, rotate
    def line(h): return f'<path d="M{-h} 0H{h}" fill="none" stroke="$exit" stroke-width="3.4" stroke-linecap="round"/>'
    def head(h): return f'<path d="M{-h} 0H{h-5}" fill="none" stroke="$exit" stroke-width="3.4" stroke-linecap="round"/><path d="M{h} 0L{h-12} -7.5L{h-9} 0L{h-12} 7.5Z" fill="$warn"/>'
    sym('exit.straight', line(15), (-16, -3, 32, 6), ['exit'])
    sym('exit.diagonal', line(25), (-26, -3, 52, 6), ['exit'])
    sym('exit.oneway', head(13), (-15, -8, 30, 16), ['exit'])
    sym('exit.oneway.diagonal', head(21), (-24, -8, 46, 16), ['exit'])
    sym('exit.stub', '<path d="M-12 0H6" fill="none" stroke="$exit" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="4 6"/><circle cx="10" r="4" fill="$bg" stroke="$exit" stroke-width="2.4"/>', (-14, -6, 30, 12), ['exit'])
    sym('exit.special', '<path d="M-15 0H15" fill="none" stroke="$note" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1 6.5"/><path d="M0 -8.5L8.5 0L0 8.5L-8.5 0Z" fill="$note" stroke="$bg" stroke-width="2"/>', (-17, -10, 34, 20), ['exit'])
    # doors: across an exit line (which runs along x)
    post = '<path d="M0 -17V-10.5M0 10.5V17" fill="none" stroke="$ok" stroke-width="6" stroke-linecap="round"/>'
    sym('door.open', post + '<path d="M-1 -9.5L10 -15" fill="none" stroke="$ok" stroke-width="3.4" stroke-linecap="round" opacity=".75"/>', (-4, -20, 17, 40), ['door'])
    sym('door.closed', '<rect x="-5" y="-17" width="10" height="34" rx="4" fill="$warn" stroke="$bg" stroke-width="2"/><circle cy="0" r="2.2" fill="$bg"/>', (-6, -18, 12, 36), ['door'])
    sym('door.locked', '<circle r="17" fill="$danger" stroke="$bg" stroke-width="2.6"/><path d="M-5 -2V-5.5Q-5 -11 0 -11Q5 -11 5 -5.5V-2" fill="none" stroke="$marker_ink" stroke-width="3.2"/><rect x="-9" y="-3" width="18" height="14" rx="3.4" fill="$marker_ink"/>', (-18, -18, 36, 36), ['door'])
    # vertical and in/out
    disc = '<circle r="21" fill="$surface_hi" stroke="$accent" stroke-width="3"/>'
    ch = 'fill="none" stroke="$ink" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"'
    sym('stairs.up', disc + f'<path d="M-10 0L0 -10L10 0M-10 11L0 1L10 11" {ch}/>', tags=['vertical'])
    sym('stairs.down', disc + f'<path d="M-10 -11L0 -1L10 -11M-10 0L0 10L10 0" {ch}/>', tags=['vertical'])
    sym('portal.in', disc + f'<path d="M-13 0H5M-2 -8L6 0L-2 8M12 -11V11" {ch}/>', tags=['vertical'])
    sym('portal.out', disc + f'<path d="M-12 -11V11M-4 0H13M6 -8L14 0L6 8" {ch}/>', tags=['vertical'])
    # markers: each fills a 48 box; a host places them at about 0.42
    def pin(col, body): return f'<circle r="21" fill="{col}" stroke="$bg" stroke-width="3.2"/>' + body
    person = '<circle cy="-6.5" r="7" fill="$marker_ink"/><path d="M-13 14Q-13 3 0 3Q13 3 13 14Q0 19 -13 14Z" fill="$marker_ink"/>'
    sym('marker.you', '<circle r="24" fill="$you" opacity=".18"/><circle r="19" fill="$you" stroke="$bg" stroke-width="3"/><path d="M0 -13L11 11L0 5.5L-11 11Z" fill="$accent_ink"/>', tags=['marker'])
    sym('marker.party', pin('$party', '<circle cy="-6.5" r="7" fill="$marker_ink"/><path d="M-13 14Q-13 3 0 3Q13 3 13 14Q0 19 -13 14Z" fill="$marker_ink"/>'), tags=['marker'])
    sym('marker.player', pin('$player', person), tags=['marker'])
    sym('marker.mob', pin('$mob', '<path d="M-14 -13Q-9 -6 -4 -7Q0 -8 4 -7Q9 -6 14 -13Q17 0 10 8Q5 15 0 15Q-5 15 -10 8Q-17 0 -14 -13Z" fill="$marker_ink"/><path d="M-7.5 -1L-2 1.5Q-4 5 -7 3.5ZM7.5 -1L2 1.5Q4 5 7 3.5Z" fill="$mob"/>'), tags=['marker'])
    sym('marker.shop', pin('$shop', '<circle r="13" fill="none" stroke="$marker_ink" stroke-width="4"/><path d="M0 -7L6 0L0 7L-6 0Z" fill="$marker_ink"/>'), tags=['marker'])
    sym('marker.note', pin('$note', '<path d="M-10 -13H5L11 -7V13H-10Z" fill="$marker_ink"/><path d="M-4.5 -2H5.5M-4.5 5H5.5" stroke="$note" stroke-width="3.2" stroke-linecap="round"/>'), tags=['marker'])
    sym('marker.badge', '<rect x="-21" y="-16" width="42" height="32" rx="16" fill="$ink" stroke="$bg" stroke-width="3"/>', tags=['marker'])
    sym('marker.badge.count', '<text y="9" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" font-size="26" font-weight="700" fill="$bg">3</text>', tags=['marker'], values='text')

def widget_kit():
    F = 'font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif"'
    def rect(id_, x, y, w, h, fill, r, tags, extra=''):
        sym(id_, f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" {extra}/>', (0, 0, max(w, 65), h), tags, values='width', tag='rect')
    def text(id_, x, y, size, weight, fill, words, tags, anchor='start'):
        sym(id_, f'<text x="{x}" y="{y}" text-anchor="{anchor}" {F} font-size="{size}" font-weight="{weight}" fill="{fill}">{words}</text>', (0, 0, 280, 72), tags, values='text')
    rect('bar.track', 0, 0, 240, 16, '$bg', 8, ['vitals'], 'stroke="$line" stroke-width="1.2"')
    rect('bar.hp', 2, 2, 190, 12, '$hp', 6, ['vitals'])
    rect('bar.mp', 2, 2, 150, 12, '$mp', 6, ['vitals'])
    rect('bar.mv', 2, 2, 210, 12, '$mv', 6, ['vitals'])
    sym('icon.hp', '<path d="M0 17C-28 -2 -19 -25 0 -8C19 -25 28 -2 0 17Z" fill="$hp"/>', tags=['vitals'])
    sym('icon.mp', '<path d="M0 -20C12 -4 16 3 16 9A16 16 0 0 1 -16 9C-16 3 -12 -4 0 -20Z" fill="$mp"/>', tags=['vitals'])
    sym('icon.mv', '<path d="M5 -21L-15 4H-2L-5 21L15 -5H2Z" fill="$mv" stroke="$mv" stroke-width="2.5" stroke-linejoin="round"/>', tags=['vitals'])
    T = ['party']
    sym('party.card', '<rect width="280" height="72" rx="12" fill="$surface" stroke="$line" stroke-width="1.2"/><circle cx="38" cy="36" r="23" fill="$surface_hi" stroke="$party" stroke-width="2.2"/><rect x="74" y="37" width="192" height="8" rx="4" fill="$bg"/><rect x="74" y="50" width="192" height="6" rx="3" fill="$bg"/>', (0, 0, 280, 72), T)
    text('party.card.initial', 38, 43, 20, 650, '$ink', 'M', T, 'middle')
    text('party.card.name', 74, 27, 14.5, 650, '$ink', 'Mirela', T)
    text('party.card.detail', 266, 27, 11.5, 400, '$ink_dim', 'Cleric 24', T, 'end')
    rect('party.card.hp', 74, 37, 150, 8, '$hp', 4, T)
    rect('party.card.mp', 74, 50, 120, 6, '$mp', 3, T)
    sym('party.leader', '<circle r="21" fill="$warn" stroke="$surface" stroke-width="3"/><path d="M-12 9L-14 -8L-5 0L0 -12L5 0L14 -8L12 9Z" fill="$marker_ink"/>', tags=T)
    C = ['chat']
    rect('tabs.strip', 0, 0, 360, 34, '$bg', 10, C, 'stroke="$line" stroke-width="1.2"')
    rect('tab.active', 0, 0, 84, 28, '$surface_hi', 8, C, 'stroke="$accent" stroke-width="1.3"')
    text('tab.active.label', 42, 18.6, 12.5, 650, '$ink', 'All', C, 'middle')
    text('tab.idle.label', 42, 18.6, 12.5, 500, '$ink_dim', 'Group', C, 'middle')
    sym('tab.unread', '<circle r="9" fill="$accent" stroke="$bg" stroke-width="1.8"/>', (-10, -10, 20, 20), C)
    text('tab.unread.count', 0, 3.7, 10.5, 700, '$accent_ink', '2', C, 'middle')
    sym('row.plate', '<rect x="-21" y="-21" width="42" height="42" rx="11" fill="$surface_hi" stroke="$line" stroke-width="1.4"/>', tags=['item'])
    S = 'fill="none" stroke="$ink" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"'
    A = 'fill="$accent"'
    items = {
     'weapon': f'<path d="M15 -15V-6L-3 12L-12 3L6 -15Z" {A}/><path d="M-16 1L-1 16M-9 9L-15 15" {S}/>',
     'armor': f'<path d="M-6 -15Q0 -9 6 -15L16 -10L13 -1L9 -3V15H-9V-3L-13 -1L-16 -10Z" {S}/><rect x="-4" y="-1" width="8" height="8" rx="2" {A}/>',
     'helmet': f'<path d="M-15 13V-1Q-15 -16 0 -16Q15 -16 15 -1V13H5V2H-5V13Z" {S}/><circle cy="-7" r="3.4" {A}/>',
     'shield': f'<path d="M0 -17L14 -11V0Q14 11 0 17Q-14 11 -14 0V-11Z" {S}/><path d="M0 -8L7 -5V0Q7 6 0 9Q-7 6 -7 0V-5Z" {A}/>',
     'potion': f'<path d="M-9.5 4H9.5Q9.5 13.5 0 13.5Q-9.5 13.5 -9.5 4Z" {A}/><path d="M-4 -16V-5A13 13 0 1 0 4 -5V-16M-7 -16H7" {S}/>',
     'food': f'<path d="M-15 0Q-15 -12 0 -12Q15 -12 15 0V10Q15 13 12 13H-12Q-15 13 -15 10Z" {S}/><path d="M-6 -5V1M0 -6V0M6 -5V1" fill="none" stroke="$accent" stroke-width="3" stroke-linecap="round"/>',
     'scroll': f'<path d="M-10 -15H10V9Q10 15 16 15H-4Q-10 15 -10 9Z" {S}/><path d="M-3 -6H4M-3 1H4" fill="none" stroke="$accent" stroke-width="3" stroke-linecap="round"/>',
     'key': f'<circle cx="-8" cy="-8" r="8" {S}/><path d="M-2 -2L15 15M8 8L14 2" {S}/><circle cx="-8" cy="-8" r="3" {A}/>',
     'ring': f'<circle cy="5" r="11.5" {S}/><path d="M0 -18L7 -11L0 -4L-7 -11Z" {A}/>',
     'gem': f'<path d="M-8 -14H8L16 -4L0 16L-16 -4Z" {S}/><path d="M-6 -4H6L0 7Z" {A}/>',
     'coins': f'<ellipse cx="0" cy="-9" rx="14" ry="6.5" {A}/><path d="M-14 0Q-14 6.5 0 6.5Q14 6.5 14 0M-14 9Q-14 15.5 0 15.5Q14 15.5 14 9M-14 -9V9M14 -9V9" {S}/>',
     'bag': f'<path d="M-6 -16H6L4 -8Q16 -1 16 8Q16 16 8 16H-8Q-16 16 -16 8Q-16 -1 -4 -8Z" {S}/><circle cy="4" r="4.6" {A}/>',
     'torch': f'<path d="M0 -19C9 -10 11 -5 9 -1A9 9 0 0 1 -9 -1C-11 -6 -5 -9 -5 -13Q-1 -10 0 -7Q3 -12 0 -19Z" {A}/><path d="M-6 9H6L2.5 18H-2.5Z" {S}/>',
     'misc': f'<path d="M0 -16L15 -8V8L0 16L-15 8V-8ZM-15 -8L0 0L15 -8M0 0V16" {S}/><circle cy="-8" r="3.2" {A}/>',
    }
    for k, v in items.items():
        sym('item.' + k, v, tags=['item'])

def resolve(svg, pal):
    return re.sub(r'\$([a-z][a-z_]*)', lambda m: pal[m.group(1)], svg)

def studio(*args):
    subprocess.run([STUDIO, 'art', *args], check=True)

def emit(name, syms, subdir=''):
    """Writes the sheet SVG, has Studio compile it, then gives the compiler's colour slots their
    palette names and adds the theme states."""
    cols, body, y, place = 8, [], 0, {}
    small = [l for l in syms if l['box'][2] <= 64]
    for i, l in enumerate(small):
        place[l['id']] = (44 + 72*(i % cols), 44 + 72*(i//cols))
    y = 20 + 72 * ((len(small) + cols - 1)//cols)
    last = None
    for l in syms:
        if l['box'][2] <= 64: continue
        root = l['id']
        if last and root.startswith(last + '.') or (last and last.startswith('tab') and root.startswith(last.rsplit('.',1)[0]+'.label')):
            place[root] = place[last]; continue
        place[root] = (20, y); last = root; y += l['box'][3] + 18
    for l in syms:
        if l['id'].endswith('.count'): place[l['id']] = place[l['id'][:-6]]
    for l in syms:
        px, py = place[l['id']]
        m = resolve(l['svg'], P)
        if m.startswith(('<rect', '<text')) and l['values']:
            tag = m[:5]
            m = m.replace(tag, f'{tag} id="{l["id"]}"', 1)
            body.append(f'  <g transform="translate({px} {py})">{m}</g>')
        else:
            body.append(f'  <g id="{l["id"]}" transform="translate({px} {py})">{m}</g>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 596 {y}">\n'
           f'  <rect width="596" height="{y}" rx="14" fill="{P["bg"]}"/>\n' + '\n'.join(body) + '\n</svg>\n')
    path = os.path.join(ROOT, name + '.svg')
    open(path, 'w').write(svg)
    parts = ','.join(l['id'] + ':fill+stroke' + ('+' + l['values'] if l['values'] else '') for l in syms)
    studio('-parts', parts, path)
    mp = os.path.join(ROOT, name + '.mudart')
    doc = json.load(open(mp))
    by = {l['id']: l for l in syms}
    used, renamed = set(), {}
    for layer in doc['layers']:
        l = by.get(layer.get('id'))
        if not l: continue
        names = {}
        for n in re.findall(r'\$([a-z][a-z_]*)', l['svg']):
            names.setdefault(P[n].lower(), n)
        slots = {}
        body_ = layer.get('svg', '')
        for k, v in (layer.get('slots') or {}).items():
            new = names.get(v.lower(), k) if isinstance(v, str) else k
            for f in ('svg', 'basic'):
                if f in layer: layer[f] = layer[f].replace('{{%s}}' % k, '{{\0%s}}' % new)
            slots[new] = v
            renamed.setdefault(layer['id'], {})['{{%s}}' % k] = '{{%s}}' % new
            if new in P: used.add(new)
        for f in ('svg', 'basic'):
            if f in layer: layer[f] = layer[f].replace('\0', '')
        layer['slots'] = slots
        layer['dynamic'] = True
        layer['tags'] = ['kit'] + l['tags']
    idx = {i: x for i, x in enumerate(doc['layers'])}
    for grid in doc.get('cells', []):
        for part in grid['parts']:
            layer = idx.get(part['layer']); l = by.get((layer or {}).get('id'))
            if not l: continue
            ren = renamed.get(layer['id'], {})
            for line in part['lines']:
                for run in line:
                    if isinstance(run, list):
                        for i in range(min(len(run), 3)):
                            if isinstance(run[i], str) and run[i] in ren: run[i] = ren[run[i]]
    missing = set(by) - {x.get('id') for x in doc['layers']}
    if missing: raise SystemExit(f'{name}: not compiled as parts: {sorted(missing)}')
    doc['states'] = {'theme.' + t: {'tag:kit': {k: pal[k] for k in sorted(used)}} for t, pal in THEMES.items()}
    open(mp, 'w').write(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    print(name, len(syms), 'parts,', len(used), 'palette slots')

import scenes
ALL = {}
if __name__ == '__main__':
    for name, fn in (('map-kit', map_kit), ('widget-kit', widget_kit)):
        layers = []; fn(); ALL[name] = layers; emit(name, layers)
    scenes.make(ALL, THEMES, resolve, studio, ROOT)
