"""Build livery templates from the Airline Empires community PSD pack.

    python3 tools/build-livery-templates.py "<folder with the .psd files>" [id ...]

For each entry in PACK below it composites the PSD with the bare-metal and
background layers hidden (an all-white aircraft), works out which part of
the aircraft every pixel belongs to from the layer names, and writes
    public/livery/<id>.webp       the white aircraft
    public/livery/<id>-parts.png  part map: red channel = part id
and regenerates src/data/liveryTemplatesPack.js with each template's
landmarks (crown, belly, window row, fin logo box ...), measured from the
layers. Needs psd-tools and Pillow. Pass ids to rebuild only those.
"""
import json, os, re, sys
import numpy as np
from PIL import Image
from psd_tools import PSDImage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'public', 'livery')
JS_OUT = os.path.join(ROOT, 'src', 'data', 'liveryTemplatesPack.js')
WIDTH = 1600

# template id -> (psd file, display name, game aircraft ids painted on it)
PACK = {
  'concorde':      ('Aérospatiale-BAC Concorde.psd', 'Concorde', ['concorde']),
  'a318':          ('Airbus A318.psd', 'Airbus A318', ['a318']),
  'a319':          ('Airbus A319.psd', 'Airbus A319', ['a319ceo']),
  'a319neo':       ('Airbus A319neo.psd', 'Airbus A319neo', ['a319neo']),
  'a320':          ('Airbus A320.psd', 'Airbus A320', ['a320ceo', 'a320100']),
  'a320neo':       ('Airbus A320neo.psd', 'Airbus A320neo', ['a320neo']),
  'a321':          ('Airbus A321.psd', 'Airbus A321', ['a321ceo', 'a321100']),
  'a321neo':       ('NEW A321 & A321neo.psd', 'Airbus A321neo', ['a321neo', 'a321xlr']),
  'a321p2f':       ('Airbus A321P2F.psd', 'Airbus A321P2F', ['a321p2f']),
  'a300b4':        ('Airbus A300B4.psd', 'Airbus A300B4', ['a300b4']),
  'a300-600':      ('Airbus A300-600.psd', 'Airbus A300-600', ['a300600r']),
  'a300-600f':     ('Airbus A300-600F.psd', 'Airbus A300-600F', ['a300600f']),
  'a310':          ('Airbus A310.psd', 'Airbus A310', ['a310300', 'a310200']),
  'a330-200':      ('Airbus A330-200.psd', 'Airbus A330-200', ['a330200']),
  'a330-200f':     ('Airbus A330-200F.psd', 'Airbus A330-200F', ['a330200f']),
  'a330-300':      ('Airbus A330-300.psd', 'Airbus A330-300', ['a330300']),
  'a330-800neo':   ('Airbus A330-800neo.psd', 'Airbus A330-800neo', ['a330800']),
  'a330-900neo':   ('Airbus A330-900neo.psd', 'Airbus A330-900neo', ['a330neo']),
  'a340-200':      ('Airbus A340-200.psd', 'Airbus A340-200', ['a340200']),
  'a340-300':      ('Airbus A340-300.psd', 'Airbus A340-300', ['a340300']),
  'a340-500':      ('Airbus A340-500.psd', 'Airbus A340-500', ['a340500']),
  'a340-600':      ('Airbus A340-600.psd', 'Airbus A340-600', ['a340600']),
  'a350-900':      ('Airbus A350-900.psd', 'Airbus A350-900', ['a350900', 'a350900ulr']),
  'a350-1000':     ('Airbus A350-1000.psd', 'Airbus A350-1000', ['a3501000']),
  'a350-1000ulr':  ('Airbus A350-1000ULR.psd', 'Airbus A350-1000ULR', ['a3501000ulr']),
  'a380':          ('Airbus A380-800.psd', 'Airbus A380', ['a380']),
  'an12':          ('Antonov AN-12.psd', 'Antonov An-12', ['an12']),
  'an124':         ('Antonov AN-124.psd', 'Antonov An-124', ['an124']),
  'arj21':         ('ARJ-21-700.psd', 'COMAC ARJ21-700', ['arj21']),
  'atr42':         ('ATR 42.psd', 'ATR 42', ['atr42', 'atr42300', 'atr42500']),
  'atr72':         ('ATR 72.psd', 'ATR 72', ['atr72', 'atr72500', 'atr72xt']),
  'atr72-200':     ('ATR 72-201.psd', 'ATR 72-200', ['atr72200']),
  'atr72f':        ('ATR 72 ULD.psd', 'ATR 72 freighter', ['atr72f']),
  'b1900d':        ('Beech1900D.psd', 'Beechcraft 1900D', ['b1900d']),
  'b707-120':      ('Boeing 707-120B.psd', 'Boeing 707-120', ['b707120']),
  'b707-320b':     ('Boeing 707-320B.psd', 'Boeing 707-320B', ['b707320']),
  'b707-320c':     ('Boeing 707-320C.psd', 'Boeing 707-320C', ['b707320c']),
  'b727-100':      ('Boeing 727-100.psd', 'Boeing 727-100', ['b727100']),
  'b727-200':      ('Boeing 727-200.psd', 'Boeing 727-200', ['b727200']),
  'b727-200f':     ('Boeing 727-200F.psd', 'Boeing 727-200F', ['b727200f']),
  'b737-100':      ('Boeing 737-100.psd', 'Boeing 737-100', ['b737100']),
  'b737-200':      ('Boeing 737-200.psd', 'Boeing 737-200', ['b737200']),
  'b737-300':      ('Boeing 737-300.psd', 'Boeing 737-300', ['b737300']),
  'b737-400':      ('Boeing 737-400.psd', 'Boeing 737-400', ['b737400']),
  'b737-400f':     ('Boeing 737-400F.psd', 'Boeing 737-400F', ['b737400f']),
  'b737-500':      ('Boeing 737-500.psd', 'Boeing 737-500', ['b737500']),
  'b737-600':      ('Boeing 737-600.psd', 'Boeing 737-600', ['b737600']),
  'b737-700':      ('Boeing 737-700.psd', 'Boeing 737-700', ['b737700', 'b737700er']),
  'b737-900er':    ('Boeing 737-900ER.psd', 'Boeing 737-900ER', ['b737900er']),
  'b737max8':      ('Boeing 737 MAX 8.psd', 'Boeing 737 MAX 8', ['b737max8', 'b737max8200']),
  'b747-100':      ('Boeing 747-100.psd', 'Boeing 747-100', ['b747100']),
  'b747-200':      ('Boeing 747-200.psd', 'Boeing 747-200', ['b747200']),
  'b747-200f':     ('Boeing 747-200F.psd', 'Boeing 747-200F', ['b747200f']),
  'b747-300':      ('Boeing 747-300.psd', 'Boeing 747-300', ['b747300']),
  'b747-400':      ('Boeing 747-400.psd', 'Boeing 747-400', ['b747400', 'b747400er']),
  'b747-400d':     ('Boeing 747-400D.psd', 'Boeing 747-400D', ['b747400d']),
  'b747-400f':     ('Boeing 747-400F.psd', 'Boeing 747-400F', ['b747400f']),
  'b747-8i':       ('Boeing 747-8i.psd', 'Boeing 747-8I', ['b7478i']),
  'b747-8f':       ('Boeing 747-8f.psd', 'Boeing 747-8F', ['b7478f']),
  'b747sp':        ('Boeing 747SP.psd', 'Boeing 747SP', ['b747sp']),
  'b757-200':      ('Boeing 757-200.psd', 'Boeing 757-200', ['b757200']),
  'b757-200f':     ('Boeing 757-200F.psd', 'Boeing 757-200F', ['b757200pf']),
  'b757-300':      ('Boeing 757-300.psd', 'Boeing 757-300', ['b757300']),
  'b767-200':      ('Boeing 767-200.psd', 'Boeing 767-200', ['b767200', 'b767200er']),
  'b767-200f':     ('Boeing 767-200F.psd', 'Boeing 767-200F', ['b767200sf']),
  'b767-300':      ('Boeing 767-300.psd', 'Boeing 767-300', ['b767300base', 'b767300']),
  'b767-300f':     ('Boeing 767-300F.psd', 'Boeing 767-300F', ['b767300f']),
  'b767-400er':    ('Boeing 767-400ER.psd', 'Boeing 767-400ER', ['b767400er']),
  'b777-200':      ('Boeing 777-200.psd', 'Boeing 777-200', ['b777200', 'b777200er']),
  'b777-300':      ('Boeing 777-300.psd', 'Boeing 777-300', ['b777300']),
  'b777f':         ('Boeing 777F.psd', 'Boeing 777F', ['b777f']),
  'b777-8':        ('Boeing 777-8X.psd', 'Boeing 777-8', ['b7778x']),
  'b777-9':        ('Boeing 777-9X.psd', 'Boeing 777-9', ['b7779x']),
  'b787-8':        ('Boeing 787-8.psd', 'Boeing 787-8', ['b7878']),
  'b787-9':        ('Boeing 787-9.psd', 'Boeing 787-9', ['b7879']),
  'b787-10':       ('Boeing 787-10.psd', 'Boeing 787-10', ['b787x10']),
  'crj700':        ('Bombardier CRJ-700.psd', 'Bombardier CRJ-700', ['crj700']),
  'crj900':        ('Bombardier CRJ-900.psd', 'Bombardier CRJ-900', ['crj900']),
  'crj1000':       ('Bombardier_CRJ-1000.psd', 'Bombardier CRJ-1000', ['crj1000']),
  'dash8-200':     ('Bombardier Q200.psd', 'Dash 8-200', ['dhc8200']),
  'dash8-300':     ('Bombardier Q300.psd', 'Dash 8-300', ['dhc8300']),
  'dash8-400':     ('Bombardier Q400.psd', 'Dash 8 Q400', ['q400']),
  'bae146-200':    ('British Aerospace BAe 146-200.psd', 'BAe 146-200', ['bae146200']),
  'cv440':         ('Convair CV-440.psd', 'Convair CV-440', ['cv440']),
  'dhc6':          ('De Havilland Canada DHC-6.psd', 'DHC-6 Twin Otter', ['dhc6']),
  'dc10-10':       ('Douglas DC-10-10.psd', 'Douglas DC-10-10', ['dc1010']),
  'dc10-30':       ('Douglas DC-10-30.psd', 'Douglas DC-10-30', ['dc1030']),
  'dc8-63':        ('Douglas DC-8-63.psd', 'Douglas DC-8-63', ['dc863']),
  'dc9-30':        ('Douglas DC-9-30.psd', 'Douglas DC-9-30', ['dc930']),
  'dc9-50':        ('Douglas DC-9-50.psd', 'Douglas DC-9-50', ['dc950']),
  'e170':          ('Embraer E170.psd', 'Embraer E170', ['erj170']),
  'e175':          ('Embraer E175.psd', 'Embraer E175', ['e175']),
  'e190':          ('Embraer E190.psd', 'Embraer E190', ['e190']),
  'e195':          ('Embraer E195.psd', 'Embraer E195', ['e195']),
  'e175-e2':       ('E175-E2.psd', 'Embraer E175-E2', ['e175e2']),
  'e190-e2':       ('E190-E2.psd', 'Embraer E190-E2', ['e190e2']),
  'f70':           ('Fokker F70.psd', 'Fokker 70', ['fokker70']),
  'f100':          ('Fokker F100.psd', 'Fokker 100', ['fokker100']),
  'f28':           ('Fokker F28 Mk1000.psd', 'Fokker F28', ['f28']),
  'hs748':         ('Hawker Siddeley HS748.psd', 'Hawker Siddeley 748', ['hs748']),
  'il62':          ('Il-62 RELEASE VERSION.psd', 'Ilyushin Il-62', ['il62m']),
  'il86':          ('Ilyushin Il-86.psd', 'Ilyushin Il-86', ['il86']),
  'il96-300':      ('Ilyushin Il-96-300.psd', 'Ilyushin Il-96-300', ['il96300']),
  'l1011':         ('Lockheed L-1011-1.psd', 'Lockheed L-1011 TriStar', ['l1011']),
  'md11':          ('McDonnell Douglas MD-11.psd', 'McDonnell Douglas MD-11', ['md11']),
  'md80':          ('McDonnell Douglas MD-80.psd', 'McDonnell Douglas MD-80', ['md80']),
  'md90':          ('McDonnell Douglas MD-90.psd', 'McDonnell Douglas MD-90', ['md90']),
  'saab2000':      ('SAAB 2000.psd', 'Saab 2000', ['saab2000']),
  'ssj100':        ('Sukhoi Superjet 100.psd', 'Sukhoi Superjet 100', ['ssj100']),
  'tu154m':        ('Tupolev Tu-154M.psd', 'Tupolev Tu-154M', ['tu154m']),
  'tu204':         ('Tupolev Tu-204.psd', 'Tupolev Tu-204', ['tu204']),
  'caravelle':     ('se210 caravelle III template.psd', 'Sud Aviation Caravelle', ['caravelle']),
}

