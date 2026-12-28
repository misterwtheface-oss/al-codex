"""Lapidary Codex data build (DAT-1, DAT-3, D-006, D-009): trims and copies the extract's codex table into the shipped
data file and ships the textures it references with provenance. No game rule is computed here.

    python tools/build_data.py [--strict]

Input: ../_al_extract/data/app/codex.json (python ../_al_extract/tools/build_codex.py first).
Output: data/data.js (window.AL = {...}), data/provenance.json, assets/**.webp; then tools/app/stamp_cache.py.
"""
import hashlib, json, os, re, subprocess, sys, zlib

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
# frame = WBP_GCMCWindow's DefaultWindowBrush (style 0, every window but WBP_ProbeScan, which alone picks CopperEtched)
# line = WBP_GCMCLine separator; band = T_GFCenterGradient (item detail header Border_Item, talent title tinted #8AFFA3);
# sel = T_GFSelected (WBP_GCMCToggle hover/on, list selection)
for key, name in [('frame', 'T_GFWindow_Base'), ('button', 'T_GCMCButton'), ('deco', 'T_GCMCTitleDeco'),
                  ('licence', 'T_Icon_License'), ('coin', 'T_Icon_Coin1'), ('band', 'T_GFCenterGradient'),
                  ('sel', 'T_GFSelected'), ('relic', 'T_Icon_Relic')]:
    ui[key] = sh.ship(TEX + name + '.png', 'ui', key)
