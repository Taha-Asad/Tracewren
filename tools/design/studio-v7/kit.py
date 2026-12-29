"""BugBountyTracker UI kit: icons, buttons, fields, the capsule, the loop track and the shared layouts."""
import re

I = {  # 20 x 20 grid, one 1.6px stroke
    'arrow': 'M3.5 10 H16 M11 5 L16 10 L11 15', 'back': 'M16.5 10 H4 M9 5 L4 10 L9 15', 'down': 'M5 7.5 L10 12.5 L15 7.5',
    'right': 'M7.5 5 L12.5 10 L7.5 15', 'check': 'M4 10.5 L8 14.5 L16 6', 'x': 'M5 5 L15 15 M15 5 L5 15',
    'plus': 'M10 4 V16 M4 10 H16', 'lock': 'M6.5 9 V6.5 C6.5 1.8 13.5 1.8 13.5 6.5 V9 M4.5 9 H15.5 V17 H4.5 Z',
    'unlock': 'M6.5 9 V6 C6.5 1.6 12.6 1.4 13.4 5 M4.5 9 H15.5 V17 H4.5 Z',
    'search': 'M8.8 3.5 C1.8 3.5 1.8 14 8.8 14 C15.8 14 15.8 3.5 8.8 3.5 Z M12.8 12.8 L17 17',
    'bell': 'M5 14 V9 C5 2.4 15 2.4 15 9 V14 L16.5 15.3 H3.5 Z M8.3 17.6 H11.7',
    'file': 'M5 2.5 H11.5 L15.5 6.5 V17.5 H5 Z M11.5 2.5 V6.5 H15.5', 'clip': 'M14.5 9 L9 14.5 C6.5 17 3 13.5 5.5 11 L11.5 5 C13.2 3.3 15.7 5.8 14 7.5 L8.5 13',
    'clock': 'M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M10 6.2 V10.2 L12.8 12',
    'user': 'M10 3 C5.8 3 5.8 9.5 10 9.5 C14.2 9.5 14.2 3 10 3 Z M3.5 17.5 C4 10.8 16 10.8 16.5 17.5',
    'key': 'M7 6.5 C2.4 6.5 2.4 13.5 7 13.5 C11.6 13.5 11.6 6.5 7 6.5 Z M10.4 10 H17.5 V13 M14.5 10 V12.4',
    'warn': 'M10 3 L17.8 16.8 H2.2 Z M10 8 V11.6 M10 14 V14.2', 'info': 'M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M10 9 V13.6 M10 6.3 V6.5',
    'download': 'M10 3 V12.5 M6 8.8 L10 12.8 L14 8.8 M3.5 16.5 H16.5', 'upload': 'M10 13 V3.5 M6 7.2 L10 3.2 L14 7.2 M3.5 16.5 H16.5',
    'commit': 'M2 10 H6.5 M13.5 10 H18 M6.5 6.5 H13.5 V13.5 H6.5 Z', 'copy': 'M7 7 H16.5 V16.5 H7 Z M13 7 V3.5 H3.5 V13 H7',
    'filter': 'M3 5.5 H17 M5.5 10 H14.5 M8 14.5 H12', 'menu': 'M3 6 H17 M3 10 H17 M3 14 H17', 'more': 'M4 10 H4.2 M10 10 H10.2 M16 10 H16.2',
    'eye': 'M2 10 C5.5 3.8 14.5 3.8 18 10 C14.5 16.2 5.5 16.2 2 10 Z M10 7.8 C7 7.8 7 12.2 10 12.2 C13 12.2 13 7.8 10 7.8 Z',
    'reply': 'M8 5 L3.5 9.5 L8 14 M3.5 9.5 H12 C15 9.5 16.5 11.5 16.5 15', 'retry': 'M16 10 C16 2 4 2 4 10 C4 17 13 18 15.5 13.2 M16.8 5.6 L16 10 L12 8.4',
    'globe': 'M10 2.8 C0.5 2.8 0.5 17.2 10 17.2 C19.5 17.2 19.5 2.8 10 2.8 Z M2.8 10 H17.2 M10 2.8 C6 6 6 14 10 17.2 C14 14 14 6 10 2.8',
    'link': 'M8.5 11.5 L11.5 8.5 M9 6 L11 4 C14 1.4 18.6 6 16 9 L14 11 M11 14 L9 16 C6 18.6 1.4 14 4 11 L6 9',
}
MARK = 'M4.5 2.5 V16.5 Q4.5 20.5 8.5 20.5 H15.5 Q19.5 20.5 19.5 16.5 V12 Q19.5 8 15.5 8 H12.5'


