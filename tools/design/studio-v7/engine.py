"""Studio v7 authoring engine: tokens, type styles and a small layout DSL that emits FigCraft commands.

Every colour is a variable with a Light and a Dark value. Binds and text styles are batched per role at the
end, so the command file stays small. Node ids are sequential, which FigCraft guarantees for a fresh file.
"""
import json
from collections import defaultdict

TOKENS = {  # role: (light, dark)
    'canvas': ('#E4EDED', '#0A1617'), 'sheet': ('#F8FBFB', '#0F2021'), 'white': ('#FFFFFF', '#152B2C'),
    'tint': ('#EEF5F5', '#122627'), 'tint2': ('#DCEAEA', '#1D393A'),
    'line': ('#CFDEDD', '#274546'), 'lineStrong': ('#7F9F9C', '#5E8A86'),
    'ink': ('#132A2C', '#E8F3F1'), 'inkSoft': ('#4A5F61', '#A8C2BF'), 'teal': ('#18605D', '#84CDC3'),
    'action': ('#0E3B39', '#9AD8CF'), 'onAction': ('#FFFFFF', '#07201F'),
    'accent': ('#4A9D93', '#4A9D93'), 'accentSoft': ('#A1CEC5', '#2F625D'),
    'deep': ('#0E3B39', '#0E3331'), 'deep2': ('#174C49', '#174643'), 'lineDeep': ('#2F625E', '#2F5B58'),
    'onDeep': ('#EAF5F2', '#EAF5F2'), 'onDeepSoft': ('#A9CBC5', '#A9CBC5'),
    'ember': ('#A8402C', '#F2A08C'), 'emberSoft': ('#F8E9E4', '#3B221D'), 'emberFill': ('#C9583F', '#D9694F'),
    'honey': ('#83530B', '#E9BC69'), 'honeySoft': ('#FAF1DF', '#352A15'),
    # illustration faces: lit from the upper left
    'artTop': ('#FFFFFF', '#E3F0ED'), 'artLeft': ('#C9DEDC', '#9FC2BE'), 'artRight': ('#A9C9C6', '#7FA9A5'),
    'artTealTop': ('#6DB5AB', '#6DB5AB'), 'artTealLeft': ('#3F8C83', '#3F8C83'), 'artTealRight': ('#2A6F69', '#2A6F69'),
    'artDeepTop': ('#1D5B57', '#2B7470'), 'artDeepLeft': ('#13433F', '#1D5753'), 'artDeepRight': ('#0B302E', '#134441'),
    'bugTop': ('#F2AE4E', '#F2B45C'), 'bugSide': ('#DB8430', '#D98A3A'), 'bugLight': ('#FBD79B', '#FBD79B'),
    'artInk': ('#0E3B39', '#0B2A29'), 'artShade': ('#D3E2E1', '#0D1D1E'), 'scrim': ('#0A2322', '#020808'),
}
SANS, MONO = 'Geist', 'Geist Mono'
TYPE = {  # name: (size, line, weight, tracking, family)
    'hero': (76, 78, 'SemiBold', '-3.6%', SANS), 'h1': (52, 57, 'SemiBold', '-3%', SANS),
    'h2': (40, 46, 'SemiBold', '-2.6%', SANS), 'h3': (28, 35, 'SemiBold', '-1.8%', SANS),
    'h4': (20, 28, 'SemiBold', '-1%', SANS), 'lead': (19, 30, 'Regular', '-0.4%', SANS),
    'body': (16, 26, 'Regular', '0%', SANS), 'bodyM': (16, 26, 'Medium', '0%', SANS),
    'ui': (15, 22, 'Regular', '0%', SANS), 'uiM': (15, 22, 'Medium', '0%', SANS), 'uiB': (15, 22, 'SemiBold', '0%', SANS),
    'sm': (14, 20, 'Regular', '0%', SANS), 'smM': (14, 20, 'Medium', '0%', SANS),
    'cap': (13, 18, 'Regular', '0%', SANS), 'capM': (13, 18, 'Medium', '0%', SANS),
    'mono': (13, 21, 'Regular', '0%', MONO), 'monoM': (13, 21, 'Medium', '0%', MONO), 'code': (19, 28, 'Medium', '0%', MONO),
    'figure': (64, 66, 'Medium', '-4%', SANS),
}
EASE = {'out': (.16, 1, .3, 1), 'inout': (.65, 0, .35, 1), 'std': (.2, 0, 0, 1)}
MOTION = {  # name: (transition, direction, ms, ease) -- documented on the Motion page
    'page': ('smartAnimate', None, 420, 'out'), 'carry': ('smartAnimate', None, 520, 'out'),
    'state': ('dissolve', None, 160, 'std'), 'drawer': ('moveIn', 'left', 280, 'out'),
    'drawerOut': ('moveOut', 'right', 200, 'std'), 'dialog': ('dissolve', None, 180, 'out'),
    'step': ('push', 'left', 320, 'out'), 'back': ('push', 'right', 320, 'out'),
    'seal': ('smartAnimate', None, 700, 'inout'), 'assemble': ('smartAnimate', None, 1100, 'out'),
    'swipe': ('smartAnimate', None, 240, 'out'), 'close': ('smartAnimate', None, 300, 'std'), 'menu': ('dissolve', None, 140, 'out'),
    'mobile': ('slideIn', 'left', 300, 'out'),
}


