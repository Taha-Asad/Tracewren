"""Landing, program directory, program page and site-wide errors (SCR-01)."""
import iso
from data import *
from kit import *
from desk import cipher
from learn import questions, start_here, two_views
from trust import footer, invite, proofs, proven, targets

PROGS = [('Northstar Labs', 'web', 'Web app and public API', '72 h', '30 d for High', 'Program'), ('Larkspur Pay', 'mobile', 'Android and iOS apps', '48 h', '14 d for High', None),
         ('Orbitkit', 'api', 'Public API v2', '7 d', '30 d for High', None), ('Fieldnote', 'desktop', 'Desktop client', '72 h', '45 d for High', None)]


def site_nav(d, p, w=1376, cap=False):
    r = d.row(p, 'Capsule' if cap else 'Site header', gap=8, h=64 if cap else 76, w=w, bg='deep' if cap else None, r=16 if cap else 0, pad=[0, 12, 0, 20] if cap else 0)
    ink = 'onDeep' if cap else 'ink'
    z = wordmark(d, r, ink)
    d.go(z, 'Landing')
    d.box(r, 'Space', w='fill', h=1)
    for l, dest in (('Learn', 'Learn'), ('Programs', 'Directory'), ('For researchers', None), ('Security', None)):
        q = d.row(r, l, w='hug', h=44, pad=[0, 14, 0, 14])
        d.t(q, l, 'uiM', ink)
        if dest:
            d.go(q, dest)
    d.box(r, 'Space', w='fill', h=1)
    z = d.row(r, 'Sign in', w='hug', h=44, pad=[0, 14, 0, 14])
    d.t(z, 'Sign in', 'uiM', ink)
    d.go(z, 'SignIn')
    z = btn(d, r, 'Start a program', 'deepSolid' if cap else 'primary')
    d.go(z, 'Register')
    return r


def hero(d, s, gap=138):
    h = d.box(s, 'Hero', None, w=1440, h=800)
    d.t(h, 'Private bug bounty,\nwith proof the\nfix worked.', 'hero', x=32, y=112, name='Headline')
    d.t(h, 'Researchers report through a channel encrypted in their own browser. Only your defenders can open it, and nothing closes as fixed until the live change is tested again.', 'lead', 'inkSoft', w=560, x=34, y=374)
    a = d.row(h, 'Actions', gap=12, w='hug', x=34, y=492)
    z = btn(d, a, 'Start a private program', 'primary', h=56, trail='arrow')
    d.go(z, 'Register')
    z = btn(d, a, 'Report a vulnerability', 'quiet', h=56)
    d.go(z, 'Directory')
    d.t(h, 'Reporting needs no account.', 'sm', 'inkSoft', x=34, y=566)
    iso.stack(d, h, 1.06, gap, x=640, y=6 + (138 - gap) * .6)
    for i, (t, b, y) in enumerate((('What the researcher writes', 'Readable on their device and yours', 154), ('Your team\u2019s keys', 'Made in your browsers, held by you', 400), ('What our servers hold', 'Ciphertext, plus status and dates', 560))):
        d.path(h, [(1212, y + 11), (1250, y + 11)], None, 'lineStrong', 1.5, name='Callout line %d' % i)
        c = d.box(h, 'Callout / ' + t, gap=3, w=152, x=1260, y=y)
        d.t(c, t, 'smM', w='fill')
        d.t(c, b, 'cap', 'inkSoft', w='fill')
    return h


def sides(d, b):
    d.t(b, 'The same report, from both chairs.', 'h1', w=900)
    d.box(b, 'Space', w=1, h=44)
    r = d.row(b, 'Column heads', gap=32, pad=[0, 0, 14, 0], line='ink', sides=[0, 0, 2, 0], lw=2)
    for t, w in (('', 200), ('If you found something', 'fill'), ('If you run the program', 'fill')):
        d.t(r, t or ' ', 'h4', w=w)
    for m, x, y in (('Before', 'Read what is in scope and the promise not to pursue you for good-faith testing.', 'Publish scope, safe harbor and response times on one page.'),
                    ('Reporting', 'Write it, attach proof, and send. It is sealed before it leaves your browser.', 'Get an alert that says a report arrived, and nothing about what it says.'),
                    ('Fixing', 'See which stage it is at. Ask questions in the same thread.', 'Score it, link the commit, and record when it went live.'),
                    ('Proving', 'Run your steps again and sign what you saw.', 'Close it as verified, or start the next attempt.')):
        r = d.row(b, m, gap=32, pad=[24, 0, 24, 0], line='lineStrong', sides=[0, 0, 1, 0], align='min')
        d.t(r, m, 'uiB', 'teal', w=200)
        d.t(r, x, 'body', w='fill')
        d.t(r, y, 'body', w='fill')