# WBP_GCMCLine draws T_GFWindow_Line at 50 % (tint #7FFFFFFF): baked in, as CSS cannot fade a border-image
def _half(ims):
    im = ims[0]
    return Image.merge('RGBA', (*im.convert('RGB').split(), im.getchannel('A').point(lambda v: v // 2)))
ui['line'] = sh.ship(TEX + 'T_GFWindow_Line.png', 'ui', 'line', fn=_half)
# white-on-black marks turned into alpha masks (alpha = luminance) so CSS can tint them like the game's brush tints:
# bullet = WBP_DetailItem Icon (GFWindow_Rec2, 40 % white)
def _lum_mask(ims):
    im = ims[0]
    a = ImageChops.multiply(im.convert('L'), im.getchannel('A'))
    return Image.merge('RGBA', (*Image.new('RGB', im.size, (255, 255, 255)).split(), a))
# iconframe = WBP_GCMCIcon Border brush T_GFIcon (black fill, white outline; the outline takes the Border colour)
for key, name in [('bullet', 'GFWindow_Rec2'), ('iconframe', 'T_GFIcon')]:
    ui[key] = sh.ship(TEX + name + '.png', 'ui', key, fn=_lum_mask)
# the diamond on the window's top edge: WBP_GCMCWindow Image_Rec, 25 px, tint #B89B87 (shown in style 0 only)
REC_TINT = (0xB8, 0x9B, 0x87)
def _tint(ims):
    im = ims[0]
    return Image.merge('RGBA', (*ImageChops.multiply(im.convert('RGB'), Image.new('RGB', im.size, REC_TINT)).split(),
                                im.getchannel('A')))
ui['node'] = sh.ship(TEX + 'T_WindowRec_New.png', 'ui', 'node', fn=_tint)

# codex row icons (REV-3): the icons FunctionLibraryGCMC:CreateMineralDetailItems hands each WBP_DetailItem, in the
# codex's own row order; gem ability = RefreshMineralDetails' T_Icon_DiamondRing
CODEX_ICONS = [('gemLevel', 'CharacterAndItem/ItemSystem/Textures/T_Icon_Achievement'), ('hardness', 'UIMisc/Texture/T_Icon_Pickaxe'),
               ('toughness', 'UIMisc/Texture/T_Icon_Spade'), ('color', 'UIMisc/Texture/T_Icon_Palette'),
               ('price', 'UIMisc/Texture/T_Icon_Cash_BagMoney'), ('facet', 'UIMisc/Texture/T_Icon_CutDiamond'),
               ('material', 'UIMisc/Texture/T_Icon_Ore'), ('physical', 'UIMisc/Texture/T_Icon_Chisel'),
               ('acid', 'UIMisc/Texture/T_Icon_JewelryDesign_AlchemyFlask'), ('ability', 'UIMisc/Texture/T_Icon_DiamondRing')]
codex_icons = {k: sh.ship('assets/tex/GCMC/Content/AGCMC/' + p_ + '.png', 'codex', k, size=48) for k, p_ in CODEX_ICONS}
# slot icons (LED-59): wear slots by jewellery type = WBP_JewelrySlot 0210-0335 (switch on DA_Slot.JewelryType); display units
# by EDisplayUnitType = BP_DisplayUnit DisplayRuntime icon map
WEAR_ICONS = [('Necklace', 'UIMisc/Texture/T_Icon_Necklace'), ('Ring', 'UIMisc/Texture/T_Icon_DiamondRing'),
              ('Earring', 'UIMisc/Texture/T_Icon_SingleEarring'), ('Crown', 'UIMisc/Texture/T_Icon_JewelryDesign_CrownGem')]
DISP_ICONS = [('Relic', 'UIMisc/Texture/T_Icon_Relic'), ('Mineral', 'UIMisc/Texture/T_Icon_Ore'), ('FacetedGem', 'UIMisc/Texture/T_Icon_CutDiamond'),
              ('Ring', 'UIMisc/Texture/T_Icon_Ring'), ('Necklace', 'UIMisc/Texture/T_Icon_Necklace'), ('Earring', 'UIMisc/Texture/T_Icon_DropEarrings'),
              ('Any', 'CharacterAndItem/ItemSystem/Textures/T_ItemIcon_RandomDice')]
slot_icons = {'wear': {k: sh.ship('assets/tex/GCMC/Content/AGCMC/' + p_ + '.png', 'slot', 'w' + k, size=48) for k, p_ in WEAR_ICONS},
              'disp': {k: sh.ship('assets/tex/GCMC/Content/AGCMC/' + p_ + '.png', 'slot', 'd' + k, size=48) for k, p_ in DISP_ICONS}}

fam_icon = {}
for f in codex['families']:
    rel = sh.ship(f['icon'], 'family', f['id'].replace('Material_', '').lower(), size=64) if f['icon'] else None
    f['icon'] = sh.ver(rel)
for l in codex['licences']:
    l['icon'] = sh.ver(sh.ship(l['icon'], 'licence', 'lic%d' % l['level'], size=96)) if l['icon'] else None

# seller portraits (BUY-7): the seated counter scene rendered by the extract (tools/build_counter.py: body plane, the
# counter mesh with its own wood, arm plane, from the game's camera; data/app/counter.json). Shipped here cut to the lit
# part above the desk (the game draws head and shoulders as a black silhouette) plus a desk band below its back edge.
DESK_H = 150  # desk band below the counter's back edge (scene pixels)
_recs = json.load(open(os.path.join(X, 'data', 'app', 'counter.json'), encoding='utf-8'))['records']
scenes = {r['seller']: r for r in _recs if 'seller' in r}
guest_scenes = {r['guest']: r for r in _recs if 'guest' in r}   # SEL-6: commission customers' counter sprite


def solid(a):
    return a.point(lambda v: 255 if v > 8 else 0)  # skip the faint alpha noise around the sprites


def lit_top(im):
    """first row below the game's black head-and-shoulders silhouette: near-black (< 6) under 3 % of the opaque pixels"""
    op = im.getchannel('A').point(lambda v: 255 if v > 128 else 0)
    blk = ImageChops.multiply(op, im.convert('L').point(lambda v: 255 if v < 6 else 0))
    for y in range(0, im.height, 2):
        n = op.crop((0, y, im.width, y + 1)).histogram()[255]
        if n > im.width * 0.03 and blk.crop((0, y, im.width, y + 1)).histogram()[255] < n * 0.03:
            return y + 4
    return 0


def scene_box(rec):
    im = Image.open(os.path.join(X, rec['file'])).convert('RGBA')
    fig = im.crop((0, 0, im.width, rec['deskRow']))   # the figure above the desk sets the width
    b = solid(fig.getchannel('A')).getbbox()
    return (b[0], lit_top(fig), b[2], min(im.height, rec['deskRow'] + DESK_H))


for s_ in codex['sellers']:
    rec, had = scenes.get(s_['id']), any(s_.get('portrait') or [])
    s_['portrait'] = None
    if rec:
        key = os.path.basename(rec['file'])[:-4]
        s_['portrait'] = sh.ver(sh.ship(rec['file'], 'seller', 'p_%x' % int(key[2:], 16), size=480, quality=82, box=scene_box(rec)))
    elif STRICT and had:
        sys.exit('seller %s has a sprite but no counter scene (run _al_extract/tools/build_counter.py)' % s_['id'])

guest_ids = {g['id'] for g in codex.get('guests', [])}
for c in codex['selling']['customers']:
    rec = guest_scenes.get(c.pop('guest', None) or '')
    c['portrait'] = None
    if rec:
        key = os.path.basename(rec['file'])[:-4]
        c['portrait'] = sh.ver(sh.ship(rec['file'], 'guest', 'p_%x' % int(key[2:], 16), size=480, quality=82, box=scene_box(rec)))
    elif STRICT and c['id'] in guest_ids:
        sys.exit('customer %s has a sprite but no counter scene (run _al_extract/tools/build_counter.py)' % c['id'])

# item sellers (BUY-15, LED-31): counter sprite from the guest scenes, each item's own icon
for s_ in codex['itemSellers']:
    rec = guest_scenes.get(s_['id'])
    s_.pop('source', None)
    s_['portrait'] = None
    if rec:
        key = os.path.basename(rec['file'])[:-4]
        s_['portrait'] = sh.ver(sh.ship(rec['file'], 'guest', 'p_%x' % int(key[2:], 16), size=480, quality=82, box=scene_box(rec)))
    elif STRICT:
        sys.exit('item seller %s has no counter scene (run _al_extract/tools/build_counter.py)' % s_['id'])
    for g in s_['goods']:
        g['icon'] = sh.ver(sh.ship(g['icon'], 'item', os.path.basename(g['icon'])[:-4].lower(), size=64)) if g['icon'] else None

# tool upgrades (LED-37): each tool's own icon; tier 0 is the tool as bought and never on sale
for t in codex['toolUpgrades']:
    t['icon'] = sh.ver(sh.ship(t['icon'], 'item', os.path.basename(t['icon'])[:-4].lower(), size=64)) if t['icon'] else None
    t.pop('ev', None)
# house upgrades and display cabinets (LED-39): evidence stays in ev
for u in codex['houseUpgrades']['units'] + codex['houseUpgrades']['cabinets']:
    u.pop('ev', None)

KEEP_M = ('id', 'name', 'nameSource', 'description', 'order', 'family', 'color', 'role', 'hardness', 'toughness', 'price',
          'gemRank', 'qualityEnabled', 'facetable', 'heat', 'safe', 'extraction', 'effects', 'refGem', 'sources',
          'firstLicence', 'firstChance', 'bestChance', 'notes', 'valueRank', 'shade', 'band', 'torchHex', 'torchVisible', 'codexRows', 'colourPairs')
minerals = [{k: m[k] for k in KEEP_M if k in m} for m in codex['minerals']]
used_ores = {s['ore'] for m in minerals for s in m['sources']}
ores = codex['ores']
for o in ores:  # the app reads avgPiece / maxPiece / pieces / sizeEst / countEst (ledger piece limits, D-073); sizeBasis stays in the extract
    for m in o['minerals']:
        m.pop('sizeBasis', None)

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
    'itemSellers': codex['itemSellers'],
    'auctions': codex['auctions'],
    'effects': codex['effects'],
    'slots': codex['slots'],
    'calc': codex['calc'],
    'startStones': codex['startStones'],
    'gifts': codex['gifts'],
    'reserve': codex['reserve'],
    'toolUpgrades': codex['toolUpgrades'],
    'startTools': codex['startTools'],
    'attraction': codex['attraction'],
    'houseUpgrades': codex['houseUpgrades'],
    'displaySlots': codex['displaySlots'],
    'slotIcons': {g: {k: sh.ver(v) for k, v in m.items()} for g, m in slot_icons.items()},
    'relics': codex['relics'],
    'selling': codex['selling'],
    'talents': tal,
    'ev': codex['ev'],
    'ui': {k: sh.ver(v) for k, v in ui.items()},
    'codexIcons': {k: sh.ver(v) for k, v in codex_icons.items()},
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
         + [v for v in data['ui'].values() if v] + list(data['codexIcons'].values()) + [v for g in data['slotIcons'].values() for v in g.values()] + [s_['portrait'] for s_ in data['sellers'] if s_.get('portrait')]
         + [c['portrait'] for c in data['selling']['customers'] if c.get('portrait')]
         + [s_['portrait'] for s_ in data['itemSellers'] if s_['portrait']] + [g['icon'] for s_ in data['itemSellers'] for g in s_['goods'] if g['icon']]
         + [t['icon'] for t in data['toolUpgrades'] if t['icon']] + list(tal['frames'].values()) + [t['icon'] for t in tal['tree']])
errors += ['tool %s has no icon' % t['id'] for t in data['toolUpgrades'] if not t['icon']]
errors += ['talent %s has no icon' % t['id'] for t in tal['tree'] if not t['icon']]
errors += ['seller %s has no portrait' % s_['name'] for s_ in data['sellers'] + data['itemSellers'] if not s_.get('portrait')]
errors += ['item %s has no icon' % g['id'] for s_ in data['itemSellers'] for g in s_['goods'] if not g['icon']]
if errors:
    print('\n'.join(errors))
    if STRICT: sys.exit(1)

os.makedirs(os.path.join(APP, 'data'), exist_ok=True)
js = 'window.AL=' + json.dumps(data, ensure_ascii=False, separators=(',', ':'), sort_keys=False) + ';\n'
p = os.path.join(APP, 'data', 'data.js')
if not os.path.exists(p) or open(p, encoding='utf-8').read() != js:
    open(p, 'w', encoding='utf-8', newline='\n').write(js)
sh.write_provenance()
# offline list for sw.js (D-067): every asset URL data.js names, ?v= included (the exact URLs the app requests)
urls = sorted(set(re.findall(r'"(assets/[^"]+)"', js)))
pre = json.dumps({'v': hashlib.md5('\n'.join(urls).encode()).hexdigest()[:8], 'urls': urls}, separators=(',', ':')) + '\n'
p = os.path.join(APP, 'precache-list.json')
if not os.path.exists(p) or open(p, encoding='utf-8').read() != pre:
    open(p, 'w', encoding='utf-8', newline='\n').write(pre)
print('data.js %d KB: %d minerals, %d ores, %d sellers, %d effects; %d assets' % (
    len(js.encode()) // 1024, len(minerals), len(ores), len(data['sellers']), len(data['effects']), len(sh.prov)))
subprocess.run([sys.executable, os.path.join(WS, 'tools', 'app', 'stamp_cache.py'), APP], check=False)
