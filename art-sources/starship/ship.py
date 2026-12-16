#!/usr/bin/env python3
"""The ISV Meridian: her decks, rooms and the three simulated feeds.
usage: ship.py <package-dir>/sim"""
import json, os, sys
from collections import deque

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
SHIP = 'ISV Meridian'
DECKS = {1: ('Bridge', 11), 3: ('Operations', 9), 5: ('Habitat', 7), 8: ('Shuttlebay', 4), 11: ('Engineering', 1)}
rooms, key = {}, {}
links = []  # (a, b, door)

def room(deck, k, x, y, name, terrain, fixtures=(), text=''):
    num = deck * 100 + 1 + sum(1 for r in rooms.values() if r['deck'] == deck)
    rooms[num] = dict(num=num, deck=deck, x=x, y=y, name=name, terrain=terrain, fixtures=list(fixtures), text=text, exits={}, doors={})
    key[k] = num

def join(a, b, door=False):
    links.append((key[a], key[b], door))

# Deck 1: Bridge
room(1, 'view', 0, 1, 'Main Viewscreen', 'viewscreen', ['viewer'], 'Stars crawl across a screen as wide as the bridge.')
room(1, 'helm', -1, 1, 'Helm', 'command', ['console'], 'Course and speed glow amber on the helm board.')
room(1, 'nav', 1, 1, 'Navigation', 'command', ['console'], 'A slow plot of the Sorrel Reach turns above the console.')
room(1, 'sci', -1, 0, 'Science Station', 'command', ['console'], 'Spectrograms scroll in teal columns.')
room(1, 'cmd', 0, 0, 'Command Deck', 'command', ['chair'], 'The center seat looks forward over helm and navigation. The air hums softly.')
room(1, 'tac', 1, 0, 'Tactical', 'command', ['console-amber'], 'Shield facings are all steady.')
room(1, 'aft', 0, -1, 'Aft Bridge', 'plating', [], 'Damage-control boards line the aft rail.')
room(1, 'ready', -2, 0, 'Ready Room', 'quarters', ['plant'], 'A desk, a kettle, and a window full of stars.')
room(1, 'brief', 2, 0, 'Briefing Room', 'quarters', ['table'], 'A long table under a hologram of the ship.')
room(1, 'lift1', 0, -2, 'Turbolift, Deck 1', 'turbolift', ['turbolift'], 'A soft chime. "Deck one. Bridge."')
for a, b in [('view','helm'),('view','nav'),('view','cmd'),('helm','sci'),('nav','tac'),('sci','cmd'),('cmd','tac'),('cmd','aft')]: join(a, b)
join('sci', 'ready', True); join('tac', 'brief', True); join('aft', 'lift1', True)

# Deck 3: Operations
for i, n in enumerate(['West End', 'West', 'Junction', 'East', 'East End']):
    room(3, f'o{i}', i - 2, 0, f'Operations Corridor, {n}', 'corridor', [], 'Status strips pulse along the bulkheads.')
for i in range(4): join(f'o{i}', f'o{i+1}')
room(3, 'trans', -2, 1, 'Transporter Room', 'plating', ['transporter'], 'The pad idles with a faint blue shimmer.')
room(3, 'core3', 0, 1, 'Computer Core', 'plating', ['rack'], 'Cold air and a thousand blinking lamps.')
room(3, 'sec', 2, 1, 'Security Office', 'plating', ['console-amber'], 'A duty roster and a locked arms cabinet.')
room(3, 'lab', -2, -1, 'Science Lab', 'sickbay', ['console'], 'Sample trays click through an analyzer.')
room(3, 'lift3', 0, -1, 'Turbolift, Deck 3', 'turbolift', ['turbolift'], '"Deck three. Operations."')
room(3, 'jt3', 2, -1, 'Jefferies Tube, Deck 3', 'jefferies', ['ladder'], 'A crawlway of conduit. The ladder drops into the dark.')
for a, b in [('o0','trans'),('o2','core3'),('o4','sec'),('o0','lab'),('o2','lift3'),('o4','jt3')]: join(a, b, True)

# Deck 5: Habitat, a ring
ring = [(0,-2),(1,-2),(1,-1),(2,-1),(2,0),(2,1),(1,1),(1,2),(0,2),(-1,2),(-1,1),(-2,1),(-2,0),(-2,-1),(-1,-1),(-1,-2)]
arcs = ['Aft', 'Aft Starboard', 'Aft Starboard', 'Starboard', 'Starboard', 'Starboard', 'Fore Starboard', 'Fore Starboard', 'Fore', 'Fore Port', 'Fore Port', 'Port', 'Port', 'Port', 'Aft Port', 'Aft Port']
for i, (x, y) in enumerate(ring):
    room(5, f'r{i}', x, y, f'Ring Corridor, {arcs[i]}', 'corridor', [], 'The corridor curves gently out of sight. Deck lights follow your steps.')