PART = {'fuselage': 0, 'fin': 1, 'wing': 2, 'winglet': 3, 'engine': 4, 'stab': 5}
HIDE = re.compile(r'METAL|DIRT|^BACKGROUND|^BG$|^BG\b|RACCOON|BANDIT|CHROME')
IGNORE = re.compile(r'DETAIL|EFFECT|WINDOW|DOOR|COCKPIT|ANTENNA|STROBE|LIGHT|SHADOW|LOGO|PITOT|PROBE|WIPER|SATCOM|GEAR|WHEEL|STAIR|STEP|HATCH|TAILSKID|VORTEX|FRAME|GLASS|REFLECT|TRIM|STATIC|WELCOME|EYEBROW|VENTRAL|WINGROOT|FX|PASSENGER|CAM\b|MECH|DUMMY')
ENGINE = re.compile(r'ENGINE|PROP|SPINNER|BLADE|PYLON|NOZZLE|EXHAUST|COWL|CORE|NACELLE|^(GE|RR|PW|CFM|IAE|EA|GP|LEAP|TRENT|CF6|JT9D|PW\d+|GE ?90|GP7\d+)\b')

def classify(name):
    n = name.upper().strip()
    if IGNORE.search(n): return None
    if re.search(r'ELEVATOR|STABILI|H-STAB|HSTAB|HORIZONTAL', n): return 'stab'
    if re.match(r'WING_(WF|S|W)\b', n): return 'wing'
    if re.search(r'WINGLET|SHARKLET|SCIMITAR|WINGTIP|WING ?FENCE|WING_WF|FENCE', n): return 'winglet'
    if re.match(r'WING|FLAP|SURFACE', n): return 'wing'
    if ENGINE.search(n): return 'engine'
    if re.match(r'TAIL|FIN\b|FIN_|FINS?$', n): return 'fin'
    if re.match(r'FUSELAGE|BODY|NOSE|CONFIG|P2F|FREIGHTER', n): return 'fuselage'
    return None

