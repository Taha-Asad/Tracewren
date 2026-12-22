"""Lower half of the landing page: response clock, checks anyone can run, the proven-fix chart, the invitation and the footer."""
import iso
from data import FP
from kit import *
from life import beetle


def bug(d, p, s, x=0, y=0, pose='look', face=1, **k):
    """The beetle on its own, standing on whatever line is under it."""
    q = iso.Iso(d, p, 'Beetle', 110, 80, 55, 68, s, x=x, y=y, **k)
    beetle(q, 0, 0, 0, 1.0, face, pose, shadow=False)
    return q.f


# -- response clock ----------------------------------------------------------------------------------------------
def targets(d, s):
    """Four severities on one real time axis."""
    b = d.box(s, 'Targets', gap=48, pad=[112, 32, 104, 32])
    r = d.row(b, 'Heading', gap=80, align='max')
    d.t(r, 'Every report has a clock both sides can see.', 'h1', w=720)
    d.t(r, 'Suggested targets, in days from the report. Each program sets its own and publishes them.', 'body', 'inkSoft', w='fill')
    c = d.box(b, 'Time scale', None, w=1376, h=392)
    X0, PX = 200, 1080 / 180
    for n in range(0, 181, 30):
        x = X0 + n * PX
        d.rect(c, x, 0, 1, 344, 'line', name='Gridline %d' % n)
        d.t(c, 'Report arrives' if n == 0 else '%d days' % n, 'cap', 'inkSoft', x=x - (0 if n == 0 else 22), y=358)
    for i, (nm, rep, rl, fix) in enumerate((('Critical', 2, '48 h', 14), ('High', 3, '72 h', 30), ('Medium', 7, '7 d', 90), ('Low', 14, '14 d', 180))):
        y = 28 + i * 82
        q = d.row(c, 'Level ' + nm, w=180, y=y + 2)
        severity(d, q, nm)
        d.rect(c, X0, y, fix * PX, 26, 'action', 5, 'Time to fix')
        d.rect(c, X0, y, max(14, rep * PX), 26, 'accent', 5, 'Time to first reply')
        t = 'Reply in %s, fix in %d days' % (rl, fix)
        if fix > 100:
            d.t(c, t, 'smM', 'onAction', x=X0 + rep * PX + 16, y=y + 3)
        else:
            d.t(c, t, 'smM', x=X0 + fix * PX + 14, y=y + 3)


