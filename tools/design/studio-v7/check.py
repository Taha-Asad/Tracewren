"""Checks on the authored file: clipping, text overflow, contrast in both modes, touch size, copy and coverage.
usage: check.py <file converted to .json>   (render.sh makes it)"""
import json
import os
import re
import sys
from collections import Counter

from engine import TOKENS, TYPE

HERE = os.path.dirname(os.path.abspath(__file__))
doc = json.load(open(sys.argv[1]))
led = json.load(open(os.path.join(HERE, 'ledger.json')))
nodes = doc['nodes']
nodes = {int(k): v for k, v in nodes.items()} if isinstance(nodes, dict) else {n['id']: n for n in nodes}

names = {}
for col in doc['variables'] if isinstance(doc['variables'], list) else doc['variables'].values():
    for v in (col if isinstance(col, list) else col.values() if isinstance(col, dict) else []):
        if isinstance(v, dict) and v.get('name') in TOKENS:
            names['VariableID:%s' % str(v.get('id')).split(':')[-1]] = v['name']


def lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in c]
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]


def ratio(a, b):
    a, b = sorted((lum(a), lum(b)), reverse=True)
    return (a + .05) / (b + .05)


def role(n):
    return names.get((n.get('bound') or {}).get('fill'))


issues, pairs, texts = [], Counter(), 0
for key, sc in led['screens'].items():
    root = nodes[sc['id']]
    W, H = root['width'], root['height']
    stack = [(sc['id'], 0, 0, role(root) or 'canvas', None)]
    while stack:
        i, x, y, bg, parent = stack.pop()
        n = nodes[i]
        w, h = n.get('width', 0), n.get('height', 0)
        if parent and n['type'] == 'text':
            texts += 1
            if x < -1 or y < -1 or x + w > W + 1 or y + h > H + 1:
                # below the fold of a fixed 900 px viewport is normal scroll, sideways is not
                if 'Product window' not in parent[2] and '/Lane' not in parent[2] and (x < -1 or x + w > W + 1 or y < -1 or root['height'] not in (900, 844)):
                    issues.append((key, 'text leaves the screen', n['name'], round(x), round(y)))
            elif w > parent[0] + 1.5 and nodes[parent[3]].get('layout'):
                issues.append((key, 'text wider than its box', n['name'], round(w), round(parent[0])))
            r = role(n)
            if r and '/Read side' not in parent[2]:
                pairs[r, bg] += 1
        elif parent and n['name'].startswith('Illustration') and 'Product' not in parent[2]:
            if x < -4 or x + w > W + 4 or y + h > H + 60:
                issues.append((key, 'illustration leaves the screen', n['name'], round(x + w), round(y + h)))
        if n['type'] in ('frame', 'component', 'instance'):
            bg = role(n) or bg
        if parent and n.get('layout') and 'vertical' not in json.dumps({q: v for q, v in n.items() if q not in ('layout', 'children', 'name')}):
            for c in n.get('children') or []:  # content squeezed out of a box that did not grow
                m, cl = nodes[c], nodes[c].get('child_layout') or {}
                low_edge = (m.get('transform') or [0] * 6)[5] + m.get('height', 0)
                if not cl.get('absolute') and m.get('visible', True) and low_edge > h + 3 and m['type'] != 'vector' and 'Dialog' not in parent[2]:
                    issues.append((key, 'content taller than its box', n['name'], round(low_edge), round(h)))
                    break
        for c in n.get('children') or []:
            t = nodes[c].get('transform') or [1, 0, 0, 1, 0, 0]
            stack.append((c, x + t[4], y + t[5], bg, (w, h, (parent[2] if parent else '') + '/' + n['name'], i)))

low = {}
for (fg, bg), k in pairs.items():
    for m, mode in enumerate(('light', 'dark')):
        q = ratio(TOKENS[fg][m], TOKENS[bg][m])
        if q < 4.5:
            low[fg, bg, mode] = (round(q, 2), k)

small = Counter()
CONTROL = re.compile(r'Button / |Tab / |Option / |Switch target|Copy$|Close$|Download$|Profile$|More$|Remove$')
for i, n in nodes.items():  # every control, linked to a screen or not
    if n['type'] in ('frame', 'instance') and CONTROL.match(n['name']) and min(n.get('height', 44), n.get('width', 44)) < 43.5:
        small['unlinked ' + n['name'].split(' / ')[0], round(n['height'])] += 1
for node, dest, motion, trig in led['links']:
    n = nodes[node]
    if trig == 'onClick' and (n['height'] < 43.5 or n['width'] < 43.5):
        small[n['name'].split(' / ')[0], round(n['height'])] += 1

copy = [(s, st) for _, s, st, _ in led['texts'] if re.search('[\u2013\u2014\u2190-\u21ff\u2600-\u27bf]', s)]
reach, todo = set(), ['Start', 'LandingIntro', 'QueueLocked', 'Register', 'MLanding']
owner = {}
for key, sc in led['screens'].items():
    todo2 = [sc['id']]
    while todo2:
        i = todo2.pop()
        owner[i] = key
        todo2 += nodes[i].get('children') or []
out = {}
for node, dest, *_ in led['links']:
    out.setdefault(owner[node], set()).add(dest)
while todo:
    k = todo.pop()
    if k not in reach:
        reach.add(k)
        todo += out.get(k, ())

print(len(led['screens']), 'screens,', texts, 'text layers,', len(led['links']), 'links,', len(names), 'of', len(TOKENS), 'colours resolved')
print('LAYOUT', len(issues), *issues[:40], sep='\n  ')
print('CONTRAST under 4.5', low or 'none')
print('SMALL TARGETS', dict(small) or 'none')
print('COPY dashes or symbol icons', copy or 'none')
stuck = [k for k, v in led['screens'].items() if nodes[v['id']]['height'] > (844 if v['w'] == 390 else 900) and 'vertical' not in json.dumps({a: b for a, b in nodes[v['id']].items() if a != 'layout'})]
print('TALL SCREENS THAT CANNOT SCROLL', stuck or 'none')
print('NOT REACHABLE by clicking', sorted(set(led['screens']) - reach) or 'none')
