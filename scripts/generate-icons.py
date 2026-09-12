"""Reproduce original hub artwork locally with Pillow; no remote assets."""
from pathlib import Path
from PIL import Image, ImageDraw

assets = Path(__file__).resolve().parents[1] / 'mobile' / 'assets'
assets.mkdir(parents=True, exist_ok=True)
for name, background in [('icon.png', '#f7f5ef'), ('adaptive-icon.png', (0, 0, 0, 0))]:
    image = Image.new('RGBA', (1024, 1024), background)
    d = ImageDraw.Draw(image)
    d.rounded_rectangle((190, 190, 834, 834), 156, fill='#243b44')
    d.rounded_rectangle((274, 282, 494, 502), 38, fill='#edb58f')
    d.rounded_rectangle((524, 282, 744, 502), 38, fill='#a7cbd8')
    # Four dots evoke a tactile tile game.
    for x, y in [(344, 352), (424, 352), (344, 432), (424, 432)]:
        d.ellipse((x-16, y-16, x+16, y+16), fill='#243b44')
    d.line([(312, 676), (470, 676), (470, 568), (662, 568), (662, 696)], fill='#91c6b4', width=85, joint='curve')
    d.ellipse((620, 654, 704, 738), fill='#91c6b4')
    for x in [641, 681]:
        d.ellipse((x-12, 690, x+12, 714), fill='#f7f5ef')
        d.ellipse((x-5, 702, x+5, 712), fill='#243b44')
    d.ellipse((592, 348, 672, 428), fill='#243b44')
    image.save(assets / name)
    print(assets / name)
