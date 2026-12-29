"""Export the isometric scenes to React components: one file per scene, colours as CSS classes, beetle and
report layers as separate groups so the page can animate them. Run: python3 export_web.py"""
import os
import re

import iso
import trust
from life import beetle

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../apps/web/src/components/art')


class Svg:
    """Stands in for engine.Doc: the scenes only ever call box() and path()."""

    def __init__(self, split=None):
        self.root, self.cur, self.split, self.size, self.org = [], None, split or {}, None, (0, 0)
        self.cur = self.root

    def box(self, parent, name, dir=None, w=0, h=0, x=0, y=0, **k):
        if self.size is None:
            self.size = (w, h)
            return 'root'
        g = {'cls': 'art-bug' if name == 'Beetle' else 'art-group', 'items': [], 'org': (x, y)}
        self.cur.append(g)
        return g

    def path(self, parent, pts, fill=None, stroke=None, sw=1.5, closed=False, name='', dashes=None, x=0, y=0, **k):
        if parent == 'root' and name in self.split:
            g = {'cls': 'art-layer ' + self.split[name], 'items': [], 'org': (0, 0)}
            self.root.append(g)
            self.cur = g['items']
        dx, dy = (0, 0) if parent == 'root' else parent['org']
        o, lift = [], True
        f = lambda v: ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v) < .05 else ('%.1f' % v).rstrip('0').rstrip('.')
        for p in pts:
            if p == 'M':
                lift = True
            elif p[0] == 'C':
                o.append('C' + ' '.join(f(v + (dx, dy)[i % 2]) for i, v in enumerate(p[1:])))
            else:
                o.append(('M' if lift else 'L') + f(p[0] + dx) + ' ' + f(p[1] + dy))
                lift = False
        it = dict(d=''.join(o) + ('Z' if closed else ''), fill=fill, stroke=stroke, sw=round(sw, 1), dash=dashes,
                  extra=' art-move' if name == 'Movement' else ' art-paper' if name.startswith('Paper') else ' art-antenna' if name == 'Antennae' else '')
        lst = self.cur if parent == 'root' else parent['items']
        last = lst[-1] if lst else None
        # neighbours with identical paint become one path; safe because nothing is drawn between them
        if last and 'd' in last and fill and not stroke and all(last[q] == it[q] for q in ('fill', 'stroke', 'extra')) and not it['extra']:
            last['d'] += it['d']
        else:
            lst.append(it)


def jsx(items, ind='      '):
    out = []
    for i in items:
        if 'items' in i:
            out += [ind + '<g className="%s">' % i['cls']] + jsx(i['items'], ind + '  ') + [ind + '</g>']
            continue
        c = ('f-' + i['fill'] if i['fill'] else 'f-none') + (' s-' + i['stroke'] if i['stroke'] else '') + i['extra']
        out.append(ind + '<path className="%s" d="%s"%s%s />' % (c, i['d'], ' strokeWidth={%s}' % i['sw'] if i['stroke'] else '',
                                                               ' strokeDasharray="%s"' % ' '.join(map(str, i['dash'])) if i['dash'] else ''))
    return out


LAYERS = {'Ground shade': 'art-l0', 'Server layer right': 'art-l1', 'Guide': 'art-guides', 'Key layer right': 'art-l2', 'Report layer right': 'art-l3'}
SCENES = [
    ('ReportLayers', lambda d: iso.stack(d, 0, 1.0), LAYERS), ('TrayEmpty', lambda d: iso.tray(d, 0), None),
    ('TrayFull', lambda d: iso.tray(d, 0, items=3), None), ('EmptyDrawer', lambda d: iso.drawers(d, 0), None),
    ('BrokenTrack', lambda d: iso.broken(d, 0), None), ('Unplugged', lambda d: iso.unplugged(d, 0), None),
    ('VerifiedFix', lambda d: iso.seated(d, 0), None), ('RetestFailed', lambda d: iso.returned(d, 0), None),
    ('Email', lambda d: iso.envelope(d, 0), None), ('EmailExpired', lambda d: iso.envelope(d, 0, old=True), None),
    ('Authenticator', lambda d: iso.phone(d, 0), None), ('AuthenticatorWrong', lambda d: iso.phone(d, 0, bad=True), None),
    ('RecoveryKey', lambda d: iso.key(d, 0), None), ('RecoveryKeyWrong', lambda d: iso.key(d, 0, wrong=True), None),
    ('DomainRecord', lambda d: iso.dns(d, 0), None), ('DomainWaiting', lambda d: iso.dns(d, 0, waiting=True), None),
    ('StorageOk', lambda d: iso.tank(d, 0, level=.62), None), ('StorageFull', lambda d: iso.tank(d, 0, level=1), None),
    ('SealOpen', lambda d: iso.sealed(d, 0, part=0), None), ('SealClosing', lambda d: iso.sealed(d, 0, part=1), None),
    ('SealDone', lambda d: iso.sealed(d, 0, part=2), None), ('Barrier', lambda d: iso.gate(d, 0), None),
    ('CommitChain', lambda d: iso.commits(d, 0), None), ('CommitMissing', lambda d: iso.commits(d, 0, missing=True), None),
    ('Expired', lambda d: iso.calendar(d, 0), None), ('KeyHolders', lambda d: iso.people(d, 0), None),
    ('AssetWeb', lambda d: iso.asset(d, 0, 'web'), None), ('AssetApi', lambda d: iso.asset(d, 0, 'api'), None),
    ('AssetMobile', lambda d: iso.asset(d, 0, 'mobile'), None), ('AssetDesktop', lambda d: iso.asset(d, 0, 'desktop'), None),
    ('Beetle', lambda d: trust.bug(d, 0, 1.0), None), ('BeetleCheer', lambda d: trust.bug(d, 0, 1.0, pose='cheer'), None),
]


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, draw, split in SCENES:
        d = Svg(split)
        draw(d)
        body = '\n'.join(jsx(d.root))
        src = ('// Generated by tools/design/studio-v7/export_web.py. Edit the scene there, not here.\n'
               'import { Scene, type SceneProps } from "./Scene";\n\n'
               'export function %s(props: SceneProps) {\n  return (\n    <Scene viewBox="0 0 %d %d" {...props}>\n%s\n    </Scene>\n  );\n}\n' % (name, *d.size, body))
        open(os.path.join(OUT, name + '.tsx'), 'w').write(src)
        print('%-20s %5.1f KB' % (name, len(src) / 1024))


if __name__ == '__main__':
    main()