def landing(d, pg, X):
    s = d.screen(pg, 'LandingIntro', 'Landing, first moment', *X(0), fixed=True)
    q = d.box(s, 'Header wrap', pad=[8, 32, 0, 32])
    site_nav(d, q)
    hero(d, s, 34)
    d.auto('LandingIntro', 'Landing', 450, 'assemble')

    s = d.screen(pg, 'Landing', 'Landing', *X(1))
    q = d.box(s, 'Header wrap', pad=[8, 32, 0, 32])
    site_nav(d, q)
    hero(d, s)
    # 1: full-bleed band, the loop itself
    b = d.box(s, 'The loop', gap=56, bg='deep', pad=[96, 32, 88, 32])
    r = d.row(b, 'Heading', gap=80, align='max')
    d.t(r, 'A failed fix goes back.\nIt never gets closed over.', 'h1', 'onDeep', w=720)
    d.t(r, 'This is one report. The first fix shipped, the researcher tried again, and it still leaked. The line turns back, and the record keeps both attempts.', 'body', 'onDeepSoft', w='fill')
    track(d, b, 1376, 4, 1, 'verified', big=True, deep=True, notes=['17 October', 'Scored the same day', 'v0.8.4, then v0.8.5', 'Two retests', 'By the researcher'])
    # 2: open canvas, ruled comparison table
    b = d.box(s, 'Two sides', gap=0, pad=[112, 32, 104, 32])
    sides(d, b)
    # 3: product, bleeding off the right edge
    b = d.box(s, 'Product', None, w=1440, h=720, bg='tint2', clip=True)
    d.t(b, 'It tells you whose move it is.', 'h1', w=400, x=32, y=96)
    d.t(b, 'No charts to interpret. Reports are grouped by who has to act, and the next deadline is in the first sentence.', 'body', 'inkSoft', w=360, x=32, y=290)
    z = btn(d, b, 'Look inside a report', 'primary', h=52)
    d.set(z, x=32, y=420)
    d.go(z, 'Queue', 'page')
    d.t(b, 'Sample data', 'cap', 'inkSoft', x=32, y=488)
    q = d.box(b, 'Product window', gap=24, w=1140, bg='canvas', r=20, pad=28, x=500, y=88, shadow=(30, 70, '38'), clip=True)
    d.t(q, 'Three reports need you today.', 'h2')
    from desk import group, YOU, THEM
    group(d, q, 'Your move', 'Nothing happens on these until your team acts', YOU)
    group(d, q, 'Waiting on the researcher', 'We remind them', THEM)
    two_views(d, s)
    start_here(d, s)
    # 4: typographic index
    b = d.box(s, 'Programs', gap=0, bg='sheet', pad=[112, 32, 104, 32])
    r = d.row(b, 'Heading', just='between', align='max', pad=[0, 0, 32, 0])
    d.t(r, 'Programs open for testing', 'h1')
    z = btn(d, r, 'See all programs', 'plain', trail='arrow')
    d.go(z, 'Directory')
    for p in PROGS:
        prog_row(d, b, p)
    targets(d, s)
    proofs(d, s)
    questions(d, s)
    b = d.box(s, 'Voices', gap=36, bg='deep', pad=[120, 32, 72, 32])
    d.t(b, '\u201cOur first fix was wrong. We would have closed it that Friday and never known.\u201d', 'hero', 'onDeep', w=1180)
    r = d.row(b, 'Speaker', just='between', align='max')
    d.t(r, 'Engineering lead, 14-person payments team.\nIllustrative quote for this demonstration.', 'body', 'onDeepSoft')
    iso.returned(d, r, .7, ground='deep2')
    proven(d, s)
    invite(d, s)
    footer(d, s)

    s = d.screen(pg, 'LandingScrolled', 'Landing, header after scrolling', *X(2), fixed=True)
    b = d.box(s, 'The loop', gap=64, bg='deep', pad=[150, 32, 88, 32], w=1440)
    d.t(b, 'A failed fix goes back.\nIt never gets closed over.', 'h1', 'onDeep', w=720)
    track(d, b, 1376, 4, 1, 'verified', big=True, deep=True, notes=['17 October', 'Scored the same day', 'v0.8.4, then v0.8.5', 'Two retests', 'By the researcher'])
    b = d.box(s, 'Two sides', gap=0, pad=[72, 32, 0, 32])
    sides(d, b)
    q = d.box(s, 'Header wrap', absolute=True, w=1376, shadow=(14, 40, '40'), r=16)
    d.set(q, x=32, y=16)
    c = site_nav(d, q, cap=True)
    d.set(c, stroke='#2F625E', strokeWeight=1, strokeAlign='inside')


