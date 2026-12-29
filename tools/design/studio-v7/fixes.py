"""Fix, deploy, retest and closure (SCR-04, SCR-05, SCR-08) with their edge states."""
import iso
from data import *
from desk import finding, facts, move, report_head, section, aside, split, base_report
from kit import *

ACC = dict(at=1, notes=['17 Oct, 11:41', 'Accepted 17 Oct', 'Due 15 Jan', None, None])
LINKED = dict(at=2, notes=['17 Oct, 11:41', '17 Oct, 15:20', 'Commit linked', None, None])
FAILED = dict(at=2, loops=1, notes=['17 Oct, 11:41', '17 Oct, 15:20', 'Attempt 2', None, None])


def over(d, pg, key, title, xy, hk, dt, ds, close, w=620):
    s = base_report(d, pg, key, title, xy, **hk)
    a, b = split(d, s)
    finding(d, a)
    scrim(d, s)
    return drawer(d, s, dt, ds, w, close)


def tabs2(d, p, items, on, dests):
    r = d.row(p, 'Choice', gap=2, bg='tint2', r=11, pad=3)
    for l, q in zip(items, dests):
        x = d.row(r, l, h=44, r=8, bg='white' if l == on else None, just='center')
        d.t(x, l, 'smM', 'ink' if l == on else 'inkSoft')
        if l != on:
            d.go(x, q, 'state')


def commit_card(d, p, bad=False):
    c = d.row(p, 'Commit', gap=16, bg='emberSoft' if bad else 'tint', r=14, pad=[14, 18, 14, 18])
    icon(d, c, 'commit', 'ember' if bad else 'teal', 22)
    q = d.box(c, 'What', gap=2)
    d.t(q, 'Check workspace membership before export', 'uiB', w='fill')
    d.t(q, '9b07d3e by Mina Patel, 19 October, 13:41', 'sm', 'inkSoft', w='fill')
    return c


def radio(d, p, title, body, on=False, dest=None):
    r = d.row(p, 'Option / ' + title, gap=14, align='min', bg='tint' if on else None, line='action' if on else 'line', lw=2 if on else 1, r=12, pad=[14, 16, 14, 16])
    b = d.row(r, 'Mark', w=22, h=22, r=11, bg='white', line='action' if on else 'lineStrong', lw=2 if on else 1.5, just='center')
    if on:
        d.rect(b, 0, 0, 10, 10, 'action', 5, 'Chosen')
    c = d.box(r, 'Words', gap=2)
    d.t(c, title, 'uiB', w='fill')
    d.t(c, body, 'sm', 'inkSoft', w='fill')
    if dest:
        d.go(r, dest, 'state')
    return r


