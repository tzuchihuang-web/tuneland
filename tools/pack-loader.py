# Packs the frames from render-loader.mjs: halves them (the render is supersampled), builds the car sheet and prints its table.
from PIL import Image
import json, math, sys
src = sys.argv[1] if len(sys.argv) > 1 else '/tmp/loader-out'; dst = '/home/user/tuneland/public/img/loader'
fr = json.load(open(f'{src}/frames.json'))
half = lambda im: im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
ims = [half(Image.open(f'{src}/f{i:03d}.png')) for i in range(len(fr))]
cols = 10; cw = max(i.width for i in ims); ch = max(i.height for i in ims)
sheet = Image.new('RGBA', (cols * cw, math.ceil(len(ims) / cols) * ch), (0, 0, 0, 0)); meta = []
for i, (im, f) in enumerate(zip(ims, fr)):
    sx, sy = (i % cols) * cw, (i // cols) * ch; sheet.paste(im, (sx, sy)); meta.append([sx, sy, im.width, im.height, f['x'] // 2, f['y'] // 2])
sheet.save(f'{dst}/car.webp', 'WEBP', quality=80, alpha_quality=70, method=6)
base = half(Image.open(f'{src}/base.png')); base.save(f'{dst}/track.webp', 'WEBP', quality=92, method=6)
json.dump({'w': base.width, 'h': base.height, 'frames': meta}, open(f'{src}/meta.json', 'w'), separators=(',', ':'))
print(base.size, sheet.size)