def cls_for(layer):
    """Leaf name first, then the nearest group that says what it is."""
    l = layer
    while l is not None and getattr(l, 'name', None) is not None and not isinstance(l, PSDImage):
        c = classify(l.name)
        if c or IGNORE.search(l.name.upper()): return c
        l = l.parent
    return None

def hidden(layer):
    l = layer
    while l is not None and not isinstance(l, PSDImage):
        if HIDE.search(l.name.upper().strip()): return True
        l = l.parent
    return False

def build(tid, psd_dir):
    fname, name, _ = PACK[tid]
    psd = PSDImage.open(os.path.join(psd_dir, fname))
    W, H = psd.size
    full = lambda l: l.bbox[0] <= 2 and l.bbox[1] <= 2 and l.bbox[2] >= W - 2 and l.bbox[3] >= H - 2
    drop = set()
    for l in psd.descendants():
        if hidden(l): drop.add(id(l))
        elif not l.is_group() and full(l) and cls_for(l) is None: drop.add(id(l))   # flat background
    # A bare-metal finish is often a visible METAL layer over a hidden BASE:
    # with the metal gone, the base (white) has to come back on.
    revive = set()
    for l in psd.descendants():
        if not l.visible and re.search(r'\bBASE\b', l.name.upper()):
            sibs = l.parent if l.parent is not None else psd
            if any(re.search('METAL', x.name.upper()) for x in sibs if x is not l):
                revive.add(id(l))
    def keep(l):
        x = l
        while x is not None and not isinstance(x, PSDImage):
            if id(x) in drop: return False
            if not x.visible and id(x) not in revive: return False
            x = x.parent
        return True
    img = psd.composite(layer_filter=keep, force=True).convert('RGBA')
    a = np.array(img)
    owner = np.full((H, W), 255, np.uint8)
    for l in psd.descendants():
        if l.is_group() or not keep(l): continue
        c = cls_for(l)
        if c is None: continue
        try: li = l.composite(force=True)
        except Exception: li = None
        if li is None: continue
        la = np.array(li.convert('RGBA'))[:, :, 3]
        x0, y0 = l.bbox[0], l.bbox[1]
        h, w = la.shape
        sx0, sy0 = max(0, -x0), max(0, -y0)
        dx0, dy0 = max(0, x0), max(0, y0)
        ww, hh = min(w - sx0, W - dx0), min(h - sy0, H - dy0)
        if ww <= 0 or hh <= 0: continue
        m = la[sy0:sy0 + hh, sx0:sx0 + ww] > 128
        owner[dy0:dy0 + hh, dx0:dx0 + ww][m] = PART[c]
    alpha = a[:, :, 3]
    owner[owner == 255] = 0
    owner[alpha == 0] = 0
    # nose to the left, as the painter expects
    fin_x = np.nonzero(owner == PART['fin'])[1]
    if fin_x.size and fin_x.mean() < W / 2:
        a = a[:, ::-1].copy(); owner = owner[:, ::-1].copy(); alpha = a[:, :, 3]
    # crop to the aircraft with a small margin
    ys, xs = np.nonzero(alpha > 8)
    m = 8
    x0, x1 = max(0, xs.min() - m), min(W, xs.max() + m + 1)
    y0, y1 = max(0, ys.min() - m), min(H, ys.max() + m + 1)
    a = a[y0:y1, x0:x1]; owner = owner[y0:y1, x0:x1]
    s = WIDTH / a.shape[1]
    out_w, out_h = WIDTH, max(1, round(a.shape[0] * s))
    im = Image.fromarray(a, 'RGBA').resize((out_w, out_h), Image.LANCZOS)
    ow = np.array(Image.fromarray(owner, 'L').resize((out_w, out_h), Image.NEAREST))
    alpha = np.array(im)[:, :, 3]
    ow[alpha < 8] = 0
    fix_fin(ow, alpha)
    return name, np.array(im), ow