def _scale(path, s):
    return re.sub(r'-?\d+\.?\d*', lambda m: '%g' % round(float(m.group()) * s, 2), path)


def _bounds(path):
    """Control-point bounds of absolute M L H V C Q path data (exact enough for 20px icons)."""
    xs, ys, x, y, cmd, buf = [], [], 0, 0, '', []
    need = dict(M=2, L=2, H=1, V=1, C=6, Q=4)
    for tok in re.findall(r'[A-Z]|-?\d+\.?\d*', path):
        if tok.isalpha():
            cmd = tok
            continue
        buf.append(float(tok))
        if len(buf) == need.get(cmd, 99):
            if cmd == 'H':
                x = buf[0]
            elif cmd == 'V':
                y = buf[0]
            else:
                x, y = buf[-2:]
            if cmd == 'C':
                x0, y0 = xs[-1], ys[-1]
                for t in (.25, .5, .75):
                    xs.append((1-t)**3*x0 + 3*(1-t)**2*t*buf[0] + 3*(1-t)*t*t*buf[2] + t**3*buf[4])
                    ys.append((1-t)**3*y0 + 3*(1-t)**2*t*buf[1] + 3*(1-t)*t*t*buf[3] + t**3*buf[5])
            xs.append(x)
            ys.append(y)
            buf = []
    return min(xs), min(ys), max(xs), max(ys)


def _shift(path, dx, dy):
    out, cmd, i = [], '', 0
    for tok in re.findall(r'[A-Z]|-?\d+\.?\d*', path):
        if tok.isalpha():
            cmd, i = tok, 0
            out.append(tok)
            continue
        off = dx if cmd == 'H' else dy if cmd == 'V' else (dx, dy)[i % 2]
        out.append('%g' % round(float(tok) - off, 2))
        i += 1
    return ' '.join(out)


def glyph(d, parent, path, size, grid, color, sw, name):
    f = d.box(parent, name, None, w=size, h=size)
    p = _scale(path, size / grid)
    a, b, c, e = _bounds(p)
    d.node('vector', f, 'Glyph', a, b, max(c - a, .01), max(e - b, .01), path=_shift(p, a, b), stroke=color, strokeWeight=sw,
           strokeCap='round', strokeJoin='round')
    return f


def icon(d, parent, key, color='ink', size=20, sw=1.6):
    return glyph(d, parent, I[key], size, 20, color, sw, 'Icon / ' + key)


def logo(d, parent, color='ink', size=26, dot='accent'):
    f = glyph(d, parent, MARK, size, 24, color, size / 9, 'Mark')
    s = size / 24
    d.rect(f, 8.6 * s, 5.1 * s, 5.8 * s, 5.8 * s, dot, 1.4 * s, 'Node')
    return f


def wordmark(d, parent, color='ink', size=26, style='h4', dot='accent'):
    r = d.row(parent, 'BugBountyTracker', gap=10, w='hug', h=44)
    logo(d, r, color, size, dot)
    d.t(r, 'BugBountyTracker', style, color)
    return r


# -- controls ----------------------------------------------------------------------------------------------------
BTN = {'primary': ('action', 'onAction', None), 'quiet': ('white', 'ink', 'lineStrong'), 'plain': (None, 'teal', None),
       'danger': ('ember', 'white', None), 'deepSolid': ('onDeep', 'deep', None), 'deepQuiet': (None, 'onDeep', 'lineDeep'),
       'off': ('tint2', 'inkSoft', None)}


