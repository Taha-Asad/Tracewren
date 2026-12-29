"""Reports queue (SCR-12) and the report workspace (SCR-03) with their edge states."""
import iso
from data import *
from kit import *

COLS = dict(id=78, sev=150, track=190, clock=170, act=180)


def qrow(d, parent, rid, locked=False, act=True, dest='Report'):
    t, lab, asset, sev, sc, tr, clock, ck, own, nxt = R[rid]
    r = d.row(parent, 'Report ' + rid, gap=20, pad=[13, 20, 13, 20], line='line', sides=[0, 0, 1, 0])
    d.t(r, rid, 'monoM', 'inkSoft', w=COLS['id'] - 20)
    c = d.box(r, 'What', gap=2)
    if locked:
        d.t(c, lab, 'uiB', w='fill')
        d.t(c, asset + '  \u00b7  title sealed', 'cap', 'inkSoft', w='fill')
    else:
        d.t(c, t, 'uiB', w='fill')
        d.t(c, asset + '  \u00b7  ' + lab, 'cap', 'inkSoft', w='fill')
    sv = d.row(r, 'Severity', w=COLS['sev'])
    severity(d, sv, sev, sc)
    track(d, r, COLS['track'], *tr, name='Track')
    d.t(r, clock, 'smM', ck, w=COLS['clock'])
    a = d.row(r, 'Next', w=COLS['act'], gap=10, just='between')
    if nxt and act and rid in YOU:
        btn(d, a, nxt, 'quiet')
    else:
        d.t(a, nxt or 'Closed', 'sm', 'inkSoft')
    if dest:
        d.go(r, dest, 'carry')
    return r


def group(d, parent, title, sub, ids, **k):
    g = d.box(parent, 'Group / ' + title, gap=12)
    h = d.row(g, 'Group heading', gap=12, align='baseline')
    d.t(h, title, 'h4')
    d.t(h, sub, 'ui', 'inkSoft')
    s = d.box(g, 'Sheet', bg='white', r=14, clip=True)
    hr = d.row(s, 'Column headings', gap=20, pad=[9, 20, 9, 20], bg='tint', line='line', sides=[0, 0, 1, 0])
    for l, w in (('ID', COLS['id'] - 20), ('Report', 'fill'), ('Severity', COLS['sev']), ('Reported to closed', COLS['track']), ('Deadline', COLS['clock']), ('Next step', COLS['act'])):
        d.t(hr, l, 'cap', 'inkSoft', w=w)
    for i in ids:
        qrow(d, s, i, **k)
    return g


def filters(d, parent, on='Open'):
    f = d.row(parent, 'Filters', gap=8, w='hug')
    seg = d.row(f, 'State', gap=2, w='hug', bg='tint2', r=11, pad=3)
    for l in ('Open', 'Closed', 'All'):
        b = d.row(seg, l, w='hug', h=44, pad=[0, 14, 0, 14], r=8, bg='white' if l == on else None)
        d.t(b, l, 'smM', 'ink' if l == on else 'inkSoft')
    btn(d, f, 'Filter', 'quiet', 'filter', h=44)
    return f


def queue_main(d, pg, key, title, xy):
    s = app(d, pg, key, title, *xy, gap=34)
    h = head(d, s, 'Three reports need you today.', '3 more are waiting on a researcher. The next deadline is tomorrow at 14:00.', 'h2')
    filters(d, h)
    group(d, s, 'Your move', 'Nothing happens on these until your team acts', YOU)
    group(d, s, 'Waiting on the researcher', 'We remind them, and tell you when they answer', THEM)
    return s


