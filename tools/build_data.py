"""Lapidary Codex data build (DAT-1, DAT-3, D-006, D-009): trims and copies the extract's codex table into the shipped
data file and ships the textures it references with provenance. No game rule is computed here.

    python tools/build_data.py [--strict]

Input: ../_al_extract/data/app/codex.json (python ../_al_extract/tools/build_codex.py first).
Output: data/data.js (window.AL = {...}), data/provenance.json, assets/**.webp; then tools/app/stamp_cache.py.
"""
import json, os, subprocess, sys, zlib

from PIL import Image, ImageChops

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.dirname(APP)
X = os.path.join(WS, '_al_extract')
sys.path.insert(0, os.path.join(WS, 'tools', 'app'))
from assets import Shipper  # noqa: E402

STRICT = '--strict' in sys.argv
codex = json.load(open(os.path.join(X, 'data', 'app', 'codex.json'), encoding='utf-8'))
sh = Shipper(APP, X)
TEX = 'assets/tex/GCMC/Content/AGCMC/UIMisc/Texture/'

# UI chrome from the game (DESIGN.md § Signature)
ui = {}
for key, name in [('frame', 'T_GCMCWindow_CopperEtched'), ('button', 'T_GCMCButton'), ('deco', 'T_GCMCTitleDeco'),
                  ('licence', 'T_Icon_License'), ('coin', 'T_Icon_Coin1')]:
    ui[key] = sh.ship(TEX + name + '.png', 'ui', key)

fam_icon = {}
for f in codex['families']:
    rel = sh.ship(f['icon'], 'family', f['id'].replace('Material_', '').lower(), size=64) if f['icon'] else None
    f['icon'] = sh.ver(rel)
for l in codex['licences']:
    l['icon'] = sh.ver(sh.ship(l['icon'], 'licence', 'lic%d' % l['level'], size=96)) if l['icon'] else None

# seller portraits (BUY-7): the seated counter sprite (body with the arm layer on top, as BP_ReceptionTable places
# them), cut to its lit part; the game draws head and shoulders as a black silhouette
def lit_box(layers):
    im = Image.open(os.path.join(X, layers[0])).convert('RGBA')
    for o in layers[1:]:
        im = Image.alpha_composite(im, Image.open(os.path.join(X, o)).convert('RGBA'))
    a, px = im.getchannel('A'), im.convert('L').point(lambda v: 255 if v > 24 else 0)
    lit = ImageChops.multiply(a.point(lambda v: 255 if v > 128 else 0), px)
    rows = [lit.crop((0, y, im.width, y + 1)).histogram()[255] for y in range(0, im.height, 4)]
    top = next(i * 4 for i, n in enumerate(rows) if n > im.width * 0.03)
    l, _, r, b = a.point(lambda v: 255 if v > 8 else 0).crop((0, top, im.width, im.height)).getbbox()  # skip faint alpha noise
    return (l, top, r, top + b)


for s_ in codex['sellers']:
    layers = [p for p in (s_.get('portrait') or []) if p]
    s_['portrait'] = None
    if layers:
        key = layers[0].rsplit('/', 1)[1][:-4]
        s_['portrait'] = sh.ver(sh.ship(layers[0], 'seller', 'p_%x' % zlib.crc32(key.encode()), size=420, quality=82,
                                        box=lit_box(layers), over=layers[1:]))

KEEP_M = ('id', 'name', 'nameSource', 'description', 'order', 'family', 'color', 'role', 'hardness', 'toughness', 'price',
          'gemRank', 'qualityEnabled', 'facetable', 'heat', 'safe', 'extraction', 'effects', 'refGem', 'sources',
          'firstLicence', 'firstChance', 'bestChance', 'notes', 'valueRank', 'shade', 'band', 'torchHex', 'torchVisible')
minerals = [{k: m[k] for k in KEEP_M if k in m} for m in codex['minerals']]
used_ores = {s['ore'] for m in minerals for s in m['sources']}
ores = codex['ores']
for o in ores:  # the app reads avgPiece / maxPiece / pieces / sizeEst; sizeBasis and countEst stay in the extract
    for m in o['minerals']:
        m.pop('sizeBasis', None); m.pop('countEst', None)

data = {
    'gameBuild': codex['gameBuild'],
    'refGem': codex['refGem'],
    'licences': codex['licences'],
    'auctionLicence': codex['auctionLicence'],
    'families': codex['families'],
    'minerals': minerals,
    'ores': ores,
    'sellers': codex['sellers'],
    'auctions': codex['auctions'],
    'effects': codex['effects'],
    'slots': codex['slots'],
    'jewelryEffectSources': codex['jewelryEffectSources'],
    'calc': codex['calc'],
    'selling': codex['selling'],
    'ev': codex['ev'],
    'ui': {k: sh.ver(v) for k, v in ui.items()},
}

# checks (DAT-1, DAT-3)
errors = list(sh.errors)
ids = {m['id'] for m in minerals}
for m in minerals:
    for s in m['sources']:
        if s['ore'] not in {o['id'] for o in ores}: errors.append('mineral %s -> unknown ore %s' % (m['id'], s['ore']))
    for b in (m.get('extraction') or {}).get('best', []):
        if b['rock'] not in ids: errors.append('mineral %s best rock %s not in codex' % (m['id'], b['rock']))
sh.check([f['icon'] for f in data['families'] if f['icon']] + [l['icon'] for l in data['licences'] if l['icon']]
         + [v for v in data['ui'].values() if v] + [s_['portrait'] for s_ in data['sellers'] if s_.get('portrait')])
errors += ['seller %s has no portrait' % s_['name'] for s_ in data['sellers'] if not s_.get('portrait')]
if errors:
    print('\n'.join(errors))
    if STRICT: sys.exit(1)

os.makedirs(os.path.join(APP, 'data'), exist_ok=True)
js = 'window.AL=' + json.dumps(data, ensure_ascii=False, separators=(',', ':'), sort_keys=False) + ';\n'
p = os.path.join(APP, 'data', 'data.js')
if not os.path.exists(p) or open(p, encoding='utf-8').read() != js:
    open(p, 'w', encoding='utf-8', newline='\n').write(js)
sh.write_provenance()
print('data.js %d KB: %d minerals, %d ores, %d sellers, %d effects; %d assets' % (
    len(js.encode()) // 1024, len(minerals), len(ores), len(data['sellers']), len(data['effects']), len(sh.prov)))
subprocess.run([sys.executable, os.path.join(WS, 'tools', 'app', 'stamp_cache.py'), APP], check=False)