def fixes(d, pg, X):
    # step 1: propose
    for key, title, xy, big in (('FixSnapshot', 'Link a fix: configuration', X(1), False), ('SnapshotBig', 'Edge: snapshot too large', X(2, 1), True)):
        w = over(d, pg, key, title, xy, ACC, 'Link the fix', 'For changes that live outside your code, such as a CDN or firewall rule.', 'ReportAccepted')
        tabs2(d, w, ('Code commit', 'Configuration'), 'Configuration', ('ProposeFix', None))
        c = d.box(w, 'Snapshot', bg='tint', r=12, pad=[14, 18, 14, 18], h=250, line='ember' if big else None, lw=2)
        d.t(c, 'location /api/exports {\n  auth_request      /authz/workspace;\n  auth_request_set  $ws $upstream_http_x_workspace;\n  proxy_set_header  X-Workspace $ws;\n  proxy_pass        http://exports;\n}', 'mono', w='fill')
        if big:
            note(d, w, 'This snapshot is 212 KB. The limit is 160 KB.', 'Paste only the block that changed. Remove any secrets before you attach it.', 'bad')
        else:
            pairs(d, w, [('Size', '1.2 KB of 160 KB'), ('Fingerprint', 'a41c 77e0 9d3b 5f12'), ('Readable by', 'Alex and 2 defenders')])
        field(d, w, 'What changed, shared with Alex', 'Exports are checked at the proxy.', h=84)
        d.box(w, 'Spring', None, h='fill')
        actions(d, w, [('Seal and link', None if big else 'ReportLinked', 'off' if big else 'primary', 'drawerOut'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    # step 2: deploy
    s = app(d, pg, 'ReportLinked', 'Report, fix linked: confirm deploy', *X(2), gap=20)
    report_head(d, s, **LINKED)
    a, b = split(d, s)
    move(d, b, 'Tell Alex when it is live', 'A merged commit is not a fix yet. Confirm where and when it was deployed and we ask Alex to retest that exact version.', [('Confirm deployment', 'Deploy'), ('Withdraw this fix', 'WithdrawWhy', 'quiet')])
    q = section(d, a, 'Fix attempt 1')
    commit_card(d, q)
    d.t(q, 'Exports now check workspace membership.', 'body', w='fill')
    finding(d, a)
    facts(d, b)
    w = over(d, pg, 'Deploy', 'Confirm deployment', X(3), LINKED, 'Where is the fix running?', 'Alex will test exactly this version.', 'ReportLinked')
    r = d.row(w, 'Where', gap=14, align='min')
    field(d, r, 'Environment', 'Production', trail='down')
    field(d, r, 'Version', 'v0.8.4')
    r = d.row(w, 'When', gap=14, align='min')
    field(d, r, 'Deployed on', '19 Oct 2026')
    field(d, r, 'Time, UTC', '14:22')
    field(d, w, 'Anything Alex should know?', 'Same accounts as before will work. Please repeat step 2.', h=84)
    note(d, w, 'Alex gets 14 days to retest.', 'If the time runs out the report can only close as unverified.', 'info')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Ask for a retest', 'Report', 'primary', 'drawerOut'), ('Cancel', 'ReportLinked', 'quiet', 'drawerOut')])

    # step 3: retest, researcher's side
    def rs(key, title, xy, mode):
        s = app(d, pg, key, title, *xy, who='researcher', active='My reports', gap=20)
        report_head(d, s, tabs=False, who='researcher')
        r = d.row(s, 'Body', gap=28, align='min')
        a = section(d, r, 'Does v0.8.4 fix it?')
        if mode == 'changed':
            note(d, a, 'The team withdrew this version while you were testing.', 'Attempt 1 is no longer the one to check. We will email you when the next version is live. Your notes are kept.', 'wait')
        d.t(a, 'Run your original steps against production, then tell the team what you saw. Your answer is signed with your key.', 'ui', 'inkSoft', w='fill')
        x = d.row(a, 'Answer', gap=14, align='min')
        radio(d, x, 'It is fixed', 'The request is now refused', mode == 'ok', 'RetestPass' if mode != 'ok' else None)
        radio(d, x, 'It still happens', 'You could reproduce it again', mode == 'bad', 'RetestFail' if mode != 'bad' else None)
        if mode == 'bad':
            field(d, a, 'What did you see?', 'Export is refused, but /api/exports/recent still lists workspace B.', h=84)
            field(d, a, 'Attach the response', 'recent-exports.txt, 3 KB', ic='clip', trail='x')
        elif mode == 'ok':
            field(d, a, 'What did you see?', '403 Forbidden for workspace B. My own workspace still exports.', h=84)
        else:
            field(d, a, 'What did you see?', 'Describe the response you got', ph=True, h=84)
        z = d.row(a, 'Actions', gap=12)
        if mode in ('ok', 'bad'):
            q = btn(d, z, 'Sign and send: fixed' if mode == 'ok' else 'Sign and send: not fixed', 'primary', 'key')
            d.go(q, 'Verified' if mode == 'ok' else 'RetestSent', 'carry')
        else:
            btn(d, z, 'Sign and send', 'off')
        q = btn(d, z, 'I cannot test this now', 'quiet')
        b = d.box(r, 'Reference', gap=20, w=404)
        q = aside(d, b, 'Your original step 2')
        d.t(q, REQ, 'mono', w='fill')
        q = aside(d, b, 'What the team changed')
        d.t(q, 'Exports now check workspace membership.', 'ui', w='fill')
        d.t(q, 'v0.8.4, production, 19 October, 14:22 UTC', 'sm', 'inkSoft', w='fill')
    rs('Retest', 'Researcher: retest', X(4), None)
    rs('RetestPass', 'Researcher: it is fixed', X(5), 'ok')
    rs('RetestFail', 'Researcher: it still happens', X(6), 'bad')
    rs('RetestChanged', 'Edge: version withdrawn mid-test', X(4, 1), 'changed')

    s = app(d, pg, 'RetestSent', 'Researcher: failed retest sent', *X(6, 1), who='researcher', active='My reports', gap=20)
    report_head(d, s, tabs=False, who='researcher', **{**FAILED, 'notes': ['17 Oct', '17 Oct', 'Back with the team', None, None]})
    state(d, s, iso.returned, 'Back to the team, with your evidence.', 'The report is open again. The failed attempt stays on the record, and the next fix will need its own retest. We will email you when it is live.', [('Read the conversation', 'TrackGuest'), ('My reports', 'MyReports')], 1)

    s = app(d, pg, 'ReportFailed', 'Report, retest failed', *X(7), gap=20)
    report_head(d, s, **FAILED)
    a, b = split(d, s)
    move(d, b, 'The first fix did not hold', 'Alex could still list workspace B through a second route. Link a new fix to start attempt 2.', [('Link another fix', 'ProposeFix2'), ('Reply to Alex', 'Conversation', 'quiet', 'state')])
    q = section(d, a, 'What Alex saw in v0.8.4')
    d.t(q, 'Export is refused, but /api/exports/recent still lists workspace B.', 'body', w='fill')
    c = d.box(q, 'Response', bg='emberSoft', r=12, pad=[14, 18, 14, 18])
    d.t(c, 'GET /api/exports/recent HTTP/1.1\n\nHTTP/1.1 200 OK\n[{ "workspace_id": "B", "file": "q3.csv" }]', 'mono', w='fill')
    d.t(q, 'Signed by Alex Rivera on 21 October, 10:07.', 'sm', 'inkSoft', w='fill')
    facts(d, b)
    s = app(d, pg, 'FixHistory', 'Report, fix attempts', *X(9), gap=20)
    report_head(d, s, 'Fixes', at=3, loops=1, notes=['17 Oct', '17 Oct', 'v0.8.5, 22 Oct', 'Closes 5 Nov', None])
    a, b = split(d, s)
    for n, ttl, st, kd, rows in ((2, 'Attempt 2', 'Waiting on retest', 'honey', [('Commit', 'c51e8aa, scope recent exports'), ('Running', 'v0.8.5 in production since 22 October, 11:05'), ('Retest', 'Alex has until 5 November')]),
                                 (1, 'Attempt 1', 'Failed', 'ember', [('Commit', '9b07d3e, check workspace membership'), ('Running', 'v0.8.4 in production since 19 October, 14:22'), ('Retest', 'Alex: still lists workspace B, 21 October')])):
        q = section(d, a, ttl)
        chip(d, q, st, kd)
        pairs(d, q, rows, 110, 'ui')
    move(d, b, 'Alex is retesting v0.8.5', 'Attempt 1 failed, so this version needs its own answer.', [('See the retest Alex gets', 'Retest', 'quiet', 'page')])
    facts(d, b, False)

    s = app(d, pg, 'Verified', 'Closed: verified by the researcher', *X(10), gap=20)
    report_head(d, s, at=4, loops=1, end='verified', notes=['17 Oct', '17 Oct', 'v0.8.5', 'Passed 23 Oct', '23 Oct, 16:40'], tabs=True)
    r = d.row(s, 'Outcome', gap=64, bg='sheet', r=20, pad=[44, 72, 44, 56])
    iso.seated(d, r, .95)
    c = d.box(r, 'Words', gap=14)
    d.t(c, 'Fixed, and Alex proved it.', 'h2', w='fill')
    d.t(c, 'Alex repeated the original steps against v0.8.5 and was refused. The signed result is part of the record.', 'body', 'inkSoft', w='fill', maxWidth=520)
    pairs(d, c, [('Verified by', 'Alex Rivera, who did not write the fix'), ('Version', 'v0.8.5 in production'), ('Took', '6 days and 2 attempts')], 120, 'ui')
    actions(d, c, [('Create closure record', 'Export', 'primary', 'dialog'), ('Reopen', 'ReopenWhy', 'quiet', 'drawer')])

    # other ways to close
    for key, title, xy, miss in (('InternalVerify', 'Record your own retest', X(7, 1), False), ('InternalNoAuthor', 'Edge: authorship not answered', X(8, 1), True)):
        w = over(d, pg, key, title, xy, dict(at=3), 'Record your own retest', 'Use this when your team tested the fix instead of Alex.', 'Report')
        d.t(w, 'Did you write this fix?', 'smM')
        radio(d, w, 'No, someone else wrote it', 'The record will say an independent teammate tested it.')
        radio(d, w, 'Yes, I wrote it', 'You can still record the result. The record will say so plainly.', not miss)
        if miss:
            q = d.row(w, 'Error', gap=8)
            icon(d, q, 'warn', 'ember', 18)
            d.t(q, 'Choose one. Readers of the record need to know who tested whose work.', 'sm', 'ember', w='fill')
        field(d, w, 'What you did and what you saw', 'Repeated all three steps with two test accounts. Workspace B now returns 403.', h=100)
        note(d, w, 'This closes as \u201cVerified by your team\u201d.', 'It is shown differently from a researcher\u2019s retest, everywhere.', 'info')
        d.box(w, 'Spring', None, h='fill')
        actions(d, w, [('Record and close', None if miss else 'ClosedInternal', 'off' if miss else 'primary', 'drawerOut'), ('Cancel', 'Report', 'quiet', 'drawerOut')])
    s = app(d, pg, 'ClosedInternal', 'Closed: verified by the team', *X(9, 1), gap=20)
    report_head(d, s, at=4, end='verified', notes=['17 Oct', '17 Oct', 'v0.8.4', 'Passed 24 Oct', 'By your team'])
    note(d, s, 'Verified by Mina Patel, who also wrote the fix.', 'An independent retest was not recorded. If Alex sends new evidence, your team can reopen the report.', 'info')
    a, b = split(d, s)
    finding(d, a)
    facts(d, b)
    s = app(d, pg, 'ClosedTimeout', 'Closed: never retested', *X(10, 1), gap=20)
    report_head(d, s, at=4, end='timeout', notes=['17 Oct', '17 Oct', 'v0.8.4', 'No answer by 2 Nov', '3 Nov'])
    note(d, s, 'This report closed without a retest. It does not count as fixed.', 'Sarah Chen\u2019s reason: Alex did not answer two reminders. The change is live and we plan to test it ourselves.', 'wait', 'Record a retest now', dest='InternalVerify', d2='drawer')
    a, b = split(d, s)
    finding(d, a)
    facts(d, b)
    s = base_report(d, pg, 'RetestRace', 'Edge: Alex answered first', X(5, 1), at=2, loops=1, notes=['17 Oct', '17 Oct', 'Attempt 2', None, None])
    a, b = split(d, s)
    finding(d, a)
    scrim(d, s)
    q = dialog(d, s, 'Alex answered a moment before you.')
    d.t(q, 'You were closing this report as unverified. Alex\u2019s failed retest arrived first, so the report is open again and your closure was not saved.', 'ui', 'inkSoft', w='fill')
    actions(d, q, [('Read what Alex saw', 'ReportFailed'), ('Back to reports', 'Queue', 'quiet', 'page')])

    w = over(d, pg, 'Outcomes', 'Close without a fix', X(11), dict(at=1, sev=('Unscored', None)), 'Close without a fix', 'Alex sees the outcome and your reason.', 'ReportNew')
    radio(d, w, 'Already reported', 'Links this to the first report and credits both.', True)
    radio(d, w, 'Not a vulnerability, or out of scope', 'Say what you checked, so Alex can answer.')
    radio(d, w, 'Accept the risk', 'Needs an owner, a reason and a review date.', dest='RiskAccept')
    radio(d, w, 'Spam', 'Closes silently. An owner can undo it.')
    field(d, w, 'First report', '0198  Export endpoint skips membership check', trail='search')
    field(d, w, 'Reason, shared with Alex', 'Same missing check, reported on 2 September.', h=84)
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Close as already reported', 'ClosedDuplicate', 'primary', 'drawerOut'), ('Cancel', 'ReportNew', 'quiet', 'drawerOut')])
    s = app(d, pg, 'ClosedDuplicate', 'Closed: already reported', *X(12), gap=20)
    report_head(d, s, at=1, end='stopped', sev=('Unscored', None), notes=['17 Oct, 11:41', 'Closed as a duplicate', None, None, None])
    note(d, s, 'First reported on 2 September as 0198.', 'Alex can see that an earlier report exists, but not who sent it.', 'link' if False else 'info', 'Open 0198', dest='Report', d2='carry')
    a, b = split(d, s)
    finding(d, a)
    facts(d, b, False)
    w = over(d, pg, 'RiskAccept', 'Accept the risk', X(11, 1), ACC, 'Accept this risk', 'Only an owner can do this. The report closes as accepted, not as fixed.', 'ReportAccepted')
    field(d, w, 'Why is this acceptable?', 'The legacy export service is switched off on 30 November. Until then it is limited to staff accounts.', h=110, help='Only your team can read this.')
    r = d.row(w, 'Review', gap=14, align='min')
    field(d, r, 'Review again on', '30 Nov 2026')
    field(d, r, 'Reminder goes to', 'Sarah Chen', trail='down')
    note(d, w, 'We will ask for your authenticator code next.', None, 'lock')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Continue', 'StepUp', 'primary', 'dialog'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    # export (optional P2)
    for key, title, xy, off in (('Export', 'Create a closure record', X(13), False), ('ExportOff', 'Edge: closure record not ready', X(12, 1), True)):
        s = base_report(d, pg, key, title, xy, at=4, loops=1, end='verified', notes=['17 Oct', '17 Oct', 'v0.8.5', 'Passed 23 Oct', '23 Oct'])
        a, b = split(d, s)
        finding(d, a)
        scrim(d, s)
        q = dialog(d, s, 'Create a closure record', 620, 110)
        if off:
            r = d.row(q, 'Not ready', gap=24)
            iso.calendar(d, r, .5)
            d.t(r, 'The history checkpoint for this report has not been signed yet. It happens every hour, next at 17:00. Records made before that could not be checked by anyone else.', 'ui', 'inkSoft', w='fill')
            actions(d, q, [('Email me when it is ready', None), ('Close', 'Verified', 'quiet')])
            continue
        d.t(q, 'A signed summary you can share with a customer or auditor. It never includes the finding, the evidence or the conversation.', 'ui', 'inkSoft', w='fill')
        for t, b_, on in (('Outcome, dates and severity', 'Always included', True), ('Affected system', 'api.northstar.example', False), ('Commit', 'c51e8aa', False)):
            r = d.row(q, t, gap=14, pad=[10, 0, 10, 0], line='line', sides=[0, 0, 1, 0])
            c = d.box(r, 'Words', gap=1)
            d.t(c, t, 'uiM', w='fill')
            d.t(c, b_ if on else b_ + ', hidden', 'sm', 'inkSoft', w='fill')
            z = d.row(r, 'Switch target', w=48, h=44, just='center')
            z = d.row(z, 'Switch', w=46, h=28, r=8, bg='action' if on else 'lineStrong', pad=3, just='max' if on else 'min')
            d.box(z, 'Thumb', None, w=22, h=22, r=6, bg='onAction' if on else 'white')
        actions(d, q, [('Download PDF', 'Verified'), ('Download JSON', 'Verified', 'quiet'), ('Cancel', 'Verified', 'plain')])