def fix_fin(ow, alpha):
    """Fin drawn inside the body layer (Tu-154 and friends): call the body
    above the crown, in the aft third, the fin."""
    a = alpha > 40
    if ((ow == PART['fin']) & a).sum() > 0.004 * a.sum(): return
    xs = np.nonzero(a.any(0))[0]
    nose, tail = xs.min(), xs.max(); L = tail - nose
    fus = (ow == PART['fuselage']) & a
    tops = [np.nonzero(fus[:, x])[0].min() for x in range(int(nose + 0.15 * L), int(nose + 0.3 * L)) if fus[:, x].any()]
    crown = int(np.median(tops))
    reg = np.zeros_like(fus); reg[:crown - 2, int(nose + 0.62 * L):] = True
    ow[fus & reg] = PART['fin']

def landmarks(tid, name, px, ow):
    H, W = ow.shape
    alpha = px[:, :, 3] > 40
    lum = px[:, :, :3].astype(int).sum(2) / 3
    xs = np.nonzero(alpha.any(0))[0]
    nose = int(xs.min())
    finmask = (ow == PART['fin']) & alpha
    tail = int(max(np.nonzero(finmask.any(0))[0].max() if finmask.any() else xs.max(), 0))
    L = tail - nose
    fus = (ow == PART['fuselage']) & alpha
    tops, bots = [], []
    for x in range(int(nose + 0.12 * L), int(nose + 0.30 * L)):
        col = np.nonzero(fus[:, x])[0]
        if col.size > 4: tops.append(col.min()); bots.append(col.max())
    crown, belly = int(np.median(tops)), int(np.median(bots))
    fh = belly - crown
    # window row: dark pixels on the fuselage, forward half
    band = (lum < 90) & fus
    rows = band[:, int(nose + 0.15 * L):int(nose + 0.6 * L)].sum(1).astype(float)
    rows[:crown + int(0.1 * fh)] = 0; rows[belly - int(0.25 * fh):] = 0
    if rows.max() > 5:
        pk = int(rows.argmax()); thr = rows.max() * 0.35
        wt = pk
        while wt > crown and rows[wt - 1] > thr: wt -= 1
        wb = pk
        while wb < belly and rows[wb + 1] > thr: wb += 1
    else:
        wt, wb = crown + int(0.33 * fh), crown + int(0.42 * fh)
    if wb - wt < 2: wb = wt + 2
    if wt - crown < 0.18 * fh: wt = crown + int(0.18 * fh); wb = max(wb, wt + 2)
    # fin logo box: on the fin above the crown
    fin_rows = np.nonzero(finmask[:crown].any(1))[0]
    ftop = int(fin_rows.min()) if fin_rows.size else max(0, crown - fh)
    span = crown - ftop
    cy = int(ftop + 0.5 * span)
    row = np.nonzero(finmask[cy])[0]
    if row.size: cx, fw = int(row.mean()), int(row.max() - row.min())
    else: cx, fw = int(tail - 0.08 * L), int(0.1 * L)
    size = int(max(8, min(0.62 * fw, 0.55 * span)))
    tband = wt - crown
    fl = int(round(0.56 * tband))
    spec = {
        'id': tid, 'name': name,
        'url': f'/livery/{tid}.webp', 'parts': f'/livery/{tid}-parts.png',
        'credit': CREDIT, 'size': [W, H],
        'body': {'crown': crown, 'belly': belly, 'windowTop': int(wt), 'windowBottom': int(wb), 'noseX': nose, 'tailX': tail},
        'titles': {'x0': int(nose + 0.16 * L), 'x1': int(nose + 0.42 * L)},
        'logo': {'cx': cx, 'cy': cy, 'size': size},
        'fuselageLogo': {'cy': int(crown + 0.33 * tband), 'size': fl, 'gap': max(2, int(0.38 * fl))},
    }
    return spec