def queue(d, pg, X, Y):
    queue_main(d, pg, 'Queue', 'Reports', X(0))
    s = app(d, pg, 'QueueLocked', 'Reports, key locked', *X(1), unlocked=False, gap=34)
    h = head(d, s, 'Three reports need you today.', 'Titles stay sealed until you unlock your key on this device.', 'h2')
    b = btn(d, h, 'Unlock my key', 'primary', 'key')
    d.go(b, 'Unlock', 'dialog')
    group(d, s, 'Your move', 'You can still see status, severity and deadlines', YOU, locked=True, dest='Locked')
    group(d, s, 'Waiting on the researcher', 'Titles sealed', THEM, locked=True, dest='Locked')

    # -- edges
    s = app(d, pg, 'QueueLoading', 'Edge: loading', *X(0, 1), gap=34)
    c = d.box(s, 'Title loading', gap=12)
    d.box(c, 'Bone', None, w=520, h=34, bg='tint2', r=8)
    d.box(c, 'Bone', None, w=360, h=16, bg='tint2', r=6)
    sh = d.box(s, 'Sheet', bg='white', r=14, clip=True)
    for i in range(7):
        r = d.row(sh, 'Row loading', gap=20, pad=[22, 20, 22, 20], line='line', sides=[0, 0, 1, 0])
        for w, hh in ((48, 14), (None, 14), (110, 14), (190, 12), (130, 14), (150, 14)):
            if w is None:
                q = d.box(r, 'What', gap=8)
                d.box(q, 'Bone', None, w=(420, 330, 380, 300, 440, 350, 400)[i], h=14, bg='tint2', r=5)
                d.box(q, 'Bone', None, w=220, h=10, bg='tint', r=4)
            else:
                d.box(r, 'Bone', None, w=w, h=hh, bg='tint2' if hh > 12 else 'tint', r=5)
    d.t(s, 'Opening the queue. Rows keep their final height, so nothing jumps when they arrive.', 'sm', 'inkSoft')
    d.auto('QueueLoading', 'Queue', 1400, 'state')

    s = app(d, pg, 'QueueEmpty', 'Edge: first use, no reports yet', *X(1, 1), gap=28)
    head(d, s, 'Reports', style='h3')
    state(d, s, iso.tray, 'No reports yet, and that is fine.', 'Your program page is live. When someone reports a bug it lands here, sealed, and the first-reply clock starts. Sending yourself a test report is the quickest way to check the whole path.',
          [('Send a test report', 'Compose'), ('View program page', 'Program')], 1.15, h=560)

    s = app(d, pg, 'QueueNoMatch', 'Edge: no matches', *X(2, 1), gap=28)
    h = head(d, s, 'Reports', '0 of 7 reports match')
    fr = d.row(h, 'Active filters', gap=8, w='hug')
    for l in ('Critical', 'docs.northstar.example', 'Verified'):
        q = d.row(fr, 'Filter ' + l, gap=8, w='hug', h=44, bg='white', line='lineStrong', r=10, pad=[0, 12, 0, 14])
        d.t(q, l, 'smM')
        icon(d, q, 'x', 'inkSoft', 16)
    state(d, s, iso.drawers, 'Nothing matches all three filters.', 'docs.northstar.example has one report, but it is Medium and still open. Remove a filter to widen the search.',
          [('Clear filters', 'Queue'), ('Show the open report', 'Report')], 1, h=560)

    s = app(d, pg, 'QueueError', 'Edge: queue did not load', *X(3, 1), gap=28)
    head(d, s, 'Reports')
    state(d, s, iso.unplugged, 'The queue did not load.', 'We could not reach the server. Your reports and deadlines are unaffected. We will try again in 12 seconds.',
          [('Try now', 'QueueLoading'), ('Service status', None)], 1, h=560)

    s = app(d, pg, 'QueueFull', 'Edge: intake almost full', *X(4, 1), gap=26)
    note(d, s, 'New reports pause at 19.0 MB. You are at 18.4 MB.', 'Researchers with open reports can still reply. Space is kept back for them.', 'wait', 'See what is using space', dest='Capacity', d2='page')
    head(d, s, 'Three reports need you today.', 'Closing or exporting old reports frees space.', 'h2')
    group(d, s, 'Your move', 'Nothing happens on these until your team acts', YOU)

    s = app(d, pg, 'QueueReadOnly', 'Edge: read-only auditor', *X(5, 1), who='auditor', unlocked=False, gap=26)
    note(d, s, 'You have read-only access.', 'You can see status, severity, deadlines and history. Report contents are sealed to the defenders.', 'lock')
    head(d, s, '6 open reports, none past their deadline.', None, 'h2')
    group(d, s, 'Open', 'Ordered by deadline', ['0239', '0246', '0237', '0235', '0241', '0230'], locked=True, act=False, dest='NoAccess')