def prog_row(d, b, p):
    n, kind, what, tri, fix, dest = p
    r = d.row(b, n, gap=32, pad=[14, 0, 14, 0], line='line', sides=[1, 0, 0, 0])
    iso.asset(d, r, kind, .8)
    d.t(r, n, 'h3', w=330)
    d.t(r, what, 'body', 'inkSoft', w='fill')
    for k, v in (('First reply', tri), ('Fix target', fix)):
        c = d.box(r, k, gap=0, w=150)
        d.t(c, k, 'cap', 'inkSoft')
        d.t(c, v, 'uiM')
    q = d.row(r, 'Open', w=44, h=44, just='center')
    icon(d, q, 'arrow', 'teal', 22)
    if dest:
        d.go(r, dest, 'page')


def page(d, pg, key, title, xy, **k):
    s = d.screen(pg, key, title, *xy, gap=0, **k)
    q = d.box(s, 'Header wrap', pad=[20, 32, 0, 32])
    c = site_nav(d, q, cap=True)
    return d.box(s, 'Content', gap=28, pad=[48, 32, 64, 32])


def programs(d, pg, X):
    for key, title, xy, none in (('Directory', 'Find a program', X(3), False), ('DirectoryNone', 'Edge: no program found', X(3, 1), True)):
        c = page(d, pg, key, title, xy)
        r = d.row(c, 'Heading', gap=48, align='max')
        d.t(r, 'Find where to report it.', 'h1', w='fill')
        q = d.box(r, 'Search', w=520)
        field(d, q, 'Company, domain or app', 'halcyon.example' if none else 'Search 4 open programs', ph=not none, ic='search', trail='x' if none else None, h=52)
        if none:
            state(d, c, iso.drawers, 'halcyon.example has no program here.', 'Look for a security.txt file on their site first. If there is none, their support address is the next best place. Do not test systems without permission.', [('Clear search', 'Directory'), ('How to find a contact', None)], 1)
            continue
        b = d.box(c, 'Index', gap=0, bg='sheet', r=20, pad=[12, 32, 12, 32])
        for p in PROGS:
            prog_row(d, b, p)
        d.t(c, 'Rewards, if any, are set and paid by each program. Sample programs.', 'sm', 'inkSoft')

    for key, title, xy, mode in (('Program', 'Program page', X(4), None), ('ProgramPaused', 'Edge: program paused', X(4, 1), 'pause'), ('ProgramKey', 'Edge: program key expired', X(5, 1), 'key')):
        c = page(d, pg, key, title, xy)
        if mode == 'pause':
            note(d, c, 'Northstar Labs is not taking new reports until 1 November.', 'Open reports continue as normal. If this is urgent and being abused now, email security@northstar.example.', 'wait')
        if mode == 'key':
            note(d, c, 'You cannot send a report here right now.', 'This program\u2019s key expired yesterday, so there is nothing safe to seal your report to. We have told the owner.', 'bad')
        r = d.row(c, 'Heading', gap=56, align='center')
        q = d.box(r, 'Words', gap=16)
        d.t(q, 'Northstar Labs', 'h1', w='fill')
        d.t(q, 'Reporting tools for research teams. We want to hear about anything that lets one customer reach another customer\u2019s data.', 'lead', 'inkSoft', w='fill', maxWidth=720)
        a = d.row(q, 'Actions', gap=12, pad=[8, 0, 0, 0])
        z = btn(d, a, 'Report a vulnerability', 'off' if mode else 'primary', h=52)
        if not mode:
            d.go(z, 'Access', 'page')
        z = btn(d, a, 'Tell me when it reopens' if mode else 'Get back to a report', 'quiet', h=52)
        if not mode:
            d.go(z, 'Restore', 'page')
        iso.asset(d, r, 'web', 2.2)
        r = d.row(c, 'Body', gap=56, align='min', pad=[24, 0, 0, 0])
        a = d.box(r, 'Scope', gap=36)
        for t, rows, ok in (('You may test', (('app.northstar.example', 'Web app'), ('api.northstar.example', 'Public API'), ('docs.northstar.example', 'Documentation')), True), ('Please do not test', (('Payment pages', 'Run by another company'), ('Offices and staff', 'No phishing or physical access'), ('Anything that slows the service', 'No load testing')), False)):
            q = d.box(a, t, gap=0)
            d.t(q, t, 'h3')
            d.box(q, 'Space', w=1, h=12)
            for x, y in rows:
                z = d.row(q, x, gap=16, pad=[14, 0, 14, 0], line='lineStrong', sides=[1, 0, 0, 0])
                icon(d, z, 'check' if ok else 'x', 'teal' if ok else 'ember', 20, 2)
                d.t(z, x, 'monoM' if ok else 'uiM', w=300)
                d.t(z, y, 'ui', 'inkSoft', w='fill')
        b = d.box(r, 'Promise', gap=16, w=440, bg='deep', r=18, pad=32)
        d.t(b, 'Our promise to you', 'h3', 'onDeep', w='fill')
        d.t(b, 'If you test in good faith within this scope, we will not take legal action or ask anyone else to. Use accounts you own, stop when you have proof, and give us time to fix it.', 'body', 'onDeep', w='fill')
        for k, v in (('First reply', 'within 72 hours'), ('Fix target', '30 days for High'), ('Public credit', 'if you want it')):
            z = d.row(b, k, just='between', pad=[12, 0, 0, 0], line='lineDeep', sides=[1, 0, 0, 0])
            d.t(z, k, 'ui', 'onDeepSoft')
            d.t(z, v, 'uiM', 'onDeep')
        d.t(b, 'Reports are sealed to this key', 'capM', 'onDeepSoft')
        d.t(b, FP, 'mono', 'onDeep', w='fill')