for i in range(16): join(f'r{i}', f'r{(i+1) % 16}')
room(5, 'garden', 0, 1, 'Arboretum', 'quarters', ['plant'], 'Real soil, real leaves, and the sound of running water.')
room(5, 'mess', 0, 0, 'Mess Hall', 'quarters', ['table'], 'Coffee, and an argument about warp harmonics.')
room(5, 'lift5', 0, -1, 'Turbolift, Deck 5', 'turbolift', ['turbolift'], '"Deck five. Habitat."')
room(5, 'sick', 3, 0, 'Sickbay', 'sickbay', ['biobed'], 'Biobeds chirp over a patient who is not there yet.')
room(5, 'holo', 3, 1, 'Holo Suite', 'plating', ['console'], 'A grid of light waits for someone to imagine something.')
room(5, 'capt', 0, 3, "Captain's Quarters", 'quarters', ['plant'], 'Books, a model sloop, a view of the port nacelle.')
room(5, 'qa', -3, 0, 'Crew Quarters, Port', 'quarters', ['bunk'], 'Bunks, a guitar, a half-finished game of stones.')
room(5, 'qb', -3, 1, 'Crew Quarters, Fore Port', 'quarters', ['bunk'], 'Somebody is asleep after a double watch.')
room(5, 'jt5', 0, -3, 'Jefferies Tube, Deck 5', 'jefferies', ['ladder'], 'You fold yourself into the crawlway. The ladder runs both ways.')
join('r8','garden',True); join('garden','mess'); join('mess','lift5'); join('lift5','r0',True)
join('r4','sick',True); join('r5','holo',True); join('r8','capt',True); join('r12','qa',True); join('r11','qb',True); join('r0','jt5',True)

# Deck 8: Shuttlebay
for y in (1, 0):
    for x in (-1, 0, 1):
        nm = {(-1,1):'Launch Apron, Port',(0,1):'Bay Doors',(1,1):'Launch Apron, Starboard',(-1,0):'Cargo Stack',(0,0):'Shuttle Kestrel',(1,0):'Fuel Point'}[(x,y)]
        fx = {(-1,0):['crates'],(0,0):['shuttle'],(1,0):['console-amber'],(1,1):['crates']}.get((x,y), [])
        room(8, f'b{x}{y}', x, y, nm, 'shuttlebay', fx, 'Floodlights, the smell of coolant, and a long echo.')
for a, b in [('b-11','b01'),('b01','b11'),('b-10','b00'),('b00','b10'),('b-11','b-10'),('b01','b00'),('b11','b10')]: join(a, b)
room(8, 'c8', 0, -1, 'Shuttlebay Access', 'corridor', [], 'Pressure doors, and a sign: CHECK YOUR SUIT SEALS.')
room(8, 'fc', -1, -1, 'Flight Control', 'plating', ['console'], 'The deck officer watches three feeds at once.')
room(8, 'jt8', 1, -1, 'Jefferies Tube, Deck 8', 'jefferies', ['ladder'], 'Halfway down the spine of the ship. The metal is warm.')
room(8, 'lift8', 0, -2, 'Turbolift, Deck 8', 'turbolift', ['turbolift'], '"Deck eight. Shuttlebay."')
join('c8','b00',True); join('c8','fc',True); join('c8','jt8',True); join('c8','lift8',True)

# Deck 11: Engineering
room(11, 'lift11', -3, 0, 'Turbolift, Deck 11', 'turbolift', ['turbolift'], '"Deck eleven. Engineering."')
room(11, 'e0', -2, 0, 'Engineering Corridor', 'corridor', [], 'The deck plates thrum in time with the core.')
for y in (0, -1):
    for x in (-1, 0, 1):
        nm = {(-1,0):'Power Distribution',(0,0):'Main Engineering',(1,0):'Core Control',(-1,-1):'Parts Locker',(0,-1):'Engineering Workshop',(1,-1):'Plasma Manifold'}[(x,y)]
        fx = {(-1,0):['rack'],(0,0):['console-amber'],(1,0):['console'],(-1,-1):['crates'],(1,-1):['rack']}.get((x,y), [])
        room(11, f'e{x}{y}', x, y, nm, 'grating', fx, 'Grating underfoot, pipework below it, and engineers shouting numbers.')
