"""Isometric illustration kit. Exact projected geometry (30 degree isometric), three-tone faces lit from the
upper left, one accent per scene. Everything stays an editable vector bound to colour variables."""
import math

from life import beetle, confetti, swoosh

K = math.cos(math.radians(30))
TONES = {'light': ('artTop', 'artLeft', 'artRight'), 'teal': ('artTealTop', 'artTealLeft', 'artTealRight'),
         'deep': ('artDeepTop', 'artDeepLeft', 'artDeepRight'), 'ember': ('emberFill', 'ember', 'ember')}


class Iso:
    def __init__(self, d, parent, name, w, h, ox, oy, s=1.0, x=0, y=0, fit=None, ground='artShade', **k):
        s = min(s, fit / w) if fit else s
        self.ground = ground
        self.d, self.s, self.ox, self.oy = d, s, ox, oy
        self.f = d.box(parent, 'Illustration / ' + name, None, w=round(w * s), h=round(h * s), x=x, y=y, **k)

    def p(self, x, y, z=0):
        return ((self.ox + (x - y) * K) * self.s, (self.oy + (x + y) * .5 - z) * self.s)

    def poly(self, pts, fill=None, stroke=None, sw=1.5, closed=True, name='Face', dashes=None, **k):
        return self.d.path(self.f, [p if p == 'M' else self.p(*p) for p in pts], fill, stroke,
                           max(1, sw * self.s), closed, name, dashes, **k)

    def plate(self, x, y, z, w, d, h, r=0, tone='light', name='Plate', edge=True):
        """Rounded slab with its base at z. r = w/2 = d/2 makes a cylinder."""
        top, left, right = TONES[tone]
        n = 1 if r == 0 else max(3, int(r / 4))

        def arc(cx, cy, a, b):
            return [(cx + r * math.cos(math.radians(a + (b - a) * i / n)), cy + r * math.sin(math.radians(a + (b - a) * i / n)))
                    for i in range(n + 1)]
        x1, y1 = x + w, y + d
        rc = arc(x1 - r, y + r, -45, 0) + arc(x1 - r, y1 - r, 0, 45)
        lc = arc(x1 - r, y1 - r, 45, 90) + arc(x + r, y1 - r, 90, 135)
        for chain, tn, nm in ((rc, right, 'right'), (lc, left, 'left')):
            self.poly([(a, b, z + h) for a, b in chain] + [(a, b, z) for a, b in reversed(chain)], tn, name=name + ' ' + nm)
        ring = arc(x1 - r, y1 - r, 0, 90) + arc(x + r, y1 - r, 90, 180) + arc(x + r, y + r, 180, 270) + arc(x1 - r, y + r, 270, 360)
        self.poly([(a, b, z + h) for a, b in ring], top, name=name + ' top')

    def shade(self, x, y, w, d, r=0, z=0, name='Ground shade'):
        self.rtop(x, y, z, w, d, self.ground, r, name)

    def rtop(self, x, y, z, w, d, fill, r=0, name='Mark', stroke=None):
        """Rounded rectangle lying on a horizontal plane."""
        n = 1 if r == 0 else 5
        pts = []
        for cx, cy, a in ((x + w - r, y + d - r, 0), (x + r, y + d - r, 90), (x + r, y + r, 180), (x + w - r, y + r, 270)):
            pts += [(cx + r * math.cos(math.radians(a + 90 * i / n)), cy + r * math.sin(math.radians(a + 90 * i / n)), z) for i in range(n + 1)]
        self.poly(pts, fill, stroke, name=name)

    def rleft(self, x, y, z, w, h, fill, name='Mark'):
        """Rectangle on the left-facing vertical plane (constant y)."""
        self.poly([(x, y, z), (x + w, y, z), (x + w, y, z + h), (x, y, z + h)], fill, name=name)

    def rright(self, x, y, z, w, h, fill, name='Mark'):
        """Rectangle on the right-facing vertical plane (constant x); w runs along y."""
        self.poly([(x, y, z), (x, y + w, z), (x, y + w, z + h), (x, y, z + h)], fill, name=name)

    def lines(self, x, y, z, widths, step=16, t=6, fill='artLeft', along='x', name='Text line'):
        for i, w in enumerate(widths):
            if along == 'x':
                self.rtop(x, y + i * step, z, w, t, fill, 0, name)
            else:
                self.rtop(x + i * step, y, z, t, w, fill, 0, name)

    def tick(self, x, y, z, s=1.0, color='artTop', sw=5):
        # drawn in screen space, then mapped back to the plane so it always faces the viewer
        pts = [(u * s / (2 * K) + v * s, v * s - u * s / (2 * K)) for u, v in ((-15, 0), (-4, 8), (17, -9))]
        self.poly([(x + a, y + b, z) for a, b in pts], None, color, sw, False, 'Tick')

    def keyhole(self, x, y, z, r=8, color='artInk'):
        """Keyhole on a flat top, upright for the viewer: down the screen is the +x +y diagonal."""
        self.rtop(x - r, y - r, z, 2 * r, 2 * r, color, r, 'Keyhole')
        a, b = r * .34, r * 1.7
        self.poly([(x + a, y - a, z), (x + b + a * 1.5, y + b - a * 1.5, z), (x + b - a * 1.5, y + b + a * 1.5, z), (x - a, y + a, z)], color, name='Keyhole slot')

    def arrowhead(self, x, y, z, ux, uy, color, sw=4, s=13):
        """Head for a line that ends at (x, y) going along (ux, uy), even on both sides as seen on screen."""
        (a, b), (c, e) = self.p(x, y, z), self.p(x - ux, y - uy, z)
        n = math.hypot(c - a, e - b)
        c, e = (c - a) / n * s * self.s, (e - b) / n * s * self.s
        t = math.radians(38)
        w = [(a + c * math.cos(k) - e * math.sin(k), b + c * math.sin(k) + e * math.cos(k)) for k in (t, -t)]
        self.d.path(self.f, [w[0], (a, b), w[1]], None, color, sw * self.s, name='Arrow')

    def line(self, pts, color='artInk', sw=2.5, dashes=None, name='Path'):
        self.poly(pts, None, color, sw, False, name, dashes)


