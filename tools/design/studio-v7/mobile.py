"""390 px screens. Picture first on public pages, one task per screen in the product."""
import iso
from data import *
from kit import *

W = 390
GROWS = set()  # screens that scroll: their content hugs instead of filling 844 px


def m(d, pg, key, title, xy, bg='canvas', fixed=True, pad=(0, 0, 0, 0), gap=0, h=844):
    s = d.screen(pg, key, title, *xy, w=W, h=h, bg=bg, fixed=fixed, pad=list(pad), gap=gap)
    if not fixed:
        GROWS.add(s)
    return s


def bar(d, s, title=None, back=None, deep=True, tap=None):
    r = d.row(s, 'Capsule', gap=8, w=W - 24, h=56, bg='deep', r=14, pad=[0, 6, 0, 14 if not back else 4])
    if back:
        q = d.row(r, 'Back', w=44, h=44, just='center')
        icon(d, q, 'back', 'onDeep', 20)
        d.go(q, back, 'back')
    else:
        logo(d, r, 'onDeep', 22)
    q = d.row(r, 'Title', gap=6, h=44)
    d.t(q, title or 'BugBountyTracker', 'uiB', 'onDeep', w=None if tap else 'fill')
    if tap:
        icon(d, q, 'down', 'onDeepSoft', 16)
        d.go(q, tap, 'menu')
    return r


def top(d, s, title=None, back=None, ic='menu', dest='MMenu', tap=None):
    w = d.box(s, 'Header wrap', pad=[12, 12, 0, 12])
    r = bar(d, w, title, back, tap=tap)
    if ic:
        q = d.row(r, ic.title(), w=44, h=44, just='center')
        icon(d, q, ic, 'onDeep', 20)
        if dest:
            d.go(q, dest, 'state')


def big(d, p, label, dest=None, kind='primary', ic=None, motion='mobile'):
    b = btn(d, p, label, kind, ic, h=52, w='fill')
    if dest:
        d.go(b, dest, motion)
    return b


def mtrack(d, p, *a, w=310, **k):
    c = d.box(p, 'Path', gap=6)
    track(d, c, w, *a, **k)
    r = d.row(c, 'Ends', just='between', w=w)
    d.t(r, 'Reported', 'cap', 'inkSoft')
    d.t(r, 'Closed', 'cap', 'inkSoft')


def body(d, s, gap=18, pad=(24, 20, 24, 20), **k):
    return d.box(s, 'Content', gap=gap, pad=list(pad), h='hug' if s in GROWS else 'fill', **k)


def spring(d, p):
    d.box(p, 'Spring', None, h='fill')


def mstate(d, pg, key, title, xy, scene, h, b, acts, back=None, sc=.86, **sk):
    s = m(d, pg, key, title, xy)
    top(d, s, None, back)
    c = body(d, s, 14)
    spring(d, c)
    scene(d, c, sc, fit=346, **sk)
    d.t(c, h, 'h2', w='fill')
    d.t(c, b, 'body', 'inkSoft', w='fill')
    spring(d, c)
    for i, (l, dest) in enumerate(acts):
        big(d, c, l, dest, 'quiet' if i else 'primary')


