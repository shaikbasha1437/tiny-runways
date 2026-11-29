#!/usr/bin/env python3
"""Turn raw_<CODE>.json into the compact data/<CODE>.osm.json the page loads. Usage: python3 scripts/convert_osm.py HYD LHR DFW"""
import json, math, sys, os
REF = {
 "HYD": dict(lat=17.2403, lon=78.4294),
 "LHR": dict(lat=51.4700, lon=-0.4543),
 "DFW": dict(lat=32.8998, lon=-97.0403),
}
R=6378137.0
def proj(ref, lat, lon):
    x = math.radians(lon-ref['lon'])*R*math.cos(math.radians(ref['lat']))
    y = math.radians(lat-ref['lat'])*R
    return [round(x), round(y)]
def area(pts):
    a=0
    for i in range(len(pts)):
        x1,y1=pts[i]; x2,y2=pts[(i+1)%len(pts)]
        a+=x1*y2-x2*y1
    return abs(a)/2
def num(v, d):
    try: return float(str(v).split()[0].replace('m',''))
    except: return d
GREEN={'grass','meadow','farmland','park','golf_course','forest','wood','scrub'}
def convert(code):
    ref=REF[code]; raw=json.load(open(f'raw_{code}.json'))
    out={k:[] for k in ['runway','taxiway','apron','building','water','green','urban','road','gate']}
    seen=set()
    for el in raw['elements']:
        if el['id'] in seen and el['type']=='way': continue
        seen.add(el['id'])
        t=el.get('tags',{})
        if el['type']=='node':
            if t.get('ref'): out['gate'].append({'p':proj(ref,el['lat'],el['lon']),'ref':t['ref'][:8]})
            continue
        g=el.get('geometry')
        if not g: continue
        pts=[proj(ref,p['lat'],p['lon']) for p in g if p]
        if len(pts)<2: continue
        closed = el['nodes'][0]==el['nodes'][-1] if 'nodes' in el else pts[0]==pts[-1]
        if max(abs(c) for p in pts for c in p) > 9000: 
            # clip far features loosely: keep if any point within range
            if not any(abs(p[0])<9000 and abs(p[1])<9000 for p in pts): continue
        aw=t.get('aeroway')
        if aw=='runway':
            if closed and t.get('area')=='yes': out['apron'].append({'pts':pts[:-1]})
            else: out['runway'].append({'pts':pts,'w':num(t.get('width'),45),'ref':t.get('ref','')})
        elif aw in ('taxiway','taxilane'):
            if not closed or t.get('area')!='yes': out['taxiway'].append({'pts':pts,'w':min(num(t.get('width'),20 if aw=='taxiway' else 12),40)})
            else: out['apron'].append({'pts':pts[:-1]})
        elif aw=='apron' and closed: out['apron'].append({'pts':pts[:-1]})
        elif (aw in ('terminal','hangar') or 'building' in t) and closed:
            a=area(pts[:-1])
            if a<120: continue
            kind = aw if aw in ('terminal','hangar') else (t.get('building') if t.get('building') in ('terminal','hangar') else 'b')
            h=num(t.get('height'),0) or (num(t.get('building:levels'),0)*3.5) or {'terminal':22,'hangar':20}.get(kind, 7 if a<2000 else 12)
            out['building'].append({'pts':pts[:-1],'h':round(min(h,80),1),'k':kind[0]})
        elif t.get('natural')=='water' and closed: out['water'].append({'pts':pts[:-1]})
        elif (t.get('landuse') in GREEN or t.get('leisure') in GREEN or t.get('natural') in GREEN) and closed:
            out['green'].append({'pts':pts[:-1],'k':(t.get('landuse') or t.get('leisure') or t.get('natural'))[:4]})
        elif t.get('landuse') in ('industrial','commercial','residential') and closed: out['urban'].append({'pts':pts[:-1]})
        elif 'highway' in t and not closed and t.get('tunnel') not in ('yes','building_passage') and not t.get('layer','0').startswith('-'): out['road'].append({'pts':pts,'k':t['highway'][:2]})
    out['ref']=ref
    os.makedirs(os.path.join(os.path.dirname(__file__), '..', 'data'), exist_ok=True)
    s=json.dumps(out,separators=(',',':'))
    open(os.path.join(os.path.dirname(__file__), '..', 'data', f'{code}.osm.json'),'w').write(s)
    print(code, len(s)//1024,'KB', {k:len(v) for k,v in out.items() if isinstance(v,list)}, [r['ref'] for r in out['runway']])
for c in sys.argv[1:]: convert(c)