# -- scenes ------------------------------------------------------------------------------------------------------
def stack(d, parent, s=1.0, gap=138, x=0, y=0, name='What each side can read', **k):
    """Hero: one report as three layers. Top: the readable report. Middle: the lock. Bottom: ciphertext."""
    q = Iso(d, parent, name, 620, 720, 310, 372, s, x, y, **k)
    W, D = 300, 300
    z0, z1, z2 = 0, gap, gap * 2.43  # the top sheet floats high enough to leave the lock in view
    q.shade(-14, -14, W + 44, D + 44, 34, -26)
    q.plate(0, 0, z0, W, D, 22, 26, 'deep', 'Server layer')
    for r in range(11):  # ciphertext rows
        xx = 26
        for c, w in enumerate(((r * 37 + 11) % 41 + 22, (r * 23 + 5) % 37 + 34, (r * 53 + 19) % 47 + 18, (r * 31 + 7) % 29 + 26)):
            if xx + w > W - 26:
                break
            q.rtop(xx, 28 + r * 23, z0 + 22, w, 8, 'artTealLeft' if (r + c) % 3 else 'artTealTop', 0, 'Ciphertext')
            xx += w + 9
    for a, b in ((8, 292), (292, 8), (292, 292)):
        q.line([(a, b, z0 + 22), (a, b, z2)], 'accent', 1.5, [3, 6], 'Guide')
    q.plate(30, 30, z1, W - 60, D - 60, 16, 24, 'teal', 'Key layer')
    q.plate(150, 150, z1 + 16, 96, 96, 34, 16, 'light', 'Lock body')
    q.keyhole(192, 192, z1 + 50, 14)
    q.lines(52, 60, z1 + 16, (90, 64), 20, 7, 'artTealRight')
    q.plate(0, 0, z2, W, D, 14, 26, 'light', 'Report layer')
    q.rtop(30, 30, z2 + 14, 132, 15, 'artInk', 0, 'Report title')
    q.lines(30, 64, z2 + 14, (226, 204, 236, 176), 21, 8, 'artRight')
    q.rtop(30, 160, z2 + 14, 240, 62, 'artLeft', 8, 'Evidence')
    q.lines(44, 173, z2 + 14, (120, 168), 20, 7, 'artTealRight')
    q.rtop(30, 242, z2 + 14, 104, 30, 'artTealRight', 8, 'Status')
    q.tick(50, 257, z2 + 14, .55, sw=3)
    q.rtop(72, 253, z2 + 14, 48, 7, 'artTop', 0, 'Status label')
    if gap > 100:  # the beetle hops from the ground onto the finished report
        beetle(q, 226, 250, z2 + 14, 1.05, 1, 'cheer')
    else:
        beetle(q, -30, 262, -26, 1.05, 1, 'look')
    return q.f


