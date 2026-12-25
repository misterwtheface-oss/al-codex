"""Lapidary Codex data build (DAT-1, DAT-3, D-006, D-009): trims and copies the extract's codex table into the shipped
data file and ships the textures it references with provenance. No game rule is computed here.

    python tools/build_data.py [--strict]

Input: ../_al_extract/data/app/codex.json (python ../_al_extract/tools/build_codex.py first).
Output: data/data.js (window.AL = {...}), data/provenance.json, assets/**.webp; then tools/app/stamp_cache.py.
"""
import json, os, subprocess, sys, zlib

from PIL import Image, ImageChops, ImageFilter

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

# seller portraits (BUY-7): the seated counter scene. Map_Game places SM_GuestPlane_Arm 19 units nearer the camera than
# SM_GuestPlane_Sit_Body, so in game the hands land on the desk top just past its far edge, where the body texture is cut
# (row 1454 on every seated body). Rebuilt here: body above the desk edge, desk planks below (the game's worn wood),
# the arm layer moved down until the fingertips pass the edge, its soft shadow on the planks; cut to the lit part (the
# game draws head and shoulders as a black silhouette).
DESK_WOOD = TEX.replace('UIMisc/Texture/', 'WorkPawns/FacetTableClutter/T_FacetClutter_Wood_BaseColor.png')
DESK_H, FINGER = 140, 30  # desk band below the edge; how far fingertips reach past it (source pixels)


def solid(a):
    return a.point(lambda v: 255 if v > 8 else 0)  # skip the faint alpha noise around the sprites


def counter_scene(ims):
    body, arm, wood = ims
    edge = solid(body.getchannel('A')).getbbox()[3]
    abox = solid(arm.getchannel('A')).getbbox()
    dy = max(0, edge + FINGER - abox[3])
    sc = Image.new('RGBA', (body.width, edge + DESK_H), (0, 0, 0, 0))
    sc.alpha_composite(body.crop((0, 0, body.width, edge)))
    w = wood.convert('RGB').resize((body.width, round(wood.height * body.width / wood.width)), Image.LANCZOS)
    desk = w.crop((0, 0, body.width, DESK_H))
    shade = Image.linear_gradient('L').resize((body.width, DESK_H)).point(lambda v: round(150 - v * 0.35))  # lit far edge
    desk = ImageChops.multiply(desk, Image.merge('RGB', [shade] * 3))
    sc.paste(desk, (0, edge))
    sc.paste((214, 180, 140, 255), (0, edge, body.width, edge + 3))  # worn highlight on the far edge
    moved = Image.new('RGBA', sc.size, (0, 0, 0, 0))
    moved.alpha_composite(arm.crop((0, 0, arm.width, sc.height - dy)), (0, dy))
    shadow = Image.new('RGBA', sc.size, (0, 0, 0, 0))
    mask = Image.new('L', sc.size, 0)
    mask.paste(moved.getchannel('A').filter(ImageFilter.GaussianBlur(14)).point(lambda v: round(v * 0.55)), (6, 10))
    mask.paste(0, (0, 0, sc.width, edge))  # the shadow falls on the desk only
    shadow.putalpha(mask)
    sc.alpha_composite(shadow)
    sc.alpha_composite(moved)
    return sc


def lit_top(im):
    px = im.convert('L').point(lambda v: 255 if v > 24 else 0)
    lit = ImageChops.multiply(im.getchannel('A').point(lambda v: 255 if v > 128 else 0), px)
    rows = [lit.crop((0, y, im.width, y + 1)).histogram()[255] for y in range(0, im.height, 4)]
    return next(i * 4 for i, n in enumerate(rows) if n > im.width * 0.03)


def scene_box(layers):
    body, arm = (Image.open(os.path.join(X, p)).convert('RGBA') for p in layers)
    b, a = solid(body.getchannel('A')).getbbox(), solid(arm.getchannel('A')).getbbox()
    dy = max(0, b[3] + FINGER - a[3])  # the moved arm layer brings its black shoulders down with it
    return (min(b[0], a[0]), max(lit_top(body), lit_top(arm) + dy), max(b[2], a[2]), b[3] + DESK_H)


for s_ in codex['sellers']:
    layers = [p for p in (s_.get('portrait') or []) if p]
    s_['portrait'] = None
    if len(layers) == 2:
        key = layers[0].rsplit('/', 1)[1][:-4]
        s_['portrait'] = sh.ver(sh.ship(layers[0], 'seller', 'p_%x' % zlib.crc32(key.encode()), size=480, quality=82,
                                        box=scene_box(layers), over=[layers[1], DESK_WOOD], fn=counter_scene))

KEEP_M = ('id', 'name', 'nameSource', 'description', 'order', 'family', 'color', 'role', 'hardness', 'toughness', 'price',
          'gemRank', 'qualityEnabled', 'facetable', 'heat', 'safe', 'extraction', 'effects', 'refGem', 'sources',
          'firstLicence', 'firstChance', 'bestChance', 'notes', 'valueRank', 'shade', 'band', 'torchHex', 'torchVisible')
minerals = [{k: m[k] for k in KEEP_M if k in m} for m in codex['minerals']]
used_ores = {s['ore'] for m in minerals for s in m['sources']}
ores = codex['ores']
for o in ores:  # the app reads avgPiece / maxPiece / pieces / sizeEst; sizeBasis and countEst stay in the extract
    for m in o['minerals']:
        m.pop('sizeBasis', None); m.pop('countEst', None)

# talent tree (TAL-1): white mask textures, tinted by the app with the game's state colours (WBP_Talent)
tal = codex['talents']
tal['frames'] = {k: sh.ver(sh.ship(v, 'talent', 'frame_' + k.lower(), size=96)) for k, v in tal['frames'].items()}
tal.pop('center', None)
for t in tal['tree']:
    t['icon'] = sh.ver(sh.ship(t['icon'], 'talent', os.path.basename(t['icon'])[:-4].lower(), size=64))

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
    'calc': codex['calc'],
    'selling': codex['selling'],
    'talents': tal,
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
         + [v for v in data['ui'].values() if v] + [s_['portrait'] for s_ in data['sellers'] if s_.get('portrait')]
         + list(tal['frames'].values()) + [t['icon'] for t in tal['tree']])
errors += ['talent %s has no icon' % t['id'] for t in tal['tree'] if not t['icon']]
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
