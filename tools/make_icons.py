"""App icons for the installable web app (D-067): the game's own Gem Cutting talent field art.

Source: _al_extract/assets/tex/GCMC/Content/AGCMC/CharacterAndItem/Ability/DAs_AbilityField/T_AbilityField_GemCut.png
(640 x 640, engraved cut gem on cream). Output: assets/app/icon-192.png, icon-512.png, icon-512-maskable.png
(art inside the 80 % safe circle), apple-touch-icon.png (180). Lanczos downscale only (G-no-ai-scaler).
Usage: python tools/make_icons.py   (re-run only if the source art changes; outputs are committed)
"""
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
SRC = os.path.join(APP, '..', '_al_extract', 'assets', 'tex', 'GCMC', 'Content', 'AGCMC', 'CharacterAndItem',
                   'Ability', 'DAs_AbilityField', 'T_AbilityField_GemCut.png')
OUT = os.path.join(APP, 'assets', 'app')

if not os.path.isfile(SRC):
    sys.exit(f'make_icons: source art missing: {SRC}')
art = Image.open(SRC).convert('RGB')
bg = art.getpixel((4, 4))  # the cream paper of the art itself, so the padding matches it


def fit(size, share):
    """art scaled to `share` of the square, centred on its own paper colour"""
    c = Image.new('RGB', (size, size), bg)
    s = round(size * share)
    c.paste(art.resize((s, s), Image.LANCZOS), ((size - s) // 2, (size - s) // 2))
    return c


os.makedirs(OUT, exist_ok=True)
for name, size, share in [('icon-192.png', 192, 1.0), ('icon-512.png', 512, 1.0),
                          ('icon-512-maskable.png', 512, 0.78), ('apple-touch-icon.png', 180, 0.9)]:
    fit(size, share).save(os.path.join(OUT, name), optimize=True)
    print('make_icons:', name)