def tray(d, parent, s=1.0, items=0, pose='sleep', **k):
    """Inbox tray: empty, or holding sealed reports."""
    q = Iso(d, parent, 'Inbox tray', 360, 280, 180, 84, s, **k)
    q.shade(-8, -8, 206, 206, 20, -14)
    q.plate(0, 0, 0, 190, 190, 12, 14, 'deep', 'Tray base')
    q.plate(0, 0, 12, 190, 12, 40, 5, 'teal', 'Back wall')
    q.plate(0, 0, 12, 12, 190, 40, 5, 'teal', 'Side wall')
    for i in range(items):
        q.plate(30, 30, 14 + i * 16, 138, 138, 10, 10, 'light', 'Report %d' % (i + 1))
    if items:
        z = 14 + (items - 1) * 16 + 10
        q.lines(48, 50, z, (76, 98, 60), 20, 7, 'artRight')
        q.plate(112, 112, z, 38, 38, 8, 8, 'teal', 'Seal')
    if not items:
        beetle(q, 104, 100, 12, 1.15, 1, pose)
    q.plate(178, 0, 12, 12, 190, 16, 5, 'teal', 'Front lip')
    q.plate(0, 178, 12, 190, 12, 16, 5, 'teal', 'Front lip')
    return q.f


def drawers(d, parent, s=1.0, **k):
    """A cabinet with one drawer pulled out and nothing in it: no matches."""
    q = Iso(d, parent, 'Empty drawer', 380, 340, 160, 170, s, **k)
    q.shade(-8, -8, 250, 166, 18, -4)
    q.plate(0, 0, 0, 150, 150, 156, 12, 'light', 'Cabinet')
    for i in range(3):
        z = 12 + i * 48
        if i != 1:
            q.rright(150, 14, z, 122, 38, 'artLeft', 'Drawer face')
            q.rright(150.5, 58, z + 16, 34, 7, 'artInk', 'Handle')
    q.rright(150, 14, 60, 122, 38, 'artDeepRight', 'Opening')
    q.plate(150, 16, 62, 84, 118, 6, 0, 'deep', 'Drawer floor')
    q.plate(150, 16, 68, 84, 7, 24, 0, 'teal', 'Drawer side')
    beetle(q, 196, 84, 72, .95, 1, 'look', shadow=False)
    q.plate(228, 16, 62, 10, 118, 32, 2, 'teal', 'Drawer front')
    q.rright(238.5, 58, 74, 34, 7, 'artTop', 'Handle')
    q.plate(150, 127, 62, 80, 7, 30, 0, 'teal', 'Drawer side')
    return q.f


def broken(d, parent, s=1.0, back=False, **k):
    """The track stops at a gap: page not found."""
    q = Iso(d, parent, 'The track stops', 610, 380, 250, 110, s, **k)
    q.shade(-8, -8, 196, 176, 18, -16)
    q.shade(232, -8, 176, 176, 18, -16)
    q.plate(0, 0, 0, 180, 160, 26, 16, 'light', 'Near plate')
    q.plate(240, 0, -20, 160, 160, 26, 16, 'light', 'Far plate')
    q.line([(24, 80, 26), (180, 80, 26)], 'artInk', 5, name='Track')
    q.line([(184, 80, 26), (240, 80, 6)], 'accent', 3, [4, 8], 'Gap')
    q.line([(262, 80, 6), (316, 80, 6)], 'artRight', 5, name='Track beyond')
    q.plate(18, 60, 26, 40, 40, 16, 8, 'teal', 'Station')
    q.plate(76, 60, 26, 40, 40, 16, 8, 'teal', 'Station')
    q.plate(320, 60, 6, 40, 40, 16, 8, 'light', 'Station')
    beetle(q, 112 if back else 158, 134 if back else 124, 26, 1.1, 1, 'look' if back else 'stand')
    return q.f


