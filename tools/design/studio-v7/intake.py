"""Sending a report and following it as a researcher or guest (SCR-02), with edge states."""
import iso
from data import *
from desk import report_head, section, aside
from kit import *
from public import page


def sealed_for(d, r, changed=False):
    b = d.box(r, 'Sealed for', gap=20, w=404)
    q = d.box(b, 'Who can open this', gap=14, bg='deep', r=16, pad=26)
    d.t(q, 'Who will be able to open this', 'h4', 'onDeep', w='fill')
    for i, n, s_ in (('SC', 'Sarah Chen', 'Defender'),) + ((('JB', 'Jonah Brooks', 'Defender, joined just now'),) if changed else (('MP', 'Mina Patel', 'Defender'),)) + (('Yo', 'You', 'With your recovery file'),):
        z = d.row(q, n, gap=12)
        avatar(d, z, i, 36, 'deep2', 'onDeep')
        c = d.box(z, 'Name', gap=0)
        d.t(c, n, 'uiM', 'onDeep', w='fill')
        d.t(c, s_, 'cap', 'onDeepSoft', w='fill')
    d.t(q, 'BugBountyTracker is not on this list. We store it and cannot read it.', 'sm', 'onDeepSoft', w='fill')
    q = aside(d, b, 'What we can see')
    d.t(q, 'The program, the affected system, the problem type, your suggested severity, and dates.', 'sm', 'inkSoft', w='fill')
    return b


def compose(d, pg, key, title, xy, mode=None):
    c = page(d, pg, key, title, xy)
    if mode == 'offline':
        note(d, c, 'You are offline. Keep writing.', 'The draft is saved in this browser only. You can send it when you are connected again.', 'wait')
    if mode == 'key':
        note(d, c, 'The team changed while you were writing.', 'Mina Patel left and Jonah Brooks joined. Your report will be sealed to the people listed now. Nothing was sent yet.', 'wait', 'Looks right', dest='Compose')
    if mode == 'errors':
        note(d, c, 'Two things are missing before you can send.', 'Everything you wrote is still here.', 'bad')
    if mode == 'fail':
        note(d, c, 'Your report was not sent.', 'This browser ran out of memory while sealing the 24 MB video. Close other tabs, or remove the video and describe it instead.', 'bad', 'Try again', dest='Seal1')
    r = d.row(c, 'Body', gap=48, align='min')
    a = d.box(r, 'Report form', gap=24, bg='white', r=20, pad=[36, 40, 36, 40])
    d.t(a, 'Report to Northstar Labs', 'h2', w='fill')
    q = d.row(a, 'Where and what', gap=16, align='min')
    field(d, q, 'Affected system', 'api.northstar.example', trail='down')
    field(d, q, 'Kind of problem', 'Access control', trail='down')
    field(d, a, 'How serious do you think it is?', 'High, 8.1', trail='down', help='The team can read this and sets the final score. They have to tell you why if it differs.')
    field(d, a, 'Title', '' if mode == 'errors' else T241, err='Add a title. Only the team will be able to read it.' if mode == 'errors' else None)
    field(d, a, 'What happens, and why it matters', 'Changing workspace_id in the export request returns another workspace\u2019s export metadata. Membership is never checked.', h=110)
    field(d, a, 'Steps to reproduce', '' if mode == 'errors' else '1. Create workspaces A and B with two test accounts.\n2. Signed in to A, request /api/exports?workspace_id=B.\n3. The response contains B\u2019s metadata.', h=128, err='Add at least one step. The team will repeat these, and so will you when it is fixed.' if mode == 'errors' else None)
    q = d.box(a, 'Proof', gap=8)
    d.t(q, 'Proof', 'smM')
    files = [('evidence-request.txt', '4 KB', None), ('response-comparison.txt', '2 KB', None)]
    if mode == 'big':
        files.append(('screen-recording.mov', '61 MB', 'Too large. The limit is 25 MB a file. Trim it, or send the few seconds that matter.'))
    if mode == 'fail':
        files.append(('screen-recording.mp4', '24 MB', None))
    for n, sz, e in files:
        z = d.row(q, n, gap=12, bg='emberSoft' if e else 'tint', r=10, pad=[4, 6, 4, 16])
        icon(d, z, 'warn' if e else 'file', 'ember' if e else 'teal', 20)
        k = d.box(z, 'File', gap=0, pad=[7, 0, 7, 0])
        d.t(k, n + ', ' + sz, 'uiM', w='fill')
        if e:
            d.t(k, e, 'sm', 'ember', w='fill')
        w = d.row(z, 'Remove', w=44, h=44, just='center')
        icon(d, w, 'x', 'inkSoft', 18)
    if len(files) < 3:
        z = d.row(q, 'Add file', gap=10, h=52, r=10, line='lineStrong', dashes=[6, 6], just='center')
        icon(d, z, 'clip', 'teal', 18)
        d.t(z, 'Add a file, up to 25 MB. One of three left.', 'uiM', 'teal')
    q = d.row(a, 'Human check', gap=12, bg='tint', r=10, pad=[14, 16, 14, 16])
    icon(d, q, 'check', 'teal', 20, 2.2)
    d.t(q, 'Checked that you are a person. No puzzle needed.', 'ui', w='fill')
    q = d.row(a, 'Send', gap=14, pad=[8, 0, 0, 0])
    off = mode in ('offline', 'big')
    z = btn(d, q, 'Seal and send', 'off' if off else 'primary', 'lock', h=52)
    if not off:
        d.go(z, 'ComposeErrors' if mode == 'errors' else 'Seal1', 'state')
    d.t(q, {'offline': 'Available when you are back online', 'big': 'Remove or replace the large file first'}.get(mode, 'Saved in this browser a moment ago'), 'sm', 'inkSoft')
    sealed_for(d, r, mode == 'key')


