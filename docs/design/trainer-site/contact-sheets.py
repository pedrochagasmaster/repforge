"""Lay the unmodified captures of each state into labelled review sheets (WebP).

<state>.webp, the phone sheet, in the format of docs/design/trainer-loop-app: columns EN light, EN dark, PT light,
PT dark; rows 390 normal text, 390 at 200%, 320 normal, 320 at 200%.
<state>-laptop.webp, the laptop sheet: 1280 x 800 at full size, EN light and EN dark over PT light and PT dark.
"""
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

cells = json.loads(Path(sys.argv[1]).read_text())
out = Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 16)
heading = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 24)
paper, ink = '#F4F2EF', '#1B1A17'  # sheet framing only; the frames keep the app's own colours
cols = [('en', 'light'), ('en', 'dark'), ('pt', 'light'), ('pt', 'dark')]
rows = [(390, 'normal', 844), (390, 'text200', 844), (320, 'normal', 568), (320, 'text200', 568)]
cw, gap, top, label = 390, 18, 70, 24
lw, lh = 1280, 800
by_state = {}
for cell in cells:
    by_state.setdefault(cell['state'], []).append(cell)


def find(group, width, text, lang, theme):
    return next((m for m in group if m['width'] == width and m['text'] == text and m['lang'] == lang and m['theme'] == theme), None)


for state, group in by_state.items():
    first = group[0]
    title = f"Slice {first['slice']} · {first['title']}"
    if any(m['width'] < 1024 for m in group):
        height = top + sum(h + label + gap for _, _, h in rows)
        sheet = Image.new('RGB', (gap + len(cols) * (cw + gap), height), paper)
        draw = ImageDraw.Draw(sheet)
        draw.text((gap, 14), title, fill=ink, font=heading)
        draw.text((gap, 44), 'Candidate for owner approval · mock data · columns EN light, EN dark, PT light, PT dark', fill=ink, font=font)
        y = top
        for width, text, h in rows:
            for c, (lang, theme) in enumerate(cols):
                x = gap + c * (cw + gap)
                match = find(group, width, text, lang, theme)
                draw.text((x, y + 2), f"{width} · {lang.upper()} {theme} · {'200% text' if text == 'text200' else 'normal text'}", fill=ink, font=font)
                if match:
                    with Image.open(match['file']) as image:
                        sheet.paste(image.convert('RGB'), (x, y + label))
            y += h + label + gap
        sheet.save(out / f'{state}.webp', quality=82, method=6)
        print(out / f'{state}.webp')
    if any(m['width'] >= 1024 for m in group):
        sheet = Image.new('RGB', (gap + 2 * (lw + gap), top + 2 * (lh + label + gap) + 768 + label + gap), paper)
        draw = ImageDraw.Draw(sheet)
        draw.text((gap, 14), f'{title} · laptop', fill=ink, font=heading)
        draw.text((gap, 44), 'Candidate for owner approval · mock data · 1280 × 800 · EN above, PT below; light left, dark right', fill=ink, font=font)
        for r, lang in enumerate(('en', 'pt')):
            for c, theme in enumerate(('light', 'dark')):
                x, y = gap + c * (lw + gap), top + r * (lh + label + gap)
                match = find(group, 1280, 'normal', lang, theme)
                draw.text((x, y + 2), f'1280 · {lang.upper()} {theme} · normal text', fill=ink, font=font)
                if match:
                    with Image.open(match['file']) as image:
                        sheet.paste(image.convert('RGB'), (x, y + label))
        y = top + 2 * (lh + label + gap)
        for c, (lang, theme) in enumerate((('en', 'light'), ('pt', 'dark'))):
            x = gap + c * (lw + gap)
            match = find(group, 1024, 'normal', lang, theme)
            draw.text((x, y + 2), f'1024 × 768, the narrowest laptop layout · {lang.upper()} {theme}', fill=ink, font=font)
            if match:
                with Image.open(match['file']) as image:
                    sheet.paste(image.convert('RGB'), (x, y + label))
        sheet.save(out / f'{state}-laptop.webp', quality=74, method=6)
        print(out / f'{state}-laptop.webp')