def mobile(d, pg, X):
    # public
    s = m(d, pg, 'MLanding', 'Mobile: landing', X(0), fixed=False)
    top(d, s)
    h = d.box(s, 'Picture', None, w=W, h=430)
    iso.stack(d, h, .62, 138, x=3, y=0)
    c = d.box(s, 'Words', gap=16, pad=[0, 20, 40, 20])
    d.t(c, 'Private bug bounty, with proof the fix worked.', 'h2', w='fill')
    d.t(c, 'Sealed in the researcher\u2019s browser. Opened only by your team.', 'body', 'inkSoft', w='fill')
    big(d, c, 'Start a private program', 'MSignIn')
    big(d, c, 'Report a vulnerability', 'MProgram', 'quiet')
    for bg, sc, t, b, ink, soft, kw in (('deep', iso.returned, 'A failed fix goes back.', 'The researcher tests the live change. If it still leaks, the report reopens.', 'onDeep', 'onDeepSoft', {}), ('tint2', iso.people, 'You choose who can read.', 'Up to ten people hold a key. We are not one of them.', 'ink', 'inkSoft', {}), ('sheet', iso.seated, 'Closed means proven.', 'Each closed report says who tested the fix, and when.', 'ink', 'inkSoft', {}), ('tint2', iso.dns, 'Check it without us.', 'Compare a program\u2019s key with the one on its own domain. They must match.', 'ink', 'inkSoft', {}), ('canvas', iso.envelope, 'New to this?', 'Five short steps take you from a finding to a proven fix.', 'ink', 'inkSoft', {})):
        q = d.box(s, t, gap=10, bg=bg, pad=[36, 20, 44, 20])
        sc(d, q, .72, ground='deep2' if bg == 'deep' else 'artShade')
        d.t(q, t, 'h2', ink, w='fill')
        d.t(q, b, 'body', soft, w='fill')
        if t == 'New to this?':
            big(d, q, 'Learn how it works', 'MLearn')
    from trust import mobile_end
    mobile_end(d, s, big)
    s = m(d, pg, 'MMenu', 'Mobile: menu', X(0, 1), bg='deep')
    r = d.row(s, 'Top', pad=[18, 18, 8, 26])
    logo(d, r, 'onDeep', 22)
    d.box(r, 'Space', w='fill', h=1)
    q = d.row(r, 'Close', w=44, h=44, just='center')
    icon(d, q, 'x', 'onDeep', 22)
    d.go(q, 'MLanding', 'state')
    c = body(d, s, 0, (24, 26, 26, 26))
    for l, dest in (('Find a program', 'MProgram'), ('Learn', 'MLearn'), ('For researchers', None), ('Security', None), ('Get back to a report', 'MRestoreWrong')):
        q = d.row(c, l, h=68, line='lineDeep', sides=[0, 0, 1, 0])
        d.t(q, l, 'h3', 'onDeep', w='fill')
        icon(d, q, 'arrow', 'onDeepSoft', 20)
        if dest:
            d.go(q, dest, 'mobile')
    spring(d, c)
    big(d, c, 'Sign in', 'MSignIn', 'deepSolid')
    s = m(d, pg, 'MProgram', 'Mobile: program page', X(1), fixed=False)
    top(d, s, None, 'MLanding')
    c = body(d, s, 16)
    iso.asset(d, c, 'web', 1.7)
    d.t(c, 'Northstar Labs', 'h2', w='fill')
    d.t(c, 'We want to hear about anything that lets one customer reach another customer\u2019s data.', 'body', 'inkSoft', w='fill')
    big(d, c, 'Report a vulnerability', 'MCompose')
    d.t(c, 'You may test', 'h4')
    for x in ('app.northstar.example', 'api.northstar.example', 'docs.northstar.example'):
        r = d.row(c, x, gap=12, pad=[0, 0, 12, 0], line='lineStrong', sides=[0, 0, 1, 0])
        icon(d, r, 'check', 'teal', 20, 2)
        d.t(r, x, 'monoM', w='fill')
    q = d.box(c, 'Promise', gap=10, bg='deep', r=16, pad=24)
    d.t(q, 'Our promise to you', 'h4', 'onDeep', w='fill')
    d.t(q, 'Test in good faith within this scope and we will not take legal action.', 'body', 'onDeep', w='fill')
    d.t(q, 'First reply within 72 hours', 'uiM', 'onDeepSoft', w='fill')

    # report
    for key, title, xy, mode in (('MCompose', 'Mobile: write a report', X(2), None), ('MComposeError', 'Edge: title missing', X(2, 1), 'err'), ('MOffline', 'Edge: offline', X(3, 1), 'off')):
        s = m(d, pg, key, title, xy, fixed=False)
        top(d, s, 'Report to Northstar', 'MProgram', None)
        c = body(d, s, 18)
        if mode == 'off':
            note(d, c, 'You are offline. Keep writing.', 'Your draft stays in this browser.', 'wait')
        field(d, c, 'Affected system', 'api.northstar.example', trail='down')
        field(d, c, 'Title', '' if mode == 'err' else 'Export crosses workspaces', err='Add a title. Only the team can read it.' if mode == 'err' else None)
        field(d, c, 'How serious is it?', 'High, 8.1', trail='down', help='The team sets the final score.')
        field(d, c, 'What happens', 'Changing workspace_id returns another workspace\u2019s exports.', h=100)
        field(d, c, 'Steps to reproduce', '1. Sign in to workspace A.\n2. Request an export with B\u2019s ID.', h=100)
        r = d.row(c, 'Add proof', gap=10, h=52, r=10, line='lineStrong', dashes=[6, 6], just='center')
        icon(d, r, 'clip', 'teal', 18)
        d.t(r, 'Add a photo or file', 'uiM', 'teal')
        r = d.row(c, 'Sealed', gap=10)
        icon(d, r, 'lock', 'teal', 18)
        d.t(r, 'Only Sarah, Mina and you can open it.', 'sm', 'inkSoft', w='fill')
        big(d, c, 'Seal and send', None if mode == 'off' else 'MSeal1', 'off' if mode == 'off' else 'primary', 'lock', 'state')
    for i in range(3):
        s = m(d, pg, 'MSeal%d' % (i + 1), 'Mobile: sealing %d' % (i + 1), X(3 + i))
        c = body(d, s, 14, align=None)
        spring(d, c)
        iso.sealed(d, c, .82, i)
        d.t(c, ('Sealing your report.', 'Almost sealed.', 'Sealed. Sending.')[i], 'h2', w='fill', name='Headline')
        q = d.box(c, 'Progress', None, w=350, h=10, bg='tint2', r=3)
        d.rect(q, 0, 0, (110, 230, 350)[i], 10, 'action', 3, 'Done')
        spring(d, c)
        d.auto('MSeal%d' % (i + 1), ('MSeal2', 'MSeal3', 'MReceipt')[i], (500, 500, 700)[i], 'seal' if i < 2 else 'mobile')
    s = m(d, pg, 'MReceipt', 'Mobile: save your way back', X(6))
    top(d, s, 'Report 0241 sent', None, None)
    c = body(d, s, 14)
    iso.key(d, c, .74)
    d.t(c, 'Save your way back.', 'h2', w='fill')
    d.t(c, 'This file is the only thing that opens your report again. We cannot make another.', 'body', 'inkSoft', w='fill')
    field(d, c, 'Passphrase for the file', '\u2022' * 16, trail='eye')
    spring(d, c)
    big(d, c, 'Save recovery file', 'MTrack', 'primary', 'download')
    big(d, c, 'Continue without it', 'MGate', 'quiet', None, 'state')
    mstate(d, pg, 'MGate', 'Edge: leaving without the file', X(6, 1), iso.key, 'You would lose access.', 'Without the file you cannot read replies or confirm the fix.', [('Save recovery file', 'MTrack'), ('Leave without it', 'MLanding')], 'MReceipt', wrong=True)

    # follow and retest
    def mhead(c, at, loops=0, end=None, t='Export crosses workspaces'):
        d.t(c, t, 'h3', w='fill')
        r = d.row(c, 'Meta', gap=12)
        d.t(r, '0241', 'monoM', 'inkSoft')
        severity(d, r, 'Medium', '6.5')
        mtrack(d, c, at, loops, end)
    s = m(d, pg, 'MTrack', 'Mobile: your turn to retest', X(7))
    top(d, s, 'Your report', 'MLanding', 'bell', None)
    c = body(d, s, 18)
    mhead(c, 3)
    q = d.box(c, 'Your turn', gap=12, bg='white', r=16, pad=20)
    d.t(q, 'Is it fixed?', 'h4', w='fill')
    d.t(q, 'Northstar says v0.8.4 closes this. Run your steps again before 2 November.', 'ui', 'inkSoft', w='fill')
    big(d, q, 'Start the retest', 'MRetest')
    r = d.row(c, 'Message', gap=12, align='min')
    avatar(d, r, 'SC', 36)
    w = d.box(r, 'Words', gap=2)
    d.t(w, 'Sarah Chen', 'uiB')
    d.t(w, 'The fix is live. Could you run your original steps again?', 'ui', w='fill')
    from fixes import radio
    for key, title, xy, on in (('MRetest', 'Mobile: retest', X(8), None), ('MRetestFail', 'Mobile: it still happens', X(9), 'bad')):
        s = m(d, pg, key, title, xy)
        top(d, s, 'Retest v0.8.4', 'MTrack', None)
        c = body(d, s, 14)
        d.t(c, 'Does it still happen?', 'h2', w='fill')
        radio(d, c, 'It is fixed', 'The request is now refused', dest='MDone')
        radio(d, c, 'It still happens', 'You could reproduce it again', on == 'bad', 'MRetestFail' if not on else None)
        if on:
            field(d, c, 'What did you see?', '/api/exports/recent still lists workspace B.', h=100)
        spring(d, c)
        big(d, c, 'Sign and send', 'MFailed' if on else None, 'primary' if on else 'off', 'key' if on else None)
    mstate(d, pg, 'MFailed', 'Mobile: back with the team', X(10), iso.returned, 'Back to the team.', 'The report is open again and your evidence is attached. We will email you when the next fix is live.', [('See my report', 'MTrack')])
    mstate(d, pg, 'MDone', 'Mobile: verified', X(11), iso.seated, 'Fixed, and you proved it.', 'Your signed result closed report 0241. Northstar will credit you as Alex Rivera.', [('See my report', 'MTrack'), ('Find another program', 'MProgram')])

    # team
    s = m(d, pg, 'MSignIn', 'Mobile: sign in', X(12))
    top(d, s, None, 'MLanding', None)
    c = body(d, s, 18)
    d.t(c, 'Welcome back.', 'h2', w='fill')
    field(d, c, 'Work email', 'sarah.chen@northstar.example')
    field(d, c, 'Password', '\u2022' * 12, trail='eye')
    big(d, c, 'Sign in', 'MQueue')
    big(d, c, 'Reset password', None, 'quiet')
    spring(d, c)
    s = m(d, pg, 'MQueue', 'Mobile: reports', X(13), fixed=False)
    top(d, s, 'Northstar Labs', None, 'bell', 'MNotices', 'MSpaces')
    c = body(d, s, 14)
    d.t(c, 'Three reports need you today.', 'h2', w='fill')
    for rid in ('0239', '0246', '0230'):
        t, lab, asset, sev, sc, tr, clock, ck, own, nxt = R[rid]
        q = d.box(c, 'Report ' + rid, gap=10, bg='white', r=14, pad=18)
        d.t(q, t, 'uiB', w='fill')
        r = d.row(q, 'Facts', just='between')
        severity(d, r, sev, sc)
        d.t(r, clock, 'smM', ck)
        track(d, q, 314, *tr)
        d.go(q, 'MReport', 'carry')
    d.t(c, 'Waiting on the researcher: 3', 'uiM', 'teal')
    mstate(d, pg, 'MQueueEmpty', 'Edge: no reports yet', X(13, 1), iso.tray, 'No reports yet.', 'Your program page is live. Reports land here, sealed, and the clock starts.', [('Send a test report', 'MCompose')])
    s = m(d, pg, 'MReport', 'Mobile: read a report', X(14), fixed=False)
    top(d, s, 'Report 0239', 'MQueue', 'more', None)
    c = body(d, s, 18)
    d.t(c, R['0239'][0], 'h3', w='fill')
    r = d.row(c, 'Meta', gap=12)
    severity(d, r, 'Critical', '9.8')
    d.t(r, 'Fix due tomorrow', 'smM', 'ember')
    mtrack(d, c, 1)
    d.t(c, 'The search box on the invoice page passes text straight into a query. Any signed-out visitor can read invoice rows.', 'body', w='fill')
    q = d.box(c, 'Request', bg='tint2', r=12, pad=16)
    d.t(q, 'GET /invoices?q=%27%20OR%201%3D1', 'mono', w='fill')
    q = d.box(c, 'Next', gap=12, bg='white', r=16, pad=20)
    d.t(q, 'Link the change that fixes it', 'h4', w='fill')
    d.t(q, 'Pick it from the recent commits in northstar/api.', 'ui', 'inkSoft', w='fill')
    big(d, q, 'Choose a commit', 'MPick')
    big(d, q, 'Message the researcher', None, 'quiet')
    s = m(d, pg, 'MUnlockWrong', 'Edge: wrong passphrase', X(14, 1))
    top(d, s, 'Report 0239', 'MQueue', None)
    c = body(d, s, 14)
    iso.sealed(d, c, .74)
    d.t(c, 'Unlock your key.', 'h2', w='fill')
    field(d, c, 'Key passphrase', '\u2022' * 14, trail='eye', err='That does not open this key. It is not your account password.')
    spring(d, c)
    big(d, c, 'Unlock', 'MReport')
    big(d, c, 'I lost my passphrase', None, 'quiet')
    mstate(d, pg, 'MRestoreWrong', 'Edge: wrong recovery file', X(7, 1), iso.key, 'This file is for another report.', 'It opens 0212. Look for 0241.bbt-recovery.json in your downloads or password manager.', [('Choose another file', 'MTrack'), ('Go to the start', 'MLanding')], 'MMenu', wrong=True)
    mstate(d, pg, 'MRetestChanged', 'Edge: version withdrawn', X(8, 1), iso.returned, 'Hold off for now.', 'The team withdrew v0.8.4 while you were testing. We will email you when the next version is live.', [('See my report', 'MTrack')], 'MTrack')
    mstate(d, pg, 'MNotFound', 'Edge: page not found', X(1, 1), iso.broken, 'The track stops here.', 'The link may have been cut short. Copy the whole address, including the part after #.', [('Go to the start', 'MLanding'), ('Get back to a report', 'MRestoreWrong')], None, .62)
    mstate(d, pg, 'MError', 'Edge: something broke', X(9, 1), iso.unplugged, 'That is on us.', 'Your answer was not sent. It is still in this browser, so you can try again.', [('Try again', 'MRetestFail')], 'MTrack', .64)

    # 320 px floor
    s = d.screen(pg, 'M320', 'Smallest width: 320', *X(15), w=320, h=700, fixed=False)
    w = d.box(s, 'Header wrap', pad=[10, 10, 0, 10])
    r = d.row(w, 'Capsule', gap=8, h=56, bg='deep', r=14, pad=[0, 6, 0, 14])
    logo(d, r, 'onDeep', 22)
    d.t(r, 'Northstar Labs', 'uiB', 'onDeep', w='fill')
    q = d.row(r, 'Search', w=44, h=44, just='center')
    icon(d, q, 'search', 'onDeep', 20)
    c = d.box(s, 'Content', gap=14, pad=[22, 14, 24, 14])
    d.t(c, 'Three reports need you today.', 'h3', w='fill')
    for rid in ('0239', '0230'):
        t, lab, asset, sev, sc, tr, clock, ck, own, nxt = R[rid]
        q = d.box(c, 'Report ' + rid, gap=10, bg='white', r=14, pad=16)
        d.t(q, t, 'uiB', w='fill')
        severity(d, q, sev, sc)
        track(d, q, 258, *tr)
        d.t(q, clock, 'smM', ck)


def pick_commit(d, pg, X):
    from commits import clist, find
    log = [('Wednesday 21 October', [('4be19f7', 'Use bound parameters in invoice search', 'Jonah Brooks', '15:12'), ('83ad1c5', 'Update invoice footer', 'Ines Costa', '11:20')]),
           ('Tuesday 20 October', [('b20c6d8', 'Speed up the invoice list', 'Jonah Brooks', '17:03')])]
    old = [('9b07d3e', 'Check workspace membership before export', 'Mina Patel', '19 Oct, 13:41')]
    for i, (key, title, on) in enumerate((('MPick', 'Mobile: recent commits', None), ('MPicked', 'Mobile: commit chosen', '4be19f7'))):
        s = m(d, pg, key, title, X(i))
        top(d, s, 'Link the fix', 'MReport', None)
        c = body(d, s, 14, (18, 16, 18, 16))
        find(d, c)
        clist(d, c, on, log, old, 'MPicked' if not on else None, 'Live before the report', 14)
        if on:
            field(d, c, 'Shared with the researcher', 'Searches no longer reach the query.', h=48)
        big(d, c, 'Link 4be19f7' if on else 'Choose a commit', 'MQueue' if on else None, 'primary' if on else 'off')