def intake(d, pg, X):
    c = page(d, pg, 'Access', 'Choose how to report', X(0))
    d.t(c, 'How do you want to report?', 'h1')
    r = d.row(c, 'Choices', gap=0, align='min', bg='sheet', r=20, clip=True)
    for i, (t, b, pts, l, dest, sc) in enumerate((('Without an account', 'You get a private link and a recovery file. Nothing ties the report to your name unless you add it.', ('Lose the file and you lose access', 'Good for a single report'), 'Continue without an account', 'Compose', iso.sealed), ('With an account', 'All your reports in one place, on any device where you import your key.', ('Asks for your email', 'Good if you report often'), 'Sign in or create one', 'SignIn', iso.tray))):
        q = d.box(r, t, gap=16, pad=[40, 48, 48, 48], line='line', sides=[0, 0, 0, i])
        z = d.row(q, 'Picture', h=270, w='fill')
        sc(d, z, .84 if i else .8, **({'items': 3} if i else {}))
        d.t(q, t, 'h3', w='fill')
        d.t(q, b, 'body', 'inkSoft', w='fill')
        for x in pts:
            z = d.row(q, x, gap=10)
            icon(d, z, 'info' if 'Lose' in x or 'Asks' in x else 'check', 'teal', 18)
            d.t(z, x, 'ui', w='fill')
        z = btn(d, q, l, 'quiet' if i else 'primary', h=52)
        d.go(z, dest, 'page')
    compose(d, pg, 'Compose', 'Write the report', X(1))
    for j, (k, t, m) in enumerate((('ComposeErrors', 'Edge: something is missing', 'errors'), ('ComposeBig', 'Edge: file too large', 'big'), ('ComposeKey', 'Edge: recipients changed', 'key'), ('ComposeOffline', 'Edge: offline', 'offline'), ('SealFail', 'Edge: sealing failed', 'fail'))):
        compose(d, pg, k, t, X(j, 1), m)

    for i, (h, b) in enumerate((('Sealing your report.', 'Your words are being turned into something only three people can open.'), ('Almost sealed.', 'Each file gets its own lock.'), ('Sealed. Sending.', 'What leaves your browser now is unreadable to everyone in between.'))):
        s = d.screen(pg, 'Seal%d' % (i + 1), 'Sealing, step %d' % (i + 1), *X(2 + i), fixed=True, bg='canvas')
        r = d.row(s, 'Sealing', gap=72, h='fill', pad=[0, 120, 0, 120])
        iso.sealed(d, r, 1.5, i)
        c = d.box(r, 'Words', gap=14)
        d.t(c, h, 'h1', w='fill', name='Headline')
        z = d.box(c, 'Detail space', h=60)  # two lines always, so the bar never moves mid-morph
        d.t(z, b, 'lead', 'inkSoft', w='fill', name='Detail')
        q = d.box(c, 'Progress', None, w=440, h=10, bg='tint2', r=3)
        d.rect(q, 0, 0, (150, 300, 440)[i], 10, 'action', 3, 'Done')
        d.auto('Seal%d' % (i + 1), ('Seal2', 'Seal3', 'Receipt')[i], (500, 500, 700)[i], 'seal' if i < 2 else 'page')

    for key, title, xy, gate_ in (('Receipt', 'Sent: save your way back', X(5), False), ('ReceiptGate', 'Edge: leaving without the file', X(5, 1), True)):
        c = page(d, pg, key, title, xy, h=900, fixed=gate_)
        r = d.row(c, 'Receipt', gap=72, bg='sheet', r=20, pad=[48, 72, 48, 64])
        iso.key(d, r, 1.05)
        q = d.box(r, 'Words', gap=16)
        d.t(q, 'Report 0241 is sent. Now save your way back.', 'h2', w='fill')
        d.t(q, 'This file is the only thing that opens your report again. We do not have a copy and cannot make another.', 'body', 'inkSoft', w='fill')
        field(d, q, 'Choose a passphrase for the file', '\u2022' * 18, trail='eye')
        a = d.row(q, 'Actions', gap=12)
        z = btn(d, a, 'Download recovery file', 'primary', 'download', h=52)
        d.go(z, 'TrackGuest', 'page')
        z = btn(d, a, 'Continue', 'quiet', h=52)
        d.go(z, 'ReceiptGate', 'dialog')
        pairs(d, c, [('What happens next', 'Someone replies by 20 October, 11:41. You do not need to keep this page open.'), ('Where to look', 'Your private link, or the recovery file from any device.')], 190, 'ui', 14)
        if gate_:
            s = d.screens[key]['id']
            scrim(d, s)
            q = dialog(d, s, 'Leave without the recovery file?')
            d.t(q, 'If you close this tab you will not be able to read replies or confirm the fix. The team will still get your report.', 'ui', 'inkSoft', w='fill')
            actions(d, q, [('Download the file', 'TrackGuest', 'primary', 'page'), ('Leave without it', 'Landing', 'quiet', 'page')])

    # follow-up
    s = app(d, pg, 'TrackGuest', 'Researcher: follow your report', *X(6), who='researcher', active='My reports', gap=20)
    report_head(d, s, tabs=False, who='researcher')
    r = d.row(s, 'Body', gap=28, align='min')
    a = section(d, r, 'Conversation with Northstar Labs')
    for ini, n, tm, tx in (('SC', 'Sarah Chen', '17 Oct, 15:32', 'Confirmed on our side. Thank you for using your own accounts.'), ('SC', 'Sarah Chen', '19 Oct, 14:22', 'The fix is live in v0.8.4. Could you run your original steps again?')):
        z = d.row(a, 'Message', gap=14, align='min')
        avatar(d, z, ini, 36)
        c = d.box(z, 'Words', gap=3)
        h_ = d.row(c, 'By', gap=10)
        d.t(h_, n, 'uiB')
        d.t(h_, tm, 'cap', 'inkSoft')
        d.t(c, tx, 'body', w='fill')
    q = d.row(a, 'Input', bg='tint', r=12, pad=[14, 16, 14, 16], h=84, align='min')
    d.t(q, 'Write to the team', 'ui', 'inkSoft')
    btn(d, a, 'Send', 'quiet', 'lock')
    b = d.box(r, 'Your move column', gap=20, w=404)
    from desk import move
    move(d, b, 'Your turn: is it fixed?', 'Northstar says v0.8.4 closes this. Run your steps again before 2 November.', [('Start the retest', 'Retest', 'primary', 'page')])
    q = aside(d, b, 'Your access')
    d.t(q, 'Recovery file saved on 17 October.', 'ui', w='fill')
    z = btn(d, q, 'Withdraw this report', 'plain')
    d.go(z, 'Withdraw', 'dialog')

    s = app(d, pg, 'Withdraw', 'Edge: withdraw a report', *X(6, 1), who='researcher', active='My reports', fixed=True, gap=20)
    report_head(d, s, tabs=False, who='researcher', at=1, sev=('Unscored', None), notes=['17 Oct, 11:41', '17 Oct, 15:20', None, None, None])
    scrim(d, s)
    q = dialog(d, s, 'Withdraw this report?')
    d.t(q, 'The team keeps what you already sent, but the report closes for good. It cannot be reopened. If you only want to add something, reply instead.', 'ui', 'inkSoft', w='fill')
    actions(d, q, [('Withdraw report', 'MyReportsEmpty', 'danger', 'page'), ('Keep it open', 'TrackGuest', 'quiet')])

    s = app(d, pg, 'MyReports', 'Researcher: my reports', *X(7), who='researcher', active='My reports', gap=34)
    h = head(d, s, 'One fix is waiting for your retest.', 'Northstar Labs, before 2 November.', 'h2')
    z = btn(d, h, 'New report', 'primary', 'plus')
    d.go(z, 'Directory', 'page')
    sh = d.box(s, 'Sheet', bg='white', r=14, clip=True)
    for rid, t, org, tr, st in (('0241', T241, 'Northstar Labs', (3, 0, None), 'Your turn'), ('0088', 'Rate limit missing on login codes', 'Larkspur Pay', (1, 0, None), 'They are reading it'), ('0062', 'Open redirect after sign-out', 'Orbitkit', (4, 0, 'verified'), 'You verified the fix'), ('0047', 'Verbose errors on upload', 'Fieldnote', (4, 0, 'timeout'), 'Closed, never retested')):
        r = d.row(sh, rid, gap=24, pad=[17, 24, 17, 24], line='line', sides=[0, 0, 1, 0])
        d.t(r, rid, 'monoM', 'inkSoft', w=52)
        c = d.box(r, 'What', gap=2)
        d.t(c, t, 'uiB', w='fill')
        d.t(c, org, 'cap', 'inkSoft', w='fill')
        track(d, r, 220, *tr)
        d.t(r, st, 'smM', 'honey' if st == 'Your turn' else 'inkSoft', w=190)
        if rid == '0241':
            d.go(r, 'TrackGuest', 'carry')
    s = app(d, pg, 'MyReportsEmpty', 'Edge: nothing reported yet', *X(7, 1), who='researcher', active='My reports')
    head(d, s, 'My reports')
    state(d, s, iso.envelope, 'Nothing here yet.', 'Reports you send while signed in appear here with their full path. Sent one without an account? Import its recovery file to add it.', [('Find a program', 'Directory'), ('Import recovery file', 'Restore')], 1.2, h=560)
    c = page(d, pg, 'LinkInvalid', 'Edge: private link not valid', X(8, 1))
    state(d, c, iso.gate, 'This private link does not open anything.', 'It may have been replaced when you restored access, or part of it was cut off. Your recovery file still works.', [('Use recovery file', 'Restore'), ('Go to the start', 'Landing')], 1.1, h=600)
    c = page(d, pg, 'IntakeFull', 'Edge: program storage full', X(8))
    state(d, c, iso.tank, 'Northstar cannot take new reports today.', 'Their storage is full. Your draft is safe in this browser and we have alerted the owner. If people are being harmed now, email security@northstar.example.', [('Remind me tomorrow', None), ('Back to the program', 'Program')], 1.1, h=600)