# -- report workspace --------------------------------------------------------------------------------------------
TABS = [('Finding', 'Report'), ('Conversation', 'Conversation'), ('Fixes', 'FixHistory'), ('Activity', 'Activity')]


def report_head(d, s, tab='Finding', at=3, loops=0, end=None, notes=None, rid='0241', title=T241, sev=('Medium', '6.5'), tabs=True, who='defender', dests=None):
    b = d.box(s, 'Report header', gap=22, bg='white', r=18, pad=[26, 32, 0 if tabs else 26, 32])
    r = d.row(b, 'Identity', gap=24, align='min')
    c = d.box(r, 'Title', gap=8)
    d.t(c, title, 'h3', w='fill', name='Report title')
    m = d.row(c, 'Meta', gap=14)
    d.t(m, rid, 'monoM', 'inkSoft')
    d.t(m, 'api.northstar.example', 'sm', 'inkSoft')
    d.t(m, 'Reported by Alex Rivera, 17 Oct 2026', 'sm', 'inkSoft')
    if sev:
        severity(d, r, sev[0], sev[1], True)
    q = d.row(r, 'More', w=44, h=44, r=10, just='center')
    icon(d, q, 'more', 'ink', 20, 2.4)
    if who == 'defender':
        d.go(q, 'Export', 'dialog')
    track(d, b, 1312, at, loops, end, big=True, notes=notes or ['17 Oct, 11:41', '17 Oct, 15:20', 'v0.8.4, 19 Oct', 'Closes 2 Nov', None])
    if tabs:
        tr = d.row(b, 'Tabs', gap=30, line='line', sides=[1, 0, 0, 0])
        for l, dest in TABS:
            q = d.row(tr, 'Tab / ' + l, w='hug', h=50, just='center', minWidth=44, line='action' if l == tab else None, sides=[0, 0, 3, 0], lw=3)
            d.t(q, l, 'uiM', 'ink' if l == tab else 'inkSoft')
            dd = (dests or {}).get(l, dest)
            if l != tab:
                d.go(q, dd, 'state')
    return b


def split(d, s, side=404):
    r = d.row(s, 'Body', gap=28, align='min')
    a = d.box(r, 'Reading column', gap=24)
    b = d.box(r, 'Your move column', gap=20, w=side)
    return a, b


def move(d, p, title, body, acts, extra=None, kind='white'):
    """The one place that says what happens next, and who does it."""
    m = d.box(p, 'Next step', gap=14, bg=kind, r=16, pad=24)
    d.t(m, title, 'h4', w='fill')
    d.t(m, body, 'ui', 'inkSoft', w='fill')
    if extra:
        extra(m)
    for i, (l, dest, *k) in enumerate(acts):
        b = btn(d, m, l, k[0] if k else ('primary' if i == 0 else 'quiet'), w='fill')
        if dest:
            d.go(b, dest, k[1] if len(k) > 1 else 'drawer')
    return m


def section(d, p, title, **k):
    s = d.box(p, title, gap=14, bg='white', r=16, pad=[24, 28, 26, 28], **k)
    d.t(s, title, 'h4', w='fill')
    return s


def aside(d, p, title):
    """Reference facts sit on the canvas under a rule; only the next step gets a panel."""
    s = d.box(p, title, gap=12, pad=[16, 4, 8, 4], line='lineStrong', sides=[1, 0, 0, 0])
    d.t(s, title, 'uiB', w='fill')
    return s


def code(d, p, title, text, w='fill', bad=False):
    c = d.box(p, title, gap=8, bg='emberSoft' if bad else 'tint', r=12, pad=[14, 18, 16, 18], w=w)
    d.t(c, title, 'capM', 'ember' if bad else 'inkSoft', w='fill')
    d.t(c, text, 'mono', w='fill')
    return c