CREDIT = 'Aircraft artwork from the Airline Empires community'

def main():
    psd_dir = sys.argv[1]
    only = sys.argv[2:]
    os.makedirs(OUT_DIR, exist_ok=True)
    cache = os.path.join(ROOT, 'tools', 'livery-specs.json')
    specs = json.load(open(cache)) if os.path.exists(cache) else {}
    for tid in PACK:
        if only and tid not in only: continue
        try:
            name, px, ow = build(tid, psd_dir)
            Image.fromarray(px, 'RGBA').save(os.path.join(OUT_DIR, f'{tid}.webp'), quality=90, method=6)
            pm = np.zeros((*ow.shape, 4), np.uint8); pm[:, :, 0] = ow; pm[:, :, 3] = 255
            Image.fromarray(pm, 'RGBA').save(os.path.join(OUT_DIR, f'{tid}-parts.png'), optimize=True)
            specs[tid] = landmarks(tid, name, px, ow)
            specs[tid]['aircraft'] = PACK[tid][2]
            print('ok', tid, flush=True)
        except Exception as e:
            print('FAIL', tid, e, flush=True)
        json.dump(specs, open(cache, 'w'), indent=1)
    write_js(specs)

def write_js(specs):
    lines = ['// GENERATED by tools/build-livery-templates.py from the Airline Empires',
             '// community template pack. Do not hand-edit: change PACK in the script and',
             '// re-run it. Each template paints from a part map (parts) instead of polygons.',
             '', 'export const PACK_TEMPLATES = {']
    for tid in PACK:
        if tid in specs: lines.append(f'  {json.dumps(tid)}: {json.dumps(specs[tid])},')
    lines += ['};', '']
    open(JS_OUT, 'w').write('\n'.join(lines))

if __name__ == '__main__':
    main()
