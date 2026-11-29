#!/usr/bin/env python3
"""Add OSM multipolygon relations (terminals, aerodrome outline, lakes) to data/<CODE>.osm.json."""
import json, math, os, sys
sys.path.insert(0, '.')
REF = {"HYD": dict(lat=17.2403, lon=78.4294), "LHR": dict(lat=51.4700, lon=-0.4543), "DFW": dict(lat=32.8998, lon=-97.0403)}
R = 6378137.0
def proj(ref, lat, lon):
    return [round(math.radians(lon-ref['lon'])*R*math.cos(math.radians(ref['lat']))), round(math.radians(lat-ref['lat'])*R)]
def stitch(segs):
    segs = [s[:] for s in segs if len(s) >= 2]
    rings = []
    while segs:
        ring = segs.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]: ring += s[1:]
                elif s[-1] == ring[-1]: ring += s[::-1][1:]
                elif s[-1] == ring[0]: ring = s[:-1] + ring
                elif s[0] == ring[0]: ring = s[::-1][:-1] + ring
                else: continue
                segs.pop(i); changed = True; break
        if len(ring) >= 4: rings.append(ring)
    return rings
def num(v, d):
    try: return float(str(v).split()[0].replace('m',''))
    except: return d
for code in ['HYD','LHR','DFW']:
    ref = REF[code]
    out = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', f'{code}.osm.json')))
    raw = json.load(open(f'rel_{code}.json'))  # raw Overpass dump of relations
    out.setdefault('aerodrome', [])
    added = {'building':0,'aerodrome':0,'water':0,'apron':0}
    for el in raw['elements']:
        t = el.get('tags', {})
        if el['type'] == 'way':
            if t.get('aeroway') == 'aerodrome' and el.get('geometry'):
                pts = [proj(ref, p['lat'], p['lon']) for p in el['geometry']]
                out['aerodrome'].append({'pts': pts[:-1]}); added['aerodrome'] += 1
            continue
        outer = stitch([[proj(ref, p['lat'], p['lon']) for p in m['geometry']] for m in el.get('members', []) if m.get('role') in ('outer', '') and m.get('geometry')])
        inner = stitch([[proj(ref, p['lat'], p['lon']) for p in m['geometry']] for m in el.get('members', []) if m.get('role') == 'inner' and m.get('geometry')])
        for ring in outer:
            f = {'pts': ring[:-1], 'holes': [h[:-1] for h in inner]}
            aw = t.get('aeroway')
            if aw == 'aerodrome': out['aerodrome'].append(f); added['aerodrome'] += 1
            elif t.get('natural') == 'water': out['water'].append(f); added['water'] += 1
            elif aw == 'apron': out['apron'].append(f); added['apron'] += 1
            elif 'building' in t or aw in ('terminal', 'hangar'):
                kind = 't' if (aw == 'terminal' or t.get('building') == 'terminal') else 'h' if (aw == 'hangar' or t.get('building') == 'hangar') else 'b'
                h = num(t.get('height'), 0) or num(t.get('building:levels'), 0) * 3.5 or {'t': 22, 'h': 20}.get(kind, 12)
                f.update(h=round(min(h, 80), 1), k=kind); out['building'].append(f); added['building'] += 1
    json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', f'{code}.osm.json'), 'w'), separators=(',', ':'))
    print(code, added)