def finding(d, a):
    s = section(d, a, 'What happens')
    d.set(s, gap=16)
    d.t(s, 'Changing workspace_id in the export request returns another workspace\u2019s export metadata. Membership of that workspace is never checked. Alex tested with two accounts they own.', 'body', w='fill')
    r = d.row(s, 'Expected and observed', gap=14, align='min')
    for t, big, sm, bad in (('Expected', '403 Forbidden', 'You are not a member of workspace B', False), ('Observed', '200 OK', 'Metadata for 37 exports in workspace B', True)):
        c = d.box(r, t, gap=2, bg='emberSoft' if bad else 'tint', r=12, pad=[14, 18, 14, 18])
        d.t(c, t, 'capM', 'ember' if bad else 'inkSoft')
        d.t(c, big, 'h4', 'ember' if bad else 'ink')
        d.t(c, sm, 'sm', w='fill')
    rule(d, s)
    d.t(s, 'How to reproduce it', 'h4', w='fill')
    for i, (t, x) in enumerate((('Create workspaces A and B with two test accounts you own.', None), ('Signed in to A, request an export using B\u2019s ID.', REQ), ('The response contains B\u2019s metadata.', RES))):
        r = d.row(s, 'Step %d' % (i + 1), gap=14, align='min')
        n = d.row(r, 'Number', w=28, h=28, bg='tint2', r=8, just='center')
        d.t(n, str(i + 1), 'smM', 'teal')
        c = d.box(r, 'Step', gap=10, pad=[3, 0, 0, 0])
        d.t(c, t, 'ui', w='fill')
        if x:
            q = d.box(c, 'Code', bg='tint', r=10, pad=[14, 16, 14, 16])
            d.t(q, x, 'mono', w='fill')


def facts(d, b, score=True):
    if score:
        s = aside(d, b, 'Severity')
        r = d.row(s, 'Scores', gap=20, align='min')
        for who, sc, nm in (('Your team', '6.5', 'Medium'), ('Alex suggested', '8.1', 'High')):
            c = d.box(r, who, gap=6)
            d.t(c, who, 'cap', 'inkSoft')
            d.t(c, sc, 'h3')
            severity(d, c, nm)
        d.t(s, 'Alex\u2019s score assumes data can be changed. The evidence shows reading only.', 'sm', 'inkSoft', w='fill')
        q = btn(d, s, 'Compare the two scores', 'plain')
        d.go(q, 'Score', 'drawer')
    s = aside(d, b, 'Evidence')
    for n, m in (('evidence-request.txt', '4 KB, sealed 17 Oct'), ('response-comparison.txt', '2 KB, sealed 17 Oct')):
        r = d.row(s, n, gap=12)
        icon(d, r, 'file', 'teal', 20)
        c = d.box(r, 'File', gap=0)
        d.t(c, n, 'smM', w='fill')
        d.t(c, m, 'cap', 'inkSoft', w='fill')
        q = d.row(r, 'Download', w=44, h=44, just='center')
        icon(d, q, 'download', 'inkSoft', 18)


def cipher(rows, cols, seed=3):
    import random
    r = random.Random(seed)
    al = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    return '\n'.join(''.join(r.choice(al) for _ in range(cols)) for _ in range(rows))


def locked_body(d, s, stage=0):
    a, b = split(d, s)
    c = d.box(a, 'Sealed finding', gap=0, bg='deep', r=16, pad=[24, 28, 26, 28], h=440, clip=True)
    d.t(c, cipher(18, 104, 5), 'mono', 'lineDeep', w='fill')
    return a, b


def base_report(d, pg, key, title, xy, fixed=True, unlocked=True, **hk):
    s = app(d, pg, key, title, *xy, fixed=fixed, gap=20, unlocked=unlocked)
    report_head(d, s, **hk)
    return s