class Doc:
    def __init__(self):
        self.cmd, self.n = [], 1
        self.binds, self.styles = defaultdict(list), defaultdict(list)
        self.screens, self.links, self.kids, self.parent = {}, [], defaultdict(list), {}
        self.comps, self.pages, self.texts = {}, {}, []

    def do(self, _c, **p):
        self.cmd.append({'command': _c, 'params': p})

    def page(self, name):
        if not self.pages:
            i = 1
            self.do('page.rename', id=1, name=name)
        else:
            self.n += 1
            i = self.n
            self.do('page.add', name=name)
        self.pages[name] = i
        self.do('page.setBackground', id=i, color='#D3DFDE')
        return i

    def tokens(self):
        self.do('variable.createCollection', name='Frost', modes=['Light', 'Dark'])
        for k, (a, b) in TOKENS.items():
            self.do('variable.create', collection='Frost', name=k, type='color', values={'Light': a, 'Dark': b})

    def node(self, kind, parent, name, x=0, y=0, w=None, h=None, text=None, path=None, fill=None, stroke=None, **props):
        self.n += 1
        i = self.n
        if fill:
            props['fill'] = TOKENS[fill][0]
            self.binds['fill', fill].append(i)
        elif kind in ('frame', 'vector', 'rectangle'):
            props['fills'] = []
        if stroke:
            props['stroke'] = TOKENS[stroke][0]
            self.binds['stroke', stroke].append(i)
        p = dict(type=kind, parent=parent, name=name, x=x, y=y, props=props, select=False)
        for k, v in (('width', w), ('height', h), ('text', text), ('path', path)):
            if v is not None:
                p[k] = v
        self.do('node.create', **p)
        self.kids[parent].append(i)
        self.parent[i] = parent
        return i

    def set(self, i, **props):
        self.do('node.set', ids=[i], **props)
        return i

    def box(self, parent, name='Group', dir='v', gap=0, pad=0, bg=None, w='fill', h='hug', r=0, line=None, sides=None,
            align=None, just=None, x=0, y=0, clip=False, shadow=None, lw=1, **props):
        """Auto-layout frame. w/h: number, 'fill' or 'hug'. dir None gives a free canvas."""
        pr = dict(clip=clip, **props)
        if dir:
            pr.update(layout={'v': 'vertical', 'h': 'horizontal'}[dir], gap=gap, padding=pad)
            if align:
                pr['crossAlign'] = align
            if just:
                pr['mainAlign'] = {'between': 'spaceBetween'}.get(just, just)
        if r:
            pr['cornerRadius'] = r
        if line:
            pr.update(strokeWeight=lw, strokeAlign='inside')
            if sides:
                pr['strokeSides'] = sides
        if shadow:
            pr['effects'] = [{'type': 'dropShadow', 'color': '#0E3B39' + shadow[2], 'offset': [0, shadow[0]], 'radius': shadow[1]}]
        for k, v in (('sizingH', w), ('sizingV', h)):
            if isinstance(v, str):
                pr[k] = v
        i = self.node('frame', parent, name, x, y, w if not isinstance(w, str) else 10, h if not isinstance(h, str) else 10,
                      fill=bg, stroke=line, **pr)
        if dir is None:
            self.set(i, layout=None)
        return i

    def row(self, parent, name='Row', **k):
        k.setdefault('align', 'center')
        return self.box(parent, name, 'h', **k)

    def t(self, parent, s, style='ui', color='ink', w=None, align=None, name=None, x=0, y=0, **props):
        size, lh, wt, tr, fam = TYPE[style]
        if align:
            props['textAlign'] = align
        if w == 'fill':
            props.update(sizingH='fill', textAutoResize='height')
        elif w:
            props['textAutoResize'] = 'height'
        else:
            props['textAutoResize'] = 'widthAndHeight'
        i = self.node('text', parent, name or s[:48].replace('\n', ' '), x, y, w if isinstance(w, (int, float)) else None, None,
                      text=s, fill=color, fontFamily=fam, fontStyle=wt, fontSize=size, lineHeight=lh, letterSpacing=tr, **props)
        self.styles[style].append(i)
        self.texts.append((i, s, style, color))
        return i

    def rect(self, parent, x, y, w, h, fill, r=0, name='Shape', **k):
        return self.node('rectangle', parent, name, x, y, w, h, fill=fill, **({'cornerRadius': r} if r else {}), **k)

    def path(self, parent, pts, fill=None, stroke=None, sw=1.5, closed=False, name='Line', dashes=None, x=0, y=0, **k):
        """pts: list of (x, y) or ('C', x1, y1, x2, y2, x, y) or 'M' to lift the pen. Normalised to its own bounds."""
        xs, ys = [], []
        for p in pts:
            if p == 'M':
                continue
            q = p[1:] if p[0] == 'C' else p
            xs += q[0::2]
            ys += q[1::2]
        x0, y0 = min(xs), min(ys)
        out, lift = [], True
        for p in pts:
            if p == 'M':
                lift = True
            elif p[0] == 'C':
                out.append('C ' + ' '.join('%.2f' % (v - (x0, y0)[j % 2]) for j, v in enumerate(p[1:])))
            else:
                out.append('%s %.2f %.2f' % ('M' if lift else 'L', p[0] - x0, p[1] - y0))
                lift = False
        pr = dict(k)
        if stroke:
            pr.update(strokeWeight=sw, strokeCap='round', strokeJoin='round')
            if dashes:
                pr['dashes'] = dashes
        return self.node('vector', parent, name, round(x + x0, 2), round(y + y0, 2), max(round(max(xs) - x0, 2), .01),
                         max(round(max(ys) - y0, 2), .01), path=' '.join(out) + (' Z' if closed else ''), fill=fill, stroke=stroke, **pr)

    # -- screens and prototype -------------------------------------------------------------------------------
    def screen(self, page, key, title, x, y, w=1440, h=900, bg='canvas', fixed=False, **k):
        i = self.box(page, title, 'v', w=w, h=h if fixed else 'hug', bg=bg, x=x, y=y, clip=True, **k)
        if not fixed:
            self.set(i, minHeight=h, overflow='vertical')
        assert key not in self.screens, key
        self.screens[key] = dict(id=i, title=title, page=page, w=w)
        return i

    def go(self, node, dest, motion='page', trigger='onClick', ms=None):
        self.links.append((node, dest, motion, trigger, ms))
        return node

    def auto(self, key, dest, ms, motion='seal'):
        self.go(self.screens[key]['id'], dest, motion, 'afterDelay', ms)

    # -- components ------------------------------------------------------------------------------------------
    def size_of(self, i):
        return 1 + sum(self.size_of(k) for k in self.kids[i])

    def use(self, key, build, parent, props=None, **over):
        """Instance of a lazily built main component. build(doc, page) -> (root, {prop: text node})."""
        if key not in self.comps:
            before = {k: len(v) for k, v in self.binds.items()}
            root, named = build(self, self.pages['Components'])
            for k, v in list(self.binds.items()):  # bind mains before their instances exist
                new = v[before.get(k, 0):]
                if new:
                    self.do('variable.bind', ids=new, field=k[0], variable=k[1])
                    self.binds[k] = v[:before.get(k, 0)]
            self.do('component.create', ids=[root])
            for nm, (node, default) in named.items():
                self.do('component.addProperty', id=root, name=nm, type='text', default=default, layer=node)
            self.comps[key] = (root, self.size_of(root))
        root, count = self.comps[key]
        self.do('instance.create', component=root, parent=parent)
        i = self.n + 1
        self.n += count
        self.kids[parent].append(i)
        self.parent[i] = parent
        if props:
            self.do('instance.setProperties', ids=[i], properties=props)
        if over:
            self.set(i, **over)
        return i

    def finish(self, flows):
        for (field, role), ids in self.binds.items():
            if ids:
                self.do('variable.bind', ids=ids, field=field, variable=role)
        for name, ids in self.styles.items():
            self.do('style.create', type='text', name='Frost/' + name, **{'from': ids[0]})
            self.do('style.apply', ids=ids, style='Frost/' + name)
        missing = sorted({d for _, d, *_ in self.links if d not in self.screens})
        assert not missing, missing
        for node, dest, motion, trig, ms in self.links:
            tr, direction, dur, ease = MOTION[motion]
            x1, y1, x2, y2 = EASE[ease]
            self.do('proto.interaction.add', id=node, trigger={'type': trig, **({'ms': ms} if ms else {})},
                    action={'type': 'navigate', 'dest': self.screens[dest]['id']},
                    transition={'type': tr, **({'direction': direction} if direction else {})}, durationMs=dur,
                    easing={'customBezier': dict(x1=x1, y1=y1, x2=x2, y2=y2)})
        for key, name in flows:
            self.do('proto.flow.add', start=self.screens[key]['id'], name=name)
        self.do('page.select', id=1)
        return self.cmd

    def dump(self, path):
        with open(path, 'w') as f:
            json.dump(self.cmd, f, separators=(',', ':'))