# -- things a visitor can check ----------------------------------------------------------------------------------
def proofs(d, s):
    """One large worked check, two smaller ones. Everything shown is something a visitor can redo without us."""
    b = d.box(s, 'Check it yourself', gap=48, bg='tint2', pad=[112, 32, 112, 32])
    c = d.box(b, 'Heading', gap=14)
    d.t(c, 'Three things you can check without us.', 'h1', w=800)
    d.t(c, 'If a check ever fails, stop. You do not need our permission or our help to run it.', 'lead', 'inkSoft', w=640)
    r = d.row(b, 'Checks', gap=24, align='min')

    a = d.box(r, 'Compare the key', gap=26, w=832, h=672, bg='white', r=22, pad=[36, 40, 36, 40])
    d.t(a, 'Is this really their key?', 'h2', w='fill')
    d.t(a, 'A program shows its key here and on its own domain. A copy on two sites is hard to fake, so compare them before you send.', 'body', 'inkSoft', w='fill', maxWidth=620)
    g = d.box(a, 'Two copies of one key', None, w=752, h=326)
    keys = FP.split()
    for k, (src, y) in enumerate((('On bugbountytracker.com', 0), ('On northstar.example', 182))):
        d.t(g, src, 'smM', 'teal', y=y)
        for i, x in enumerate(keys):
            d.t(g, x, 'code', x=(i % 8) * 95, y=y + 32 + (i // 8) * 36, name='Group %d' % (i + 1))
    for i in range(8):
        d.rect(g, i * 95 + 22, 112, 2, 56, 'accent', name='Match line')
        d.rect(g, i * 95 + 17, 134, 12, 12, 'accent', 3, 'Match')
    z = d.row(a, 'Result', gap=12, pad=[18, 0, 0, 0], line='line', sides=[1, 0, 0, 0])
    icon(d, z, 'check', 'teal', 22, 2.4)
    d.t(z, 'All 16 groups match. Safe to send.', 'h4', w='fill')
    bug(d, z, .8, pose='cheer', face=-1)

    e = d.box(r, 'Smaller checks', gap=24)
    a = d.box(e, 'Replay the history', gap=18, h=380, bg='deep', r=22, pad=[32, 32, 28, 32])
    d.t(a, 'Has the record been changed?', 'h3', 'onDeep', w='fill')
    d.t(a, 'Each entry carries the code of the one before it. Change one and every later code breaks.', 'body', 'onDeepSoft', w='fill')
    g = d.box(a, 'Chain', None, w=456, h=176)
    d.rect(g, 6, 16, 2, 136, 'accent', name='Chain line')
    for i, (w_, at, dg) in enumerate((('Report 0241 arrived', '17 Oct', '5d02 8e71'), ('Fix attempt 1 failed', '21 Oct', 'a19c 40b7'), ('Fix attempt 2 linked', '22 Oct', 'b7e4 1c08'), ('Verified by the researcher', '23 Oct', '03fa d215'))):
        y = i * 45
        d.rect(g, 0, y + 9, 14, 14, 'artTealTop', 4, 'Entry')
        d.t(g, w_, 'uiM', 'onDeep', x=32, y=y + 5)
        d.t(g, at, 'sm', 'onDeepSoft', x=262, y=y + 6)
        d.t(g, dg, 'mono', 'onDeepSoft', x=370, y=y + 6)
    a = d.box(e, 'Keep the outcome', gap=14, h=268, bg='accentSoft', r=22, pad=[32, 32, 28, 32])
    d.t(a, 'Who says it is fixed?', 'h3', w='fill')
    d.t(a, 'A closed report can produce a signed record. It opens and checks out offline, with no account.', 'body', w='fill')
    z = d.row(a, 'File', gap=14, bg='white', r=12, pad=[12, 18, 12, 16])
    icon(d, z, 'file', 'teal', 24)
    c = d.box(z, 'Name', gap=0)
    d.t(c, 'Closure record for 0241', 'uiB', w='fill')
    d.t(c, 'Tested by the researcher, 23 October', 'sm', 'inkSoft', w='fill')
    icon(d, z, 'check', 'teal', 22, 2.4)


# -- shipped against proven --------------------------------------------------------------------------------------
SHIPPED = [1, 2, 4, 5, 7, 9, 10, 12, 14, 15, 17, 18]
PROVEN = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15]
BACK = (3, 7)  # weeks in which a shipped fix failed its retest


def chart(d, p, w, h, x0=34, small=False, **k):
    """Running totals, drawn as steps because a fix either counts or it does not."""
    c = d.box(p, 'Chart: fixes shipped and fixes proven by week', None, w=w, h=h, **k)
    side = 96 if small else 236
    top, base = 8, h - 34
    pw = w - x0 - side
    X = lambda i: x0 + pw * i / 12
    Y = lambda v: base - (base - top) * v / 20
    for v in (0, 5, 10, 15, 20):
        first = 0 if small or v < 15 else 640  # the headline sits in the empty upper left
        d.rect(c, max(x0, first), Y(v), x0 + pw - max(x0, first), 1, 'lineStrong' if v == 0 else 'line', name='Gridline %d' % v)
        if not first:
            d.t(c, str(v), 'cap', 'inkSoft', x=0, y=Y(v) - 9)

    def steps(vals):
        pts = [(X(0), Y(vals[0]))]
        for i, v in enumerate(vals):
            pts += [(X(i), Y(v)), (X(i + 1), Y(v))]
        return pts
    a, b = steps(SHIPPED), steps(PROVEN)
    d.path(c, a + b[::-1], 'accentSoft', closed=True, name='Shipped but not proven', opacity=.55)
    d.path(c, a, None, 'accent', 2.5, name='Shipped')
    d.path(c, b, None, 'action', 4, name='Proven')
    for i in BACK:
        x, y = X(i + .5), Y(SHIPPED[i])
        d.rect(c, x - 7, y - 7, 14, 14, 'emberFill', 4, 'Came back', stroke='canvas', strokeWeight=2, strokeAlign='outside')
    for i in ((0, 5, 11) if small else range(12)):
        d.t(c, 'Week %d' % (i + 1), 'cap', 'inkSoft', x=X(i) + 4, y=base + 10)
    lx = x0 + pw + 14
    for v, t, sub, col in ((18, '18 shipped', 'Your team says it is fixed', 'teal'), (15, '15 proven', 'Someone tested it live', 'ink')):
        d.t(c, t, 'smM' if small else 'h4', col, x=lx, y=Y(v) - (10 if small else 14))
        if not small:
            d.t(c, sub, 'sm', 'inkSoft', x=lx, y=Y(v) + 14)
    return c, X, Y


def proven(d, s):
    b = d.box(s, 'Shipped and proven', None, w=1440, h=860)
    c, X, Y = chart(d, b, 1376, 640, x=32, y=136)
    d.t(b, 'Shipped is a claim. Proven is a count.', 'h1', w=580, x=32, y=112)
    d.t(b, 'A fix counts only after someone has tested it on the live system. The shaded gap is work you might have called finished.', 'lead', 'inkSoft', w=520, x=32, y=246)
    x, y = X(BACK[1] + .5), Y(SHIPPED[BACK[1]])
    d.path(b, [(32 + x, 136 + y + 12), (32 + x, 136 + y + 150)], None, 'ember', 1.5, name='Callout line')
    q = d.box(b, 'Callout', gap=2, w=250, x=32 + x + 12, y=136 + y + 116, bg='canvas', r=8, pad=[4, 8, 6, 8])
    d.t(q, 'This one came back', 'uiB', 'ember', w='fill')
    d.t(q, 'The retest failed, so it was not counted.', 'sm', w='fill')
    d.t(b, 'Sample workspace, 12 weeks. Running totals.', 'cap', 'inkSoft', x=32, y=798)


# -- invitation --------------------------------------------------------------------------------------------------
def invite(d, s):
    """The first step itself, not a promise of one: type a name and watch the page appear."""
    b = d.box(s, 'Start', None, w=1440, h=690, bg='accentSoft', clip=True)
    d.t(b, 'Give people a safe way to tell you.', 'hero', w=700, x=32, y=104)
    d.t(b, 'Pick your address. Your program page starts here.', 'lead', w=560, x=34, y=296)
    r = d.row(b, 'Claim an address', gap=0, w=704, h=76, bg='white', r=16, pad=[0, 10, 0, 24], x=32, y=348)
    d.t(r, 'bugbountytracker.com/programs/', 'body', 'inkSoft')
    q = d.row(r, 'Address', gap=3, h=44)
    d.t(q, 'northstar', 'bodyM')
    d.rect(q, 0, 0, 2, 24, 'action', name='Text cursor')
    z = btn(d, r, 'Start', 'primary', h=56, trail='arrow')
    d.go(z, 'Register')
    d.t(b, 'Seven steps. You need access to your domain\u2019s DNS and an authenticator app.', 'sm', w=560, x=34, y=440)
    r = d.row(b, 'Other door', gap=10, w='hug', h=44, x=34, y=566)
    d.t(r, 'Found a problem in someone else\u2019s system?', 'uiM')
    z = d.row(r, 'Report it privately', gap=8, w='hug', h=44)
    d.t(z, 'Report it privately', 'uiB', textDecoration='underline')
    icon(d, z, 'arrow', 'ink', 18)
    d.go(z, 'Directory')
    w = d.box(b, 'Your page, taking shape', gap=0, w=600, h=720, bg='white', r=22, x=808, y=150, clip=True, shadow=(30, 70, '30'))
    h = d.row(w, 'Address bar', gap=10, h=56, bg='tint', pad=[0, 22, 0, 22], line='line', sides=[0, 0, 1, 0])
    icon(d, h, 'lock', 'teal', 16)
    d.t(h, '/programs/northstar', 'monoM', w='fill')
    c = d.box(w, 'Page', gap=22, pad=[34, 36, 36, 36])
    d.t(c, 'Northstar', 'h1', w='fill')
    d.t(c, 'We want to hear about anything that puts our customers at risk.', 'body', 'inkSoft', w='fill')
    q = d.box(c, 'Scope', gap=0)
    d.t(q, 'You may test', 'h4', w='fill')
    for t, on in (('app.northstar.example', True), ('api.northstar.example', True), ('Add another system', False)):
        z = d.row(q, t, gap=12, h=52, line='line', sides=[0, 0, 1, 0])
        icon(d, z, 'check' if on else 'plus', 'teal', 20, 2)
        d.t(z, t, 'monoM' if on else 'uiM', 'ink' if on else 'teal', w='fill')
    q = d.box(c, 'Promise', gap=8, bg='deep', r=14, pad=[22, 24, 120, 24])
    d.t(q, 'Our promise to you', 'h4', 'onDeep', w='fill')
    d.t(q, 'Test in good faith within this scope and we will not take legal action.', 'body', 'onDeepSoft', w='fill')
    bug(d, b, 1.35, x=1210, y=58, pose='look', face=-1)


# -- footer ------------------------------------------------------------------------------------------------------
LINKS = {'Find a program': 'Directory', 'Get back to a report': 'Restore', 'Start a program': 'Register', 'Guide for teams': 'LearnTeam', 'Guide for researchers': 'Learn'}


def footer(d, s):
    """An index read across, one line per reader, under a full-width name."""
    f = d.box(s, 'Footer', gap=0, bg='deep', pad=[72, 32, 28, 32])
    r = d.row(f, 'Name', gap=40, just='between', align='max', pad=[0, 0, 26, 0])
    n = d.row(r, 'BugBountyTracker', gap=22, w='hug')
    logo(d, n, 'onDeep', 64)
    d.t(n, 'BugBountyTracker', 'hero', 'onDeep')
    d.t(r, 'Private bug bounty,\nwith proof the fix worked.', 'lead', 'onDeepSoft')
    for who, ls in (('I found something', ('Find a program', 'Get back to a report', 'Guide for researchers', 'What safe harbor means')),
                    ('I run a program', ('Start a program', 'Guide for teams', 'security.txt guide', 'Service status')),
                    ('About us', ('Contact', 'Our own disclosure policy', 'Privacy', 'Terms'))):
        r = d.row(f, who, gap=0, line='lineDeep', sides=[1, 0, 0, 0], pad=[16, 0, 16, 0])
        d.t(r, who, 'h4', 'onDeep', w=344)
        for l in ls:
            q = d.row(r, l, h=48)
            d.t(q, l, 'ui', 'onDeepSoft', w='fill')
            if l in LINKS:
                d.go(q, LINKS[l])
    r = d.row(f, 'Small print', gap=24, line='lineDeep', sides=[1, 0, 0, 0], pad=[18, 0, 0, 0])
    d.t(r, 'By Wreckwright. Final year project, 2026. All programs, people and reports shown are samples.', 'cap', 'onDeepSoft', w='fill')
    z = d.row(r, 'Back to the top', gap=8, w='hug', h=44)
    d.t(z, 'Back to the top', 'smM', 'onDeep')
    icon(d, z, 'arrow', 'onDeep', 16)
    d.go(z, 'Landing')


# -- phone -------------------------------------------------------------------------------------------------------
def mobile_end(d, s, big):
    q = d.box(s, 'Shipped and proven', gap=12, pad=[40, 20, 40, 20])
    d.t(q, 'Shipped is a claim. Proven is a count.', 'h2', w='fill')
    d.t(q, 'A fix counts only after someone tested it live.', 'body', 'inkSoft', w='fill')
    chart(d, q, 350, 260, x0=24, small=True)
    d.t(q, 'Sample workspace, 12 weeks. Red marks are fixes that came back.', 'cap', 'inkSoft', w='fill')
    q = d.box(s, 'Start', gap=16, bg='accentSoft', pad=[44, 20, 44, 20])
    d.t(q, 'Give people a safe way to tell you.', 'h2', w='fill')
    big(d, q, 'Start a private program', 'MSignIn')
    big(d, q, 'Report a vulnerability', 'MProgram', 'quiet')
    f = d.box(s, 'Footer', gap=0, bg='deep', pad=[36, 20, 28, 20])
    wordmark(d, f, 'onDeep', 26)
    d.box(f, 'Space', w=1, h=14)
    for l, dest in (('Find a program', 'MProgram'), ('How it works', 'MLearn'), ('Get back to a report', 'MRestoreWrong'), ('Privacy', None), ('Terms', None)):
        r = d.row(f, l, h=52, line='lineDeep', sides=[1, 0, 0, 0])
        d.t(r, l, 'ui', 'onDeep', w='fill')
        if dest:
            d.go(r, dest, 'mobile')
    d.t(f, 'By Wreckwright. Final year project, 2026. Sample data.', 'cap', 'onDeepSoft', w='fill')