def errors(d, pg, X):
    for i, (key, title, sc, h, b, acts) in enumerate((('NotFound', 'Edge: page not found', iso.broken, 'The track stops here.', 'This page does not exist, or the link was cut short. If it came from an email about a report, copy the whole address, including the part after #.', [('Go to the start', 'Landing'), ('Get back to a report', 'Restore')]),
                                                     ('ServerError', 'Edge: something broke', iso.unplugged, 'That is on us.', 'Something failed on our side and nothing you entered was saved to a server. If you were writing a report, it is still in this browser. Reference 7F2C-19.', [('Try again', 'Landing'), ('Service status', None)]),
                                                     ('Maintenance', 'Edge: planned maintenance', iso.dns, 'Back at 03:30 UTC.', 'We are upgrading the database. Deadlines are paused for the same length of time, so nobody loses a day.', [('Service status', None)]))):
        s = d.screen(pg, key, title, *X(i, 1), fixed=True)
        q = d.box(s, 'Header wrap', pad=[8, 32, 0, 32])
        site_nav(d, q)
        r = d.row(s, 'State', gap=40, h='fill', pad=[0, 32, 60, 120])
        c = d.box(r, 'Words', gap=18)
        d.t(c, h, 'hero', w='fill')
        d.t(c, b, 'lead', 'inkSoft', w='fill', maxWidth=540)
        a = d.row(c, 'Actions', gap=12, pad=[10, 0, 0, 0])
        for j, (l, dest) in enumerate(acts):
            z = btn(d, a, l, 'quiet' if j else 'primary', h=52)
            if dest:
                d.go(z, dest)
        sc(d, r, 1.2)
