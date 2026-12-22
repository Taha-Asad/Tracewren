"""The beetle and small loose pieces that bring the illustrations to life. Drawn in screen space on an Iso scene."""


def _oval(cx, cy, rx, ry):
    k = .5523
    return [(cx - rx, cy), ('C', cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry), ('C', cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy),
            ('C', cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry), ('C', cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy)]


def beetle(q, x, y, z, s=1.0, face=1, pose='stand', tilt=0, shadow=True):
    """A small amber beetle standing at a point of the scene. pose: stand, look (up), sleep, push, cheer."""
    d, k = q.d, s * q.s
    px, py = q.p(x, y, z)
    f = d.box(q.f, 'Beetle', None, w=round(104 * k, 1), h=round(76 * k, 1), x=round(px - 52 * k, 2), y=round(py - 66 * k, 2), **({'rotation': tilt} if tilt else {}))

    def m(p):
        if p == 'M':
            return p
        o = ['C'] if p[0] == 'C' else []
        v = p[1:] if o else p
        return tuple(o + [round((52 + face * c) * k if i % 2 == 0 else (66 + c) * k, 2) for i, c in enumerate(v)])

    def shape(pts, fill=None, stroke=None, sw=2, closed=True, name='Shape'):
        d.path(f, [m(p) for p in pts], fill, stroke, max(.8, sw * k), closed, name)
    low = pose == 'sleep'
    if shadow:
        shape(_oval(0, 0, 32, 6), 'artRight', name='Beetle shadow')
    if not low:
        step = 3 if pose == 'push' else 0
        shape([(-17, -11), (-22 - step, 0), 'M', (-3, -10), (-5 + step, 1), 'M', (11, -10), (15 - step, 0)], None, 'artInk', 3.4, False, 'Legs')
    hy = 4 if low else -3 if pose in ('look', 'cheer') else 0
    a = {'sleep': [(24, -20), ('C', 32, -24, 38, -18, 41, -9), 'M', (19, -22), ('C', 24, -30, 32, -30, 36, -24)],
         'look': [(24, -26), ('C', 24, -40, 32, -46, 38, -48), 'M', (17, -27), ('C', 14, -42, 18, -50, 23, -55)],
         'cheer': [(24, -26), ('C', 28, -40, 38, -42, 44, -40), 'M', (17, -27), ('C', 12, -42, 8, -48, 2, -52)]}.get(
        pose, [(24, -23), ('C', 26, -36, 34, -39, 40, -37), 'M', (17, -24), ('C', 17, -38, 24, -44, 30, -45)])
    shape(a, None, 'artInk', 2.6, False, 'Antennae')
    for t in (a[1][-2:], a[4][-2:]):
        shape(_oval(t[0], t[1], 2.7, 2.7), 'bugTop', name='Antenna tip')
    shape(_oval(22, -14 + hy, 12, 11.5), 'artInk', name='Head')
    shape([(-30, -7), ('C', -31, -44, 14, -48, 19, -7), ('C', 6, -3, -18, -3, -30, -7)], 'bugTop', name='Shell')
    shape([(-30, -7), ('C', -30, -16, -29, -20, -27, -24), ('C', -16, -11, 6, -11, 18.6, -13), ('C', 19, -11, 19, -9, 19, -7), ('C', 6, -3, -18, -3, -30, -7)], 'bugSide', name='Shell shade')
    shape([(-19, -30), ('C', -14, -36, -7, -37, -3, -36.5)], None, 'bugLight', 3.4, False, 'Shine')
    shape([(4, -34.5), ('C', -1, -26, -3, -16, -2, -5)], None, 'artInk', 2, False, 'Wing line')
    for cx, cy, r in ((-16, -20, 4), (9, -21, 3.4), (-9, -11, 2.8)):
        shape(_oval(cx, cy, r, r * .9), 'artInk', name='Spot')
    if low:
        shape([(19, -10), ('C', 20, -7, 24, -7, 25, -10), 'M', (28, -10), ('C', 29, -8, 31, -8, 32, -11)], None, 'artTop', 1.8, False, 'Closed eyes')
    else:
        up = -2 if pose in ('look', 'cheer') else 0
        for cx, r in ((20.5, 4.4), (29.5, 3.8)):
            shape(_oval(cx, -16 + hy, r, r + .4), 'artTop', name='Eye')
            shape(_oval(cx + 1.3, -15.6 + hy + up, 1.9, 2.1), 'artInk', name='Pupil')
    return f


def confetti(q, pts, s=1.0):
    """Loose paper squares, turned at different angles. pts: (x, y, z, colour role)."""
    for i, (x, y, z, c) in enumerate(pts):
        a, b = q.p(x, y, z)
        r = (5 + i % 3 * 1.6) * q.s * s
        w = (.35, .8, .55, 1)[i % 4]
        q.d.path(q.f, [(a - r, b - r * w), (a + r * w, b - r), (a + r, b + r * w), (a - r * w, b + r)], c, None, closed=True, name='Paper %d' % i)


def swoosh(q, pts, color='artTealTop', sw=3):
    """Movement line in screen space around projected anchors: (x, y, z) start, control, end."""
    a, b, c = (q.p(*p) for p in pts)
    q.d.path(q.f, [a, ('C', a[0] + (b[0] - a[0]) * .66, a[1] + (b[1] - a[1]) * .66, c[0] + (b[0] - c[0]) * .66, c[1] + (b[1] - c[1]) * .66, *c)], None, color, max(1, sw * q.s), name='Movement')