def unplugged(d, parent, s=1.0, **k):
    """Two blocks with the cable out: the server cannot be reached."""
    q = Iso(d, parent, 'Unplugged', 540, 360, 210, 100, s, **k)
    q.shade(-8, -8, 156, 156, 18, -4)
    q.shade(262, 32, 146, 146, 18, -4)
    q.plate(0, 0, 0, 140, 140, 60, 16, 'deep', 'Server')
    for i in range(3):
        q.rright(140, 24, 12 + i * 15, 60, 6, 'artTealTop', 'Vent')
    q.rtop(28, 28, 60, 28, 28, 'ember', 6, 'Fault light')
    q.plate(270, 40, 0, 130, 130, 22, 16, 'light', 'Device')
    q.lines(292, 66, 22, (84, 62, 74), 22, 8, 'artRight')
    q.line([(140, 100, 26), (176, 100, 6), (196, 100, 4)], 'artInk', 5, name='Cable')
    q.plate(194, 88, 0, 22, 24, 14, 5, 'teal', 'Plug')
    q.line([(216, 95, 8), (226, 95, 8), 'M', (216, 105, 8), (226, 105, 8)], 'artInk', 3.5, name='Pins')
    q.plate(252, 88, 0, 18, 28, 16, 4, 'teal', 'Socket')
    beetle(q, 214, 152, 0, 1.0, -1, 'push')
    for a in ((-8, -16, -4, -26), (4, -15, 6, -27), (14, -10, 22, -18)):
        c, e = q.p(238, 101, 14)
        d.path(q.f, [(c + a[0] * s, e + a[1] * s), (c + a[2] * s, e + a[3] * s)], None, 'bugTop', 3 * s, name='Spark')
    return q.f


def seated(d, parent, s=1.0, lift=0, **k):
    """The last block sits in its slot: retest passed."""
    q = Iso(d, parent, 'Verified fix', 460, 360, 230, 110, s, **k)
    q.shade(-10, -10, 236, 236, 24, -8)
    q.plate(0, 0, 0, 216, 216, 34, 22, 'light', 'Base')
    q.rtop(52, 52, 34, 112, 112, 'artInk', 18, 'Slot')
    q.plate(58, 58, 30 + lift, 100, 100, 44, 16, 'teal', 'Fix')
    q.tick(108, 110, 74 + lift, 2.1, sw=8)
    q.line([(-90, 108, 6), (0, 108, 6)], 'accent', 4, name='Track in')
    q.lines(20, 184, 34, (70,), 1, 7, 'artRight')
    confetti(q, [(40, 20, 118, 'bugTop'), (150, 6, 132, 'artTealTop'), (196, 70, 122, 'artTealRight'), (24, 96, 128, 'artTealTop'), (228, 40, 84, 'bugTop'), (90, 0, 150, 'artTealRight'), (6, 60, 92, 'bugSide')])
    beetle(q, 186, 186, 34, 1.05, -1, 'cheer')
    return q.f


def returned(d, parent, s=1.0, **k):
    """The block does not fit and the track turns back."""
    q = Iso(d, parent, 'Retest failed', 500, 360, 240, 130, s, **k)
    q.shade(-10, -10, 236, 216, 24, -8)
    q.plate(0, 0, 0, 216, 196, 30, 22, 'light', 'Base')
    q.rtop(92, 36, 30, 96, 96, 'artInk', 16, 'Slot')
    q.plate(76, 58, 42, 92, 92, 40, 14, 'ember', 'Fix')
    q.line([(103, 104, 82), (141, 104, 82), 'M', (122, 85, 82), (122, 123, 82)], 'artTop', 7, name='Cross')
    q.line([(150, 196, 14), (150, 262, 0), (40, 262, 0), (40, 206, 0)], 'emberFill', 4, name='Track back')
    q.arrowhead(40, 206, 0, 0, -1, 'emberFill')
    beetle(q, 40, 170, 30, 1.0, 1, 'push')
    swoosh(q, [(66, 40, 96), (46, 60, 112), (70, 92, 108)], 'emberFill')
    return q.f