def report_main(d, pg, key, title, xy):
    s = app(d, pg, key, title, *xy, gap=20)
    report_head(d, s)
    a, b = split(d, s)
    move(d, b, 'Alex is retesting v0.8.4', 'You do not need to do anything. If Alex does not answer by 2 November you can close it as unverified, which never counts as fixed.', [('Record our own retest', 'InternalVerify', 'quiet'), ('Message Alex', 'Conversation', 'quiet', 'state')])
    finding(d, a)
    facts(d, b)
    return s


def report(d, pg, X, Y):
    # locked, unlock in three beats, open
    s = app(d, pg, 'Locked', 'Report, sealed', *X(0), unlocked=False, gap=20)
    report_head(d, s, title='Access control report', tabs=False)
    a, b = locked_body(d, s)
    move(d, b, 'Unlock to read this report', 'It was sealed in the researcher\u2019s browser to your key and two others. We cannot open it for you.', [('Unlock with my passphrase', 'Unlock', 'primary', 'dialog')])
    s2 = aside(d, b, 'Who can read it')
    for i, n, r_ in (('SC', 'Sarah Chen', 'You, key on this device'), ('MP', 'Mina Patel', 'Defender'), ('AR', 'Alex Rivera', 'Reported it')):
        r = d.row(s2, n, gap=12)
        avatar(d, r, i, 36)
        c = d.box(r, 'Name', gap=0)
        d.t(c, n, 'smM', w='fill')
        d.t(c, r_, 'cap', 'inkSoft', w='fill')

    for key, title, xy, bad in (('Unlock', 'Unlock key', X(1), False), ('UnlockWrong', 'Edge: wrong passphrase', X(1, 1), True)):
        s = app(d, pg, key, title, *xy, unlocked=False, fixed=True, gap=20)
        report_head(d, s, title='Access control report', tabs=False)
        locked_body(d, s)
        scrim(d, s)
        q = dialog(d, s, 'Unlock your key')
        d.t(q, 'Your passphrase opens the key stored in this browser. It is never sent to us, so we cannot reset it.', 'ui', 'inkSoft', w='fill')
        field(d, q, 'Key passphrase', '\u2022' * 18, trail='eye', focus=not bad, err='That passphrase does not open this key. Check caps lock. This is not your account password.' if bad else None)
        r = d.row(q, 'Actions', gap=12)
        z = btn(d, r, 'Unlock', 'primary')
        d.go(z, 'Unlocking', 'state')
        z = btn(d, r, 'I lost my passphrase', 'quiet')
        d.go(z, 'Keys', 'page')
    s = app(d, pg, 'Unlocking', 'Unlocking', *X(2), unlocked=False, fixed=True, gap=20)
    report_head(d, s, title='Access control report', tabs=False)
    a, b = split(d, s)
    c = d.box(a, 'Sealed finding', gap=14, bg='deep', r=16, pad=[24, 28, 26, 28], h=440, clip=True)
    d.t(c, 'Changing workspace_id in the export request returns another workspace\u2019s', 'body', 'onDeep', w='fill')
    d.t(c, cipher(14, 104, 5), 'mono', 'lineDeep', w='fill')
    move(d, b, 'Opening on this device', 'Your key is unlocked. The report is being opened in this browser.', [])
    d.auto('Unlocking', 'Report', 700)

    report_main(d, pg, 'Report', 'Report, waiting on retest', X(3))

    s = app(d, pg, 'ReportNew', 'Report, new: claim it', *X(4), gap=20)
    report_head(d, s, at=0, sev=('Unscored', None), notes=['17 Oct, 11:41', 'Reply due 19 Oct', None, None, None])
    a, b = split(d, s)
    move(d, b, 'Take this report', 'Claiming it tells Alex a person is reading. The first-reply clock stops.', [('Claim and start triage', 'Score'), ('Mark as spam', 'Outcomes', 'quiet')])
    finding(d, a)
    facts(d, b, False)

    # scoring
    for key, title, xy, bad in (('Score', 'Score severity', X(5), False), ('ScoreMissing', 'Edge: score without a reason', X(5, 1), True)):
        s = base_report(d, pg, key, title, xy, at=1, sev=('Unscored', None), notes=['17 Oct, 11:41', 'Started 17 Oct, 15:20', None, None, None])
        a, b = split(d, s)
        finding(d, a)
        scrim(d, s)
        w = drawer(d, s, 'Score this report', 'CVSS 3.1 base score. Each answer changes the number as you go.', 660, close='ReportNew')
        top = d.row(w, 'Result', gap=20, bg='tint', r=14, pad=[8, 20, 8, 20])
        d.t(top, '6.5', 'h2')
        c = d.box(top, 'Meaning', gap=4)
        severity(d, c, 'Medium', None, True)
        d.t(c, V65, 'mono', 'inkSoft', w='fill')
        for q_, opts, on in (('How is it reached?', ('Network', 'Adjacent', 'Local', 'Physical'), 0), ('How hard is it?', ('Low', 'High'), 0), ('Account needed?', ('None', 'Basic', 'Admin'), 1), ('Someone must click?', ('No', 'Yes'), 0), ('Reaches other systems?', ('No', 'Yes'), 0),
                             ('Data read', ('None', 'Some', 'All'), 2), ('Data changed', ('None', 'Some', 'All'), 0), ('Service stopped', ('None', 'Some', 'All'), 0)):
            r = d.row(w, q_, gap=16)
            d.t(r, q_, 'smM', w=170)
            sg = d.row(r, 'Options', gap=2, bg='tint2', r=11, pad=3)
            for i, o in enumerate(opts):
                x = d.row(sg, o, h=44, r=8, bg='action' if i == on else None, just='center')
                d.t(x, o, 'smM', 'onAction' if i == on else 'inkSoft')
        field(d, w, 'Reason, shared with Alex', '' if bad else 'Reading is proven. Nothing in the evidence shows data being changed.', h=64, err='Add a reason. Alex suggested 8.1 and will see why yours differs.' if bad else None)
        r = d.row(w, 'Actions', gap=12)
        z = btn(d, r, 'Accept as 6.5 Medium', 'primary')
        d.go(z, 'ReportAccepted', 'drawerOut')
        z = btn(d, r, 'Close without a fix', 'quiet')
        d.go(z, 'Outcomes', 'state')
        d.set(w, gap=9)

    s = app(d, pg, 'ReportAccepted', 'Report, accepted: needs a fix', *X(6), gap=20)
    report_head(d, s, at=1, notes=['17 Oct, 11:41', 'Accepted 17 Oct', 'Due 15 Jan', None, None])
    a, b = split(d, s)
    move(d, b, 'Link the change that fixes it', 'Point to the commit, or attach a configuration snapshot. We check the commit exists on your branch.', [('Link a fix', 'ProposeFix'), ('Accept the risk instead', 'RiskAccept', 'quiet')])
    finding(d, a)
    facts(d, b)

    # conversation: light is shared, dark is team-only
    def convo(key, title, xy, lane='Shared', failed=False, empty=False, stale=False):
        s = app(d, pg, key, title, *xy, gap=20)
        report_head(d, s, 'Conversation')
        a, b = split(d, s)
        dark = lane != 'Shared'
        p = d.box(a, 'Thread', gap=0, bg='deep' if dark else 'white', r=16, clip=True)
        hd = d.row(p, 'Lane', gap=8, pad=[16, 20, 16, 20], line='lineDeep' if dark else 'line', sides=[0, 0, 1, 0])
        for l, dest in (('Shared', 'Conversation'), ('Team only', 'Notes')):
            on = l == lane
            x = d.row(hd, l, gap=8, w='hug', h=44, r=10, pad=[0, 14, 0, 14], bg=('deep2' if dark else 'tint2') if on else None)
            icon(d, x, 'user' if l == 'Shared' else 'lock', 'onDeep' if dark else 'teal', 18)
            d.t(x, l, 'uiM', 'onDeep' if dark else 'ink')
            if not on:
                d.go(x, dest, 'state')
        d.t(hd, 'Alex never sees this side' if dark else 'Alex and your defenders read this', 'sm', 'onDeepSoft' if dark else 'inkSoft', w='fill', align='right')
        ink, soft = ('onDeep', 'onDeepSoft') if dark else ('ink', 'inkSoft')
        body = d.box(p, 'Messages', gap=22, pad=[24, 28, 24, 28])
        if empty:
            r = d.row(body, 'No messages', gap=36, pad=[24, 0, 24, 0])
            iso.envelope(d, r, .62)
            c = d.box(r, 'Words', gap=8)
            d.t(c, 'No messages yet.', 'h4')
            d.t(c, 'A first note saying \u201cwe are reading this\u201d is the thing researchers value most.', 'ui', 'inkSoft', w='fill', maxWidth=420)
        else:
            msgs = [('AR', 'Alex Rivera', '17 Oct, 11:41', 'Both workspaces are mine, so no customer data was touched.'), ('SC', 'Sarah Chen', '17 Oct, 15:32', 'Confirmed on our side. The membership check is missing on that route.'), ('SC', 'Sarah Chen', '19 Oct, 14:22', 'The fix is live in v0.8.4. Could you run your original steps again?')] if not dark else [
                ('MP', 'Mina Patel', '17 Oct, 16:04', 'The same helper is used in /api/reports. I will check that route before we ship.'), ('SC', 'Sarah Chen', '18 Oct, 09:10', 'Good. Let us keep this at 6.5: nothing shows writes.')]
            for ini, n, tm, tx in msgs:
                r = d.row(body, 'Message', gap=14, align='min')
                avatar(d, r, ini, 36, 'deep2' if dark else 'tint2', 'onDeep' if dark else 'teal')
                c = d.box(r, 'Words', gap=3)
                h_ = d.row(c, 'By', gap=10)
                d.t(h_, n, 'uiB', ink)
                d.t(h_, tm, 'cap', soft)
                d.t(c, tx, 'body', ink, w='fill', maxWidth=640)
            if failed:
                r = d.row(body, 'Message not sent', gap=14, align='min')
                avatar(d, r, 'SC', 36)
                c = d.box(r, 'Words', gap=8)
                d.t(c, 'Also, thank you for using your own accounts.', 'body', w='fill', maxWidth=640)
                q = d.row(c, 'Failed', gap=10)
                icon(d, q, 'warn', 'ember', 18)
                d.t(q, 'Not sent. It is kept on this device.', 'smM', 'ember')
                z = btn(d, q, 'Send again', 'plain')
                d.go(z, 'Conversation', 'state')
        if stale:
            q = d.box(p, 'Changed', pad=[0, 28, 16, 28])
            note(d, q, 'The people on this report changed while you were writing.', 'Mina Patel was removed at 14:05. We will seal your message again to the two people who remain.', 'wait', 'Seal again and send', dest='Conversation')
        w = d.box(p, 'Composer', gap=12, pad=[16, 20, 20, 20], line='lineDeep' if dark else 'line', sides=[1, 0, 0, 0])
        q = d.row(w, 'Input', bg='deep2' if dark else 'tint', r=12, pad=[14, 16, 14, 16], h=84, align='min')
        d.t(q, 'Also, thank you for using your own accounts.' if stale else 'Write a note to your team' if dark else 'Write to Alex', 'ui', ink if stale else soft)
        q = d.row(w, 'Send row', gap=12)
        icon(d, q, 'lock', soft, 18)
        d.t(q, 'Sealed to 2 defenders' if dark else 'Sealed to Alex and 2 defenders', 'sm', soft, w='fill')
        btn(d, q, 'Add note' if dark else 'Send to Alex', 'deepSolid' if dark else 'primary')
        move(d, b, 'Alex is retesting v0.8.4', 'Alex has until 2 November. We send one reminder three days before.', [('Record our own retest', 'InternalVerify', 'quiet')])
        facts(d, b, False)
    convo('Conversation', 'Conversation, shared', X(7))
    convo('Notes', 'Conversation, team only', X(8), 'Team only')
    convo('MessageFailed', 'Edge: message not sent', X(7, 1), failed=True)
    convo('ConvoEmpty', 'Edge: no messages yet', X(8, 1), empty=True)
    convo('ConvoStale', 'Edge: recipients changed while writing', X(9, 1), stale=True)

    s = app(d, pg, 'Activity', 'Activity', *X(9), gap=20)
    report_head(d, s, 'Activity')
    p = section(d, s, 'Everything that happened, in order')
    for tm, who, what, dg in (('19 Oct, 14:22', 'Sarah Chen', 'Confirmed v0.8.4 in production and asked for a retest', '9f3c 1a77'), ('19 Oct, 13:58', 'Mina Patel', 'Linked commit 9b07d3e as fix attempt 1', '41be 0c92'), ('17 Oct, 15:31', 'Sarah Chen', 'Accepted at 6.5 Medium', 'c60a 7f15'), ('17 Oct, 15:20', 'Sarah Chen', 'Claimed the report', '08d1 e4b3'), ('17 Oct, 11:41', 'Alex Rivera', 'Submitted the report, sealed to 3 people', '77aa 2e60')):
        r = d.row(p, what, gap=20, pad=[13, 0, 13, 0], line='line', sides=[0, 0, 1, 0])
        d.t(r, tm, 'sm', 'inkSoft', w=130)
        d.t(r, who, 'smM', w=130)
        d.t(r, what, 'ui', w='fill')
        d.t(r, dg, 'mono', 'inkSoft')
    r = d.row(p, 'Chain', gap=12, pad=[6, 0, 0, 0])
    icon(d, r, 'link', 'teal', 20)
    d.t(r, 'Each entry includes a digest of the one before it, so a changed or missing entry shows.', 'sm', 'inkSoft', w='fill')
    z = btn(d, r, 'Open full history', 'plain', trail='arrow')
    d.go(z, 'Audit', 'page')

    # edges
    s = app(d, pg, 'ReportStale', 'Edge: someone else changed it', *X(3, 1), gap=20)
    note(d, s, 'Mina changed this report 20 seconds ago.', 'It moved from Triage to Fix. Your unsent note is safe. Load the new version before you decide anything.', 'wait', 'Load latest', dest='Report')
    report_head(d, s, at=2, notes=['17 Oct, 11:41', '17 Oct, 15:20', 'Linked just now', None, None])
    a, b = split(d, s)
    move(d, b, 'Actions are paused', 'You were looking at an older version of this report.', [('Load latest', 'Report', 'primary', 'state')])
    finding(d, a)

    s = app(d, pg, 'NoAccess', 'Edge: access removed', *X(0, 1), unlocked=False)
    state(d, s, iso.gate, 'You can no longer open this report.', 'Sarah Chen removed you from the Core program on 18 October. Reports in your other programs are unchanged.', [('Back to reports', 'QueueLocked'), ('Ask for access', None)], 1.05, h=640)
    s = app(d, pg, 'DecryptFail', 'Edge: sealed to an older key', *X(2, 1), unlocked=True)
    state(d, s, iso.key, 'This report was sealed to a key you replaced.', 'Import your old key backup, or ask Mina Patel to share the report with your new key. She can already read it.', [('Import key backup', 'KeyImport'), ('Ask Mina', None)], 1.05, h=640, wrong=True)
    s = app(d, pg, 'Info', 'Report, waiting for an answer', *X(4, 1), gap=20)
    report_head(d, s, 'Finding', at=1, rid='0235', title=R['0235'][0], sev=('Low', '3.7'), notes=['12 Oct, 09:02', 'Question sent 14 Oct', None, None, None])
    a, b = split(d, s)
    move(d, b, 'Waiting for Alex\u2019s answer', 'You asked which headers were visible. If there is no answer by 28 October your team can close the report as incomplete. Alex can send new evidence later, and only your team can reopen it.', [('Read the question', 'Conversation', 'quiet', 'state')])
    s = section(d, a, 'What you asked')
    d.t(s, 'Which response headers showed the build number, and on which path?', 'body', w='fill')
    d.t(s, 'Sent by Sarah Chen, 14 October. Read by Alex on 15 October.', 'sm', 'inkSoft', w='fill')