for a, b in [('e-10','e00'),('e00','e10'),('e-1-1','e0-1'),('e0-1','e1-1'),('e00','e0-1'),('e-10','e-1-1'),('e10','e1-1')]: join(a, b)
room(11, 'warp', 2, 0, 'Warp Core', 'warp-floor', ['warp-core'], 'The core rises three decks, a column of blue fire breathing slowly. Every hair on your arms stands up.')
room(11, 'jt11', 0, -2, 'Jefferies Tube, Deck 11', 'jefferies', ['ladder'], 'The bottom rung. Light and noise leak under the hatch.')
join('lift11','e0',True); join('e0','e-10',True); join('e10','warp',True); join('e0-1','jt11',True)

D = {(0,1):'n',(0,-1):'s',(1,0):'e',(-1,0):'w'}
for a, b, door in links:
    A, B = rooms[a], rooms[b]
    d = D[(B['x']-A['x'], B['y']-A['y'])]; o = D[(A['x']-B['x'], A['y']-B['y'])]
    A['exits'][d] = b; B['exits'][o] = a
    if door: A['doors'][d] = o_ = {'door': True}; B['doors'][o] = {'door': True}
lifts = {1: 'lift1', 3: 'lift3', 5: 'lift5', 8: 'lift8', 11: 'lift11'}
for d1, k1 in lifts.items():
    for d2, k2 in lifts.items():
        if d1 != d2: rooms[key[k1]]['exits'][f'deck {d2}'] = key[k2]
tubes = ['jt3', 'jt5', 'jt8', 'jt11']
for a, b in zip(tubes, tubes[1:]):
    rooms[key[a]]['exits']['d'] = key[b]; rooms[key[b]]['exits']['u'] = key[a]

sealed = set()
def info(num):
    r = rooms[num]
    name, z = DECKS[r['deck']]
    doors = {d: ({'door': True, 'locked': True} if frozenset((num, r['exits'][d])) in sealed else v) for d, v in r['doors'].items()}
    for d, to in r['exits'].items():
        if frozenset((num, to)) in sealed: doors[d] = {'door': True, 'locked': True}
    data = {'num': num, 'name': r['name'], 'area': SHIP, 'terrain': r['terrain'], 'deck': r['deck'], 'deckname': name,
            'exits': r['exits'], 'coord': {'x': r['x'], 'y': r['y'], 'z': z}}
    if doors: data['doors'] = doors
    if r['fixtures']: data['fixtures'] = r['fixtures']
    return data

def path(a, b):
    a, b = key.get(a, a), key.get(b, b)
    prev = {a: None}; q = deque([a])
    while q:
        n = q.popleft()
        if n == b: break
        for to in rooms[n]['exits'].values():
            if to not in prev and frozenset((n, to)) not in sealed: prev[to] = n; q.append(to)
    p = [b]
    while p[-1] != a: p.append(prev[p[-1]])
    return p[::-1]

class Feed:
    def __init__(self, title):
        self.title, self.t, self.m, self.here = title, 0, [], None
    def gmcp(self, name, data): self.m.append({'at': self.t, 'gmcp': name, 'data': data})
    def line(self, text): self.m.append({'at': self.t, 'line': text})
    def wait(self, ms): self.t += ms
    def enter(self, k, look=True):
        num = key.get(k, k); r = rooms[num]; self.here = num
        self.gmcp('Room.Info', info(num))
        if look:
            ex = ', '.join(r['exits'])
            self.line(f"\x1b[1;36m{r['name']}\x1b[0m  \x1b[2m[Deck {r['deck']}, {DECKS[r['deck']][0]}]\x1b[0m")
            self.line(r['text'])
            self.line(f"\x1b[33mExits: {ex}\x1b[0m")
    def walk(self, to, step=800):
        for num in path(self.here, to)[1:]:
            self.wait(step); self.enter(num)
    def save(self, name):
        with open(os.path.join(out, name), 'w') as f:
            f.write('{\n  "title": %s,\n  "messages": [\n' % json.dumps(self.title))
            f.write(',\n'.join('    ' + json.dumps(x) for x in self.m))
            f.write('\n  ]\n}\n')

def crew(f, members):
    f.gmcp('Char.Group.List', {'leader': 'Reyes', 'count': len(members), 'members': [
        {'name': n, 'division': d, 'hp': 100, 'maxhp': 100, 'here': True} for n, d in members]})

def start(f):
    f.gmcp('Char.Status', {'name': 'Reyes'})
    f.gmcp('Ship.Status', {'ship': SHIP, 'alert': 'green'})