def btn(d, parent, label, kind='primary', ic=None, h=44, w=None, trail=None, **k):
    def build(d, page):
        bg, fg, ln = BTN[kind]
        n = len(d.comps)
        b = d.row(page, 'Button/%s/%s%s%s' % (kind, h, '/' + ic if ic else '', '/' + trail + ' trailing' if trail else ''), gap=9, w='hug', h=h, bg=bg, line=ln,
                  pad=[0, 22 if h > 48 else 18 if h >= 44 else 14] * 2 if kind != 'plain' else 0, r=10 if h >= 44 else 8,
                  just='center', x=(n % 6) * 330, y=200 + (n // 6) * 90)
        if ic:
            icon(d, b, ic, fg, 18, 1.8)
        tx = d.t(b, 'Label', 'bodyM' if h > 48 else 'uiM' if h >= 44 else 'smM', fg, name='Label')
        if trail:
            icon(d, b, trail, fg, 18, 1.8)
        return b, {'Label': (tx, 'Label')}
    over = {}
    if w == 'fill':
        over['sizingH'] = 'fill'
    return d.use(('btn', kind, ic, h, trail), build, parent, {'Label': label}, name='Button / ' + label, **over, **k)


CHIP = {'plain': ('tint2', 'teal'), 'solid': ('action', 'onAction'), 'ember': ('emberSoft', 'ember'), 'honey': ('honeySoft', 'honey'),
        'line': (None, 'inkSoft'), 'deep': ('deep2', 'onDeep')}


def chip(d, parent, label, kind='plain', ic=None):
    def build(d, page):
        bg, fg = CHIP[kind]
        n = len(d.comps)
        b = d.row(page, 'Chip/%s%s' % (kind, '/' + ic if ic else ''), gap=6, w='hug', bg=bg, pad=[4, 9, 4, 9], r=6,
                  line='lineStrong' if kind == 'line' else None, x=(n % 6) * 330, y=200 + (n // 6) * 90)
        if ic:
            icon(d, b, ic, fg, 14, 1.8)
        tx = d.t(b, 'Label', 'capM', fg, name='Label')
        return b, {'Label': (tx, 'Label')}
    return d.use(('chip', kind, ic), build, parent, {'Label': label}, name='Chip / ' + label)


def field(d, parent, label, value='', help=None, err=None, ph=False, ic=None, trail=None, h=48, w='fill', focus=False, mono=False):
    """Label, input, then one line of help or the error. Errors keep what was typed."""
    f = d.box(parent, 'Field / ' + label, gap=7, w=w)
    d.t(f, label, 'smM')
    box = d.box(f, 'Input', 'h', gap=10, bg='white', line='ember' if err else 'action' if focus else 'lineStrong', lw=2 if err or focus else 1, h=h,
                pad=[0, 14, 0, 14] if h <= 56 else [13, 14, 13, 14], r=10, align='center' if h <= 56 else 'min')
    if ic:
        icon(d, box, ic, 'inkSoft', 18)
    d.t(box, value, 'mono' if mono else 'ui', 'inkSoft' if ph else 'ink', w='fill')
    if trail:
        icon(d, box, trail, 'inkSoft', 18)
    if err:
        r = d.row(f, 'Error', gap=7, align='min')
        icon(d, r, 'warn', 'ember', 18)
        d.t(r, err, 'sm', 'ember', w='fill')
    elif help:
        d.t(f, help, 'sm', 'inkSoft', w='fill')
    return f


def note(d, parent, title, body=None, kind='info', action=None, w='fill', dest=None, d2=None):
    bg, fg, ic = {'info': ('tint2', 'teal', 'info'), 'bad': ('emberSoft', 'ember', 'warn'), 'wait': ('honeySoft', 'honey', 'clock'),
                  'ok': ('tint2', 'teal', 'check'), 'lock': ('tint2', 'teal', 'lock')}[kind]
    n = d.row(parent, 'Message / ' + title, gap=14, bg=bg, pad=[14, 18, 14, 18], r=12, w=w)
    icon(d, n, ic, fg, 20, 1.8)
    c = d.box(n, 'Text', gap=2)
    d.t(c, title, 'uiB', fg if kind == 'bad' else 'ink', w='fill')
    if body:
        d.t(c, body, 'sm', 'ink', w='fill')
    if action:
        b = btn(d, n, action, 'quiet', h=44)
        if dest:
            d.go(b, dest, d2 or 'state')
    return n


def avatar(d, parent, ini, size=32, bg='tint2', fg='teal'):
    a = d.row(parent, 'Person / ' + ini, w=size, h=size, bg=bg, r=round(size * .28), just='center')
    d.t(a, ini, 'capM' if size >= 30 else 'cap', fg)
    return a


SEV = {'Critical': (4, 'ember'), 'High': (3, 'ember'), 'Medium': (2, 'honey'), 'Low': (1, 'teal'), 'Unscored': (0, 'inkSoft')}


def severity(d, parent, name, score=None, big=False):
    """Four blocks filled by level, so severity never depends on colour alone."""
    n, col = SEV[name]
    r = d.row(parent, 'Severity / ' + name, gap=10, w='hug')
    m = d.box(r, 'Level', None, w=34, h=14)
    for i in range(4):
        d.rect(m, i * 9, 0, 7, 14, col if i < n else 'line', 2, 'Block')
    d.t(r, (score + '  ' if score else '') + name, 'uiM' if big else 'smM', col if n else 'inkSoft')
    return r


# -- the loop track ----------------------------------------------------------------------------------------------
STATIONS = ['Reported', 'Triage', 'Fix', 'Retest', 'Closed']


def track(d, parent, w, at, loops=0, end=None, big=False, deep=False, notes=None, name='Track', h=None):
    """The signature element: the report's real path. Solid has happened, dashed has not. Each failed retest is a
    line that turns back to Fix. end: 'verified' closes solid, 'timeout' stays open, 'stopped' ends early."""
    on, off, bgc = ('onDeep', 'lineDeep', 'deep') if deep else ('action', 'lineStrong', 'white')
    n = 26 if big else 12
    y = 16 if big else 14 - (3 if loops else 0)
    h = h or ((n + 44 + (30 + 26 * loops if loops else 0)) if big else 28)
    f = d.box(parent, name, None, w=w, h=h)
    inset = 0 if big else 0
    xs = [inset + n / 2 + i * (w - (150 if big else n) - 2 * inset) / 4 for i in range(5)]
    last = 4 if end in ('verified', 'timeout') else at
    d.path(f, [(xs[0], y), (xs[last], y)], None, on, 3 if big else 2, name='Path taken')
    if last < 4 and end != 'stopped':
        d.path(f, [(xs[last], y), (xs[4], y)], None, off, 2 if big else 1.5, name='Path ahead', dashes=[4, 6] if big else [2, 4])
    base = y + n / 2 + (52 if big else 4)
    for k in range(loops):
        yy = base + k * (26 if big else 3) + (8 if big else 3)
        r = 10 if big else 4
        a, b = xs[3] + (0 if not big else -8 * k), xs[2] + (0 if not big else 8 * k)
        top = y + n / 2 + (3 if big else 1)
        d.path(f, [(a, top), (a, yy - r), ('C', a, yy, a, yy, a - r, yy), (b + r, yy), ('C', b, yy, b, yy, b, yy - r), (b, top + 2)],
               None, 'emberFill', 2.5 if big else 1.75, name='Turned back %d' % (k + 1))
        if big:
            d.path(f, [(b - 5, top + 8), (b, top + 2), (b + 5, top + 8)], None, 'emberFill', 2.5, name='Arrow')
            lb = d.box(f, 'Loop label', 'h', bg=bgc, w='hug', pad=[0, 8, 0, 8], x=(a + b) / 2 - 64, y=yy - 10)
            d.t(lb, 'Attempt %d failed' % (k + 1), 'capM', 'onDeep' if deep else 'ember')
    for i, x in enumerate(xs):
        done = i < last or (i == last and end == 'verified') or (i == at and end == 'stopped')
        cur = i == last and not end
        s = n if (done or cur or big) else n - 2
        q = dict(r=round(s * .28))
        if done:
            d.rect(f, x - s / 2, y - s / 2, s, s, on, name='Station ' + STATIONS[i], **q)
            if big:
                c = icon(d, f, 'check', 'deep' if deep else 'onAction', 16, 2.2)
                d.set(c, x=x - 8, y=y - 8)
        else:
            d.rect(f, x - s / 2, y - s / 2, s, s, bgc, name='Station ' + STATIONS[i], stroke=on if cur or end == 'timeout' else off,
                   strokeWeight=3 if cur and big else 2 if cur or big else 1.5, strokeAlign='inside', **q)
            if cur:
                m = 10 if big else 4
                d.rect(f, x - m / 2, y - m / 2, m, m, 'emberFill' if False else 'accent', round(m * .25), 'Now')
        if big:
            lab = STATIONS[i]
            if i == 4 and end:
                lab = {'verified': 'Verified', 'timeout': 'Closed, unverified'}.get(end, lab)
            tx = x - n / 2
            col = 'onDeep' if deep else 'ink' if (done or cur or end) else 'inkSoft'
            if loops and i in (2, 3):
                tx += 26
            d.t(f, lab, 'smM', col, x=tx, y=y + n / 2 + 8, name='Station name')
            if notes and notes[i]:
                d.t(f, notes[i], 'cap', 'onDeepSoft' if deep else 'inkSoft', x=tx, y=y + n / 2 + 28, name='Station note')
    return f


# -- navigation --------------------------------------------------------------------------------------------------
NAV = {'defender': [('Reports', 'Queue'), ('Programs', 'Programs'), ('People', 'Members'), ('History', 'Audit'), ('Settings', 'SecurityTxt')],
       'researcher': [('My reports', 'MyReports'), ('Find a program', 'Directory'), ('Keys', 'Keys')],
       'self': [('My reports', 'MySpace'), ('Find a program', 'Directory'), ('Keys', 'Keys')],
       'auditor': [('Reports', 'QueueReadOnly'), ('History', 'Audit')]}


def capsule(d, parent, active, who='defender', unlocked=True, w=1376, org=None):
    """One dark bar carries every signed-in screen, and the public header folds into the same shape on scroll."""
    c = d.row(parent, 'Capsule', gap=6, w=w, h=60, bg='deep', r=16, pad=[0, 12, 0, 18])
    logo(d, c, 'onDeep', 24)
    d.box(c, 'Space', w=6, h=1)
    org = org or {'self': 'Sarah Chen', 'defender': 'Northstar Labs', 'auditor': 'Northstar Labs', 'researcher': 'Alex Rivera'}[who]
    wsp = d.row(c, 'Workspace', gap=8, w='hug', h=44, pad=[0, 10, 0, 10], r=10)
    d.t(wsp, org, 'uiB', 'onDeep')
    icon(d, wsp, 'down', 'onDeepSoft', 16)
    if who != 'researcher':
        d.go(wsp, 'Spaces', 'menu')
    d.rect(c, 0, 0, 1, 24, 'lineDeep', name='Divider')
    d.box(c, 'Space', w=6, h=1)
    for label, dest in NAV[who]:
        on = label == active
        it = d.row(c, 'Nav / ' + label, w='hug', h=44, pad=[0, 14, 0, 14], r=10, bg='deep2' if on else None)
        d.t(it, label, 'uiM', 'onDeep' if on else 'onDeepSoft')
        if not on:
            d.go(it, dest, 'page')
    d.box(c, 'Spacer', w='fill', h=1)
    lk = d.row(c, 'Key state', gap=8, w='hug', h=44, pad=[0, 12, 0, 12], r=10)
    icon(d, lk, 'unlock' if unlocked else 'lock', 'artTealTop' if unlocked else 'onDeepSoft', 18)
    d.t(lk, 'Unlocked for 14 min' if unlocked else 'Locked', 'smM', 'onDeep' if unlocked else 'onDeepSoft')
    for ic in ('search', 'bell'):
        b = d.row(c, ic.title(), w=44, h=44, r=10, just='center')
        icon(d, b, ic, 'onDeep', 20)
        if who == 'defender':
            d.go(b, 'Search' if ic == 'search' else 'Notices', 'dialog' if ic == 'search' else 'drawer')
    pf = d.row(c, 'Profile', w=44, h=44, just='center')
    avatar(d, pf, 'AR' if who == 'researcher' else 'DO' if who == 'auditor' and org != 'Larkspur Pay' else 'SC', 36, 'deep2', 'onDeep')
    return c


def app(d, page, key, title, x, y, active='Reports', who='defender', unlocked=True, fixed=False, gap=28, h=900, org=None):
    """Signed-in shell: capsule, then content on a 1376 measure."""
    s = d.screen(page, key, title, x, y, h=h, fixed=fixed, gap=gap, pad=[20, 32, 48, 32])
    capsule(d, s, active, who, unlocked, org=org)
    return s


def head(d, parent, title, sub=None, style='h3', **k):
    r = d.row(parent, 'Heading', gap=24, align='max', **k)
    c = d.box(r, 'Title', gap=6)
    d.t(c, title, style, w='fill')
    if sub:
        d.t(c, sub, 'ui', 'inkSoft', w='fill')
    return r


def state(d, parent, scene, title, body, acts=(), s=1.0, h=None, flip=False, **sk):
    """Empty, error and end states: picture and words side by side, always with a way forward."""
    r = d.row(parent, 'State / ' + title, gap=72, h=h or 'hug', bg='sheet', r=20, pad=[56, 88, 56, 88])
    if not flip:
        scene(d, r, s, **sk)
    c = d.box(r, 'Words', gap=14)
    d.t(c, title, 'h2', w='fill')
    d.t(c, body, 'body', 'inkSoft', w='fill', maxWidth=520)
    if acts:
        a = d.row(c, 'Actions', gap=12, pad=[12, 0, 0, 0])
        for i, (label, dest, *kind) in enumerate(acts):
            b = btn(d, a, label, kind[0] if kind else ('primary' if i == 0 else 'quiet'))
            if dest:
                d.go(b, dest, kind[1] if len(kind) > 1 else 'page')
    if flip:
        scene(d, r, s, **sk)
    return r


def scrim(d, screen, w=1440, h=900):
    d.node('rectangle', screen, 'Scrim', 0, 0, w, h, fill='scrim', absolute=True, opacity=.46)


def dialog(d, screen, title, w=560, y=150, sw=1440, **k):
    b = d.box(screen, 'Dialog / ' + title, gap=18, w=w, bg='white', r=18, pad=32, absolute=True, shadow=(24, 60, '40'), **k)
    d.set(b, x=(sw - w) / 2, y=y)
    d.t(b, title, 'h3', w='fill')
    return b


def drawer(d, screen, title, sub=None, w=620, close=None, h=900):
    """Work on a report slides in beside it, so the finding stays in view."""
    b = d.box(screen, 'Drawer / ' + title, gap=22, w=w, h=h, bg='white', pad=[28, 36, 28, 36], absolute=True, shadow=(0, 60, '40'))
    d.set(b, x=1440 - w, y=0)
    r = d.row(b, 'Drawer heading', gap=16, align='min')
    c = d.box(r, 'Title', gap=4)
    d.t(c, title, 'h3', w='fill')
    if sub:
        d.t(c, sub, 'ui', 'inkSoft', w='fill')
    q = d.row(r, 'Close', w=44, h=44, r=10, just='center')
    icon(d, q, 'x', 'ink', 20)
    if close:
        d.go(q, close, 'drawerOut')
    return b


def actions(d, parent, items, h=44, **k):
    a = d.row(parent, 'Actions', gap=12, **k)
    for i, (label, dest, *rest) in enumerate(items):
        b = btn(d, a, label, rest[0] if rest else ('primary' if i == 0 else 'quiet'), h=h)
        if dest:
            d.go(b, dest, rest[1] if len(rest) > 1 else 'state')
    return a


def rule(d, parent, color='line'):
    return d.box(parent, 'Rule', None, h=1, bg=color)


def pairs(d, parent, rows, k=150, style='sm', pad=9):
    for a, b in rows:
        r = d.row(parent, a, gap=16, pad=[pad, 0, pad, 0], line='line', sides=[0, 0, 1, 0], align='min')
        d.t(r, a, style, 'inkSoft', w=k)
        if callable(b):
            b(r)
        else:
            d.t(r, b, style + 'M', w='fill')
