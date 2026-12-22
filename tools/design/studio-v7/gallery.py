"""Writes figma/studio-v7/index.html, an offline gallery of the exported screens."""
import html
import json
import os
from urllib.parse import quote

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../../figma/studio-v7')
led = json.load(open(os.path.join(HERE, 'ledger.json')))['screens']
pages, lost = {}, []
for s in led.values():
    folder = s['page'].replace(' ', '-').lower()
    f = '%s/%s.png' % (folder, s['title'].replace(':', '_').replace(',', '_').replace('\u2019', '_'))
    if not os.path.exists(os.path.join(OUT, 'screens', f)):
        lost.append(f)
    pages.setdefault(s['page'], []).append((s['title'], f, s['w']))
assert not lost, lost[:5]
nav, body = '', ''
from build import PAGES
for i, (p, items) in enumerate(sorted(pages.items(), key=lambda x: PAGES.index(x[0]))):
    nm = html.escape(p.lstrip('0123456789 '))
    nav += '<a href="#p%d">%s</a>' % (i, nm)
    cards = ''.join('<figure class="%s"><a href="screens/%s"><img loading="lazy" src="screens/%s" alt="%s"></a><figcaption>%s</figcaption></figure>' % (
        'phone' if w < 500 else '', quote(f), quote(f), html.escape(t), html.escape(t)) for t, f, w in items)
    body += '<section id="p%d"><h2>%s</h2><div class="grid">%s</div></section>' % (i, nm, cards)
open(os.path.join(OUT, 'index.html'), 'w').write('''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>BugBountyTracker, Studio v7</title><style>
:root{--canvas:#e4eded;--ink:#132a2c;--soft:#4a5f61;--deep:#0e3b39;--on:#eaf5f2;--line:#cfdedd}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:88px}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 Geist,system-ui,sans-serif}
header{padding:56px 32px 32px;max-width:1600px;margin:auto}h1{font-size:clamp(32px,5vw,52px);line-height:1.08;letter-spacing:-.03em;margin:0 0 12px}p{color:var(--soft);max-width:60ch;margin:0}
nav{position:sticky;top:12px;z-index:1;display:flex;overflow-x:auto;background:var(--deep);border-radius:16px;margin:0 32px;padding:6px 10px}
nav a{color:var(--on);text-decoration:none;white-space:nowrap;min-height:44px;padding:10px 14px;border-radius:10px;font-weight:500;font-size:15px}nav a:hover{background:#174c49}
a:focus-visible{outline:2px solid var(--deep);outline-offset:3px}nav a:focus-visible{outline-color:var(--on);outline-offset:-3px}
section{padding:56px 32px 0;max-width:1600px;margin:auto}section:last-of-type{padding-bottom:80px}h2{font-size:28px;letter-spacing:-.02em;margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%%,420px),1fr));gap:28px 24px}.grid:has(.phone){grid-template-columns:repeat(auto-fill,minmax(min(100%%,220px),1fr))}
figure{margin:0}figure a{display:block;aspect-ratio:1440/900;overflow:hidden;border-radius:12px;border:1px solid var(--line);background:#fff}.phone a{aspect-ratio:390/844}img{display:block;width:100%%}figcaption{padding-top:8px;font-size:15px;font-weight:500}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}@media(max-width:600px){header,section{padding-left:16px;padding-right:16px}nav{margin:0 16px}}
</style><header><h1>BugBountyTracker, Studio v7</h1><p>%d screens with their edge states. Select one to see it full size. The clickable version is the FigCraft file in this folder.</p></header><nav aria-label="Sections">%s</nav><main>%s</main></html>''' % (len(led), nav, body))
print(len(led), 'screens in the gallery')