# Tour
f = Feed('Tour: the bridge, the habitat ring, and down the tubes to the warp core')
start(f); crew(f, [('Reyes', 'command')])
f.enter('cmd'); f.wait(2200)
for k in ['view', 'helm', 'sci', 'ready', 'sci', 'cmd', 'tac', 'brief', 'tac', 'nav', 'view', 'cmd', 'aft', 'lift1']:
    f.wait(850); f.enter(k)
f.wait(1400); f.line('You say, "Deck five."'); f.wait(700); f.enter('lift5')
f.wait(1200); f.enter('r0')
for i in list(range(1, 5)): f.wait(750); f.enter(f'r{i}')
f.wait(900); f.enter('sick'); f.wait(1300); f.enter('r4')
for i in range(5, 9): f.wait(750); f.enter(f'r{i}')
f.wait(900); f.enter('garden'); f.wait(900); f.enter('mess'); f.wait(900); f.enter('garden'); f.wait(800); f.enter('r8')
for i in range(9, 13): f.wait(750); f.enter(f'r{i}')
f.wait(900); f.enter('qa'); f.wait(1100); f.enter('r12')
for i in list(range(13, 16)) + [0]: f.wait(750); f.enter(f'r{i}')
f.wait(1000); f.enter('jt5'); f.wait(1300); f.enter('jt8'); f.wait(1300); f.enter('jt11')
f.walk('e-10', 900); f.walk('e-1-1', 900); f.walk('e1-1', 900); f.walk('e10', 900); f.wait(1200); f.enter('warp')
f.save('tour.gmcp.json')

# Red alert
f = Feed('Red alert: a bulkhead seals on the way to sickbay and the walk reroutes')
start(f); crew(f, [('Reyes', 'command'), ('Okafor', 'medical')])
f.enter('mess'); f.wait(500); f.enter('garden'); f.wait(350); f.enter('r8')
for i in [9,10,11,12,13,14,15,0,1,2,3,4,5,6,7,8]: f.wait(300); f.enter(f'r{i}', look=False)
f.wait(500); f.enter('garden', False); f.wait(400); f.enter('mess', False); f.wait(400); f.enter('lift5', False); f.wait(500); f.enter('r0')
f.gmcp('Ship.Status', {'ship': SHIP, 'alert': 'green', 'route': path('r0', 'sick')})
f.line('You and Doctor Okafor set off for sickbay.')
f.wait(1500); f.enter('r1'); f.wait(1300); f.enter('r2'); f.wait(1600)
f.line('\x1b[1;31mThe deck lurches. Klaxons. "Red alert. Red alert. Hull breach, deck five, starboard."\x1b[0m')
f.gmcp('Ship.Status', {'ship': SHIP, 'alert': 'red'})
f.wait(2200)
sealed.add(frozenset((key['r3'], key['r4'])))
f.line('\x1b[31mAn emergency bulkhead slams down ahead of you: SEALED.\x1b[0m')
f.wait(400); f.enter('r3')
f.gmcp('Ship.Status', {'ship': SHIP, 'alert': 'red', 'sealed': [[key['r3'], key['r4']]], 'route': path('r3', 'sick')})
f.wait(3200); f.line('Okafor says, "The long way, then. Through port and over the bow."')
for num in path(f.here, 'sick')[1:]:
    f.wait(1000); f.enter(num)
f.wait(600); f.gmcp('Ship.Status', {'ship': SHIP, 'alert': 'red', 'sealed': [[key['r3'], key['r4']]], 'route': []})
f.save('red-alert.gmcp.json')
sealed.clear()

# Away team
f = Feed('Away team: three officers from the briefing room to the shuttle Kestrel')
start(f); crew(f, [('Reyes', 'command'), ('Vance', 'science'), ('Okafor', 'medical')])
f.enter('brief'); f.line('Vance says, "Away team, assemble. Kestrel launches in ten minutes."'); f.wait(2600)
for k in ['tac', 'cmd', 'aft', 'lift1']:
    f.wait(1000); f.enter(k)
f.wait(1400); f.line('Reyes says, "Deck eight."'); f.wait(700); f.enter('lift8')
f.wait(1200); f.enter('c8'); f.wait(1200); f.enter('fc'); f.wait(1500); f.enter('c8'); f.wait(1200); f.enter('jt8'); f.wait(1200); f.enter('c8')
for k in ['b00', 'b-10', 'b-11', 'b01', 'b11', 'b01', 'b00', 'b10']:
    f.wait(1200); f.enter(k)
f.wait(800); f.line('The Kestrel drops her ramp. "All aboard."')
f.save('away-team.gmcp.json')

print(len(rooms), 'rooms', {d: sum(1 for r in rooms.values() if r['deck'] == d) for d in DECKS}, 'lift5', key['lift5'])