def envelope(d, parent, s=1.0, old=False, **k):
    q = Iso(d, parent, 'Email', 420, 310, 200, 90, s, **k)
    q.shade(-8, -8, 236, 166, 18, -14)
    q.plate(0, 0, 0, 220, 150, 22, 12, 'light', 'Envelope')
    q.line([(12, 140, 22), (92, 84, 22), 'M', (208, 140, 22), (128, 84, 22)], 'artRight', 3, name='Folds')
    q.poly([(8, 5, 22), (212, 5, 22), (118, 88, 22), (110, 92, 22), (102, 88, 22)], 'artLeft', name='Flap')
    q.plate(88, 62, 22, 44, 44, 10, 10, 'ember' if old else 'teal', 'Seal')
    if old:
        q.line([(100, 74, 32), (110, 84, 32), (121, 84, 32)], 'artTop', 3.5, name='Clock hands')
    else:
        q.tick(110, 84, 32, .8, sw=4)
    beetle(q, 190, 34, 22, .95, -1, 'sleep' if old else 'look')
    if not old:
        for i, w in enumerate((46, 70, 38)):
            q.line([(-22 - w, 30 + i * 42, 8), (-22, 30 + i * 42, 8)], 'artTealTop', 3.5, name='Movement')
    return q.f


def phone(d, parent, s=1.0, bad=False, **k):
    q = Iso(d, parent, 'Authenticator', 380, 330, 210, 60, s, **k)
    q.shade(-8, -8, 146, 246, 26, -14)
    q.plate(0, 0, 0, 130, 230, 16, 24, 'deep', 'Phone')
    q.rtop(9, 12, 16, 112, 206, 'artTop', 16, 'Screen')
    q.plate(38, 36, 16, 54, 54, 10, 12, 'ember' if bad else 'teal', 'App')
    if bad:
        q.line([(55, 63, 26), (75, 63, 26), 'M', (65, 53, 26), (65, 73, 26)], 'artTop', 4.5, name='Cross')
    else:
        q.tick(65, 64, 26, .95, sw=4.5)
    for i in range(6):
        q.rtop(22 + (i % 3) * 30, 116 + (i // 3) * 40, 16, 24, 30, 'artLeft', 5, 'Digit cell')
        q.rtop(29 + (i % 3) * 30, 129 + (i // 3) * 40, 16, 10, 4, 'artInk', 0, 'Digit')
    beetle(q, 168, 176, -14, 1.05, -1, 'stand' if bad else 'cheer')
    return q.f


def key(d, parent, s=1.0, wrong=False, **k):
    """The offline recovery key on its card."""
    q = Iso(d, parent, 'Recovery key', 460, 320, 190, 80, s, **k)
    q.shade(-8, -8, 276, 176, 20, -14)
    q.plate(0, 0, 0, 260, 160, 14, 18, 'light', 'Card')
    q.lines(20, 126, 14, (110, 74), 14, 6, 'artRight')
    t = 'ember' if wrong else 'teal'
    q.plate(126, 70, 14, 108, 18, 12, 3, t, 'Shaft')
    q.plate(196, 88, 14, 12, 20, 12, 0, t, 'Bit')
    q.plate(218, 88, 14, 12, 28, 12, 0, t, 'Bit')
    q.plate(72, 44, 14, 70, 70, 16, 35, t, 'Bow')
    q.rtop(92, 64, 30, 30, 30, 'artTop', 15, 'Hole')
    beetle(q, 214, 48, 14, 1.0, -1, 'stand' if wrong else 'push')
    return q.f


def dns(d, parent, s=1.0, waiting=False, **k):
    """Your domain with a TXT record planted in it."""
    q = Iso(d, parent, 'Domain record', 420, 360, 210, 140, s, **k)
    q.shade(-8, -8, 206, 206, 20, -4)
    for i in range(3):
        q.plate(0, 0, i * 32, 190, 190, 26, 18, 'deep' if i == 0 else 'light', 'Domain layer')
        q.rright(190, 26, i * 32 + 10, 14, 7, 'artTealTop', 'Light')
        q.rright(190, 52, i * 32 + 10, 74, 6, 'artTealRight' if i == 0 else 'artLeft', 'Slot')
    q.rtop(78, 78, 90, 34, 34, 'artInk', 17, 'Socket')
    q.plate(91, 91, 90, 8, 8, 92, 0, 'teal', 'Post')
    t = 'artLeft' if waiting else 'artTealTop'
    q.poly([(99, 95, 182), (99, 95, 138), (176, 95, 138), (176, 95, 182)], t, name='Record')
    q.poly([(110, 95.5, 168), (150, 95.5, 168), 'M', (110, 95.5, 154), (164, 95.5, 154)], None, 'artInk', 3, False, 'Record text')
    beetle(q, 148, 150, 90, 1.0, -1, 'sleep' if waiting else 'look')
    if not waiting:
        swoosh(q, [(186, 95, 180), (204, 95, 166), (188, 95, 148)])
    return q.f


def tank(d, parent, s=1.0, level=.95, **k):
    """Storage block filled to its level."""
    q = Iso(d, parent, 'Storage', 380, 340, 190, 160, s, **k)
    q.shade(-8, -8, 176, 176, 20, -4)
    h = 170
    q.plate(0, 0, 0, 160, 160, h * level, 16, 'teal', 'Used')
    q.plate(0, 0, h * level + 3, 160, 160, max(6, h * (1 - level)), 16, 'light', 'Free')
    for i in range(1, 5):
        q.rright(160, 118, i * 34, 22, 3, 'artTop', 'Gauge')
    beetle(q, 84, 88, h * level + 3 + max(6, h * (1 - level)), 1.05, 1, 'look' if level >= 1 else 'stand')
    return q.f


def sealed(d, parent, s=1.0, part=2, **k):
    """A report slab with its lock. part 0: open, 1: closing, 2: sealed."""
    q = Iso(d, parent, 'Sealed report', 420, 340, 200, 120, s, **k)
    q.shade(-8, -8, 246, 206, 22, -14)
    q.plate(0, 0, 0, 230, 190, 20, 20, 'light' if part < 2 else 'deep', 'Report')
    for r in range(6):
        w = (150, 178, 120, 164, 98, 140)[r]
        cut = {0: 0, 1: w * .55, 2: w}[part]
        if w - cut > 4:
            q.rtop(24 + cut, 26 + r * 24, 20, w - cut, 8, 'artRight', 0, 'Text line')
        xx, i = 24, 0
        while xx < 24 + cut - 8:
            ww = min((13, 22, 9, 17)[(i + r) % 4], 24 + cut - xx)
            q.rtop(xx, 26 + r * 24, 20, ww, 8, 'artTealTop' if part == 2 else 'artTealRight', 0, 'Ciphertext')
            xx += ww + 6
            i += 1
    lift = {0: 86, 1: 46, 2: 20}[part]
    q.plate(114, 92, lift, 80, 66, 26, 12, 'teal', 'Lock')
    q.line([(130, 108, lift + 27), (130, 108, lift + 58), (178, 108, lift + 58), (178, 108, lift + 27)], 'artInk' if part < 2 else 'artTop', 7, name='Shackle')
    q.rright(194, 118, lift + 7, 14, 11, 'artTop', 'Keyhole')
    if part == 2:
        confetti(q, [(20, 20, 74, 'artTealTop'), (60, -14, 92, 'artTealRight'), (-16, 70, 66, 'artTealTop'), (110, -20, 84, 'bugTop')], .9)
    beetle(q, *((44, 164, 20), (66, 160, 20), (60, 168, 20))[part], 1.05, 1, ('look', 'push', 'cheer')[part])
    return q.f


def gate(d, parent, s=1.0, **k):
    """A closed barrier: you no longer have access."""
    q = Iso(d, parent, 'Closed barrier', 480, 330, 190, 120, s, **k)
    q.shade(-8, -8, 286, 136, 18, -4)
    q.plate(0, 0, 0, 270, 120, 16, 16, 'light', 'Ground')
    q.plate(18, 46, 16, 34, 34, 96, 6, 'deep', 'Post')
    q.plate(222, 50, 16, 24, 26, 70, 5, 'deep', 'Rest')
    q.plate(28, 56, 86, 210, 14, 16, 2, 'light', 'Arm')
    for i in range(4):
        q.rleft(64 + i * 44, 70.5, 86, 20, 16, 'ember', 'Arm band')
    q.rtop(26, 54, 112, 18, 18, 'ember', 4, 'Light')
    beetle(q, 122, 98, 16, 1.0, -1, 'look')
    return q.f


def commits(d, parent, s=1.0, missing=False, **k):
    """A row of commits; the linked one stands out."""
    q = Iso(d, parent, 'Commit chain', 520, 330, 170, 90, s, **k)
    q.shade(-10, 14, 346, 76, 18, -6)
    q.line([(20, 50, 12), (320, 50, 12)], 'artInk', 5, name='Branch')
    for i in range(4):
        if i == 2 and missing:
            q.rtop(i * 88, 20, 0, 60, 60, None, 12, 'Missing commit', stroke='ember')
            continue
        t = 'teal' if i == 2 else 'light'
        q.plate(i * 88, 20, 0, 60, 60, 26 if i != 2 else 44, 12, t, 'Commit %d' % (i + 1))
    if not missing:
        q.tick(206, 51, 44, 1.2, sw=5)
    beetle(q, *((206, 50, 0) if missing else (118, 50, 26)), .95, 1, 'look' if missing else 'stand')
    return q.f


def calendar(d, parent, s=1.0, **k):
    q = Iso(d, parent, 'Expired', 400, 310, 200, 80, s, **k)
    q.shade(-8, -8, 196, 196, 18, -14)
    q.plate(0, 0, 0, 180, 180, 26, 14, 'light', 'Calendar')
    q.rtop(0, 0, 26, 180, 40, 'artTealRight', 12, 'Month')
    for i in range(12):
        q.rtop(18 + (i % 4) * 38, 56 + (i // 4) * 38, 26, 26, 26, 'emberFill' if i == 9 else 'artLeft', 5, 'Day')
    q.line([(100, 0, 26), (100, 0, 44), 'M', (40, 0, 26), (40, 0, 44), 'M', (140, 0, 26), (140, 0, 44)], 'artInk', 5, name='Rings')
    beetle(q, 142, 150, 26, 1.0, -1, 'sleep')
    return q.f


def people(d, parent, s=1.0, **k):
    """Defender keys around one report: no people drawn, only who holds a key."""
    q = Iso(d, parent, 'Key holders', 440, 340, 220, 100, s, **k)
    q.shade(-8, -8, 236, 236, 26, -8)
    q.plate(0, 0, 0, 220, 220, 14, 24, 'light', 'Table')
    q.plate(72, 72, 14, 76, 76, 26, 12, 'deep', 'Report')
    q.lines(86, 88, 40, (46, 32, 40), 16, 6, 'artTealTop')
    for xx, yy, t in ((16, 92, 'teal'), (92, 16, 'teal'), (168, 92, 'teal'), (92, 168, 'light')):
        q.plate(xx, yy, 14, 36, 36, 18, 18, t, 'Key holder')
        q.keyhole(xx + 16, yy + 16, 32, 5.5)
    beetle(q, 188, 186, 14, 1.0, -1, 'cheer')
    return q.f


def asset(d, parent, kind, s=1.0, **k):
    """Small program marks: web, api, mobile, desktop."""
    q = Iso(d, parent, 'Asset ' + kind, 150, 116, 75, 34, s, **k)
    if kind == 'web':
        q.plate(0, 0, 0, 76, 70, 8, 8, 'light', 'Window')
        q.rtop(0, 0, 8, 76, 16, 'artTealRight', 6, 'Bar')
        q.lines(10, 26, 8, (52, 38, 46), 13, 5, 'artRight')
    elif kind == 'api':
        q.line([(12, 12, 6), (64, 12, 6), (64, 64, 6), (12, 64, 6), (12, 12, 6)], 'artInk', 3)
        for a, b, t in ((0, 0, 'teal'), (52, 0, 'light'), (0, 52, 'light'), (52, 52, 'deep')):
            q.plate(a, b, 0, 24, 24, 16, 6, t, 'Endpoint')
    elif kind == 'mobile':
        q.plate(14, -4, 0, 44, 84, 8, 10, 'deep', 'Phone')
        q.rtop(18, 2, 8, 36, 72, 'artTop', 7, 'Screen')
        q.rtop(23, 9, 8, 26, 24, 'artTealTop', 4, 'Card')
        q.lines(23, 42, 8, (26, 18), 11, 5, 'artRight')
    else:
        q.plate(0, 0, 0, 76, 76, 6, 8, 'light', 'Base')
        q.plate(6, 6, 6, 64, 10, 32, 3, 'teal', 'Display')
        q.lines(14, 30, 6, (48, 48, 48), 13, 6, 'artLeft')
    return q.f


SCENES = {'Layers': stack, 'Tray': tray, 'Drawer': drawers, 'Broken track': broken, 'Unplugged': unplugged,
          'Verified': seated, 'Returned': returned, 'Email': envelope, 'Authenticator': phone, 'Recovery key': key,
          'Domain record': dns, 'Storage': tank, 'Sealed report': sealed, 'Barrier': gate, 'Commits': commits,
          'Expired': calendar, 'Key holders': people}
