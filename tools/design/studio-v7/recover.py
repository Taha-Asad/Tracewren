"""Flows the SRS asks for that round one left out: reasons for reopening and withdrawing, key recovery, researcher re-share,
token replacement with a code, and the protected storage reserve."""
import iso
from data import *
from desk import base_report, facts, finding, move, report_head, section, split
from fixes import FAILED, LINKED, over
from kit import *

LINKED2 = dict(at=2, loops=1, notes=['17 Oct', '17 Oct', 'Attempt 2 linked', None, None])
WHY = 'Only your team can read this. It becomes part of the history.'


def lifecycle(d, pg, X):
    w = over(d, pg, 'WithdrawWhy', 'Withdraw a fix: reason', X(0), LINKED, 'Withdraw this fix?', 'The report goes back to Accepted. The next fix will be attempt 2.', 'ReportLinked')
    field(d, w, 'Why are you withdrawing it?', 'The check misses the recent exports route. A wider fix is coming.', h=110, help=WHY)
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Withdraw the fix', 'ReportAccepted', 'primary', 'drawerOut'), ('Keep it', 'ReportLinked', 'quiet', 'drawerOut')])

    for key, title, xy, miss in (('ReopenWhy', 'Reopen a report: reason', X(1), False), ('ReopenNoReason', 'Edge: reopening needs a reason', X(1, 1), True)):
        w = over(d, pg, key, title, xy, dict(at=4, loops=1, end='verified', notes=['17 Oct', '17 Oct', 'v0.8.5', 'Passed 23 Oct', '23 Oct']), 'Reopen this report?', 'It goes back to Triage. The verified result stays on the record.', 'Verified')
        field(d, w, 'What changed?', '' if miss else 'Version v0.9.0 brought the old export route back.', h=110, help=None if miss else WHY, err='Add a reason. People who read the history later need to know why.' if miss else None)
        note(d, w, 'Only defenders on this report and owners can reopen it.', 'Alex can send new evidence, and your team decides.', 'info')
        d.box(w, 'Spring', None, h='fill')
        actions(d, w, [('Reopen in Triage', 'ReopenNoReason' if miss else 'Reopened', 'primary', 'drawerOut'), ('Leave it closed', 'Verified', 'quiet', 'drawerOut')])

    s = app(d, pg, 'Reopened', 'Report, reopened', *X(2), gap=20)
    report_head(d, s, at=1, loops=0, notes=['17 Oct', 'Reopened 9 Nov', None, None, None])
    a, b = split(d, s)
    move(d, b, 'Check it again', 'You reopened this because v0.9.0 brought the old export route back. Accept it, or close it with a reason.', [('Score again', 'Score', 'primary', 'drawer'), ('Message Alex', 'Conversation', 'quiet', 'state')])
    finding(d, a)
    facts(d, b)

    s = app(d, pg, 'ReportLinked2', 'Report, second fix linked', *X(3), gap=20)
    report_head(d, s, **LINKED2)
    a, b = split(d, s)
    move(d, b, 'Tell Alex when attempt 2 is live', 'Confirm where and when it was deployed. Alex tests that exact version.', [('Confirm deployment', 'Deploy2'), ('Withdraw this fix', 'WithdrawWhy', 'quiet')])
    q = section(d, a, 'Fix attempt 2')
    pairs(d, q, [('Commit', 'c51e8aa, scope recent exports'), ('On main', 'Yes, checked with GitHub just now'), ('Shared note', 'Every export route now uses the same check.')], 130, 'ui')
    q = section(d, a, 'Fix attempt 1')
    pairs(d, q, [('Commit', '9b07d3e, check workspace membership'), ('Retest', 'Failed on 21 October')], 130, 'ui')
    facts(d, b)

    w = over(d, pg, 'Deploy2', 'Confirm the second deployment', X(4), LINKED2, 'Where is attempt 2 running?', 'Alex will test exactly this version.', 'ReportLinked2')
    r = d.row(w, 'Where', gap=14, align='min')
    field(d, r, 'Environment', 'Production', trail='down')
    field(d, r, 'Version', 'v0.8.5')
    r = d.row(w, 'When', gap=14, align='min')
    field(d, r, 'Deployed on', '22 Oct 2026')
    field(d, r, 'Time, UTC', '11:05')
    note(d, w, 'Alex gets 14 days to retest.', 'If the time runs out the report can only close as unverified.', 'info')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Ask for a second retest', 'FixHistory', 'primary', 'drawerOut'), ('Cancel', 'ReportLinked2', 'quiet', 'drawerOut')])


def keys(d, pg, X):
    for key, title, xy, bad in (('KeyImport', 'Import your key backup', X(0), False), ('KeyImportWrong', 'Edge: backup is someone else\u2019s', X(0, 1), True)):
        s = app(d, pg, key, title, *xy, active='Settings', gap=28)
        head(d, s, 'Bring your key to this device.', 'For people with an account. The file is opened in this browser and never uploaded.', 'h2')
        r = d.row(s, 'Body', gap=64, bg='sheet', r=20, pad=[44, 64, 44, 64])
        iso.key(d, r, 1, wrong=bad)
        c = d.box(r, 'Form', gap=18)
        if bad:
            note(d, c, 'This backup belongs to Mina Patel.', 'Choose the file you saved from your own account on 10 October.', 'bad')
        field(d, c, 'Key backup', 'mina.bbt-user-keys.json' if bad else 'sarah.bbt-user-keys.json', ic='file', trail='x', help=None if bad else 'The name ends in .bbt-user-keys.json')
        if not bad:
            field(d, c, 'Key passphrase', '\u2022' * 16, trail='eye')
        actions(d, c, [('Choose another file', 'KeyImport')] if bad else [('Import my key', 'Keys', 'primary', 'page'), ('I have no backup', 'RecoverStart', 'quiet', 'page')])
        d.t(c, 'Reported without an account? That file ends in .bbt-recovery.json and has its own page.', 'sm', 'inkSoft', w='fill')
        d.go(btn(d, c, 'Restore guest access', 'plain', trail='arrow'), 'Restore', 'page')

    s = app(d, pg, 'RecoverStart', 'Recovery key: every defender lost theirs', *X(1), active='People', gap=28, unlocked=False)
    head(d, s, 'Nobody on the team can open reports.', 'An owner can use the recovery key you saved during setup to share them with new keys.', 'h2')
    r = d.row(s, 'Body', gap=64, bg='sheet', r=20, pad=[44, 64, 44, 64])
    iso.key(d, r, 1)
    c = d.box(r, 'Plan', gap=0)
    for n, (t, x) in enumerate((('Make new keys', 'Done. Sarah and Mina each made one today.'), ('Confirm it is you', 'An authenticator code, because this opens every report.'), ('Open the recovery key', 'The file from your offline copy, read only in this browser.'), ('Share the reports', 'Each one is sealed again to the new keys.'))):
        z = d.row(c, t, gap=16, pad=[14, 0, 14, 0], line='line', sides=[0, 0, 1, 0])
        m = d.row(z, 'Number', w=32, h=32, r=8, bg='action' if n == 0 else 'tint2', just='center')
        icon(d, m, 'check', 'onAction', 16, 2.4) if n == 0 else d.t(m, str(n + 1), 'uiB')
        w = d.box(z, 'Words', gap=1)
        d.t(w, t, 'uiB', w='fill')
        d.t(w, x, 'sm', 'inkSoft', w='fill')
    actions(d, c, [('Continue', 'RecoverCode', 'primary', 'dialog'), ('Cancel', 'Keys', 'quiet', 'page')], pad=[20, 0, 0, 0])

    code_dialog(d, app(d, pg, 'RecoverCode', 'Recovery key: confirm it is you', *X(2), active='People', gap=28, unlocked=False, fixed=True), 'Using the recovery key is recorded in the history for everyone to see.', 'RecoverFile', 'RecoverStart', 'Nobody on the team can open reports.', [('Make new keys', 'Done'), ('Confirm it is you', 'Now'), ('Open the recovery key', 'Next'), ('Share the reports', 'Last')])

    for key, title, xy, bad in (('RecoverFile', 'Recovery key: open the file', X(3), False), ('RecoverWrong', 'Edge: not the recovery key', X(3, 1), True)):
        s = app(d, pg, key, title, *xy, active='People', gap=28, unlocked=False)
        head(d, s, 'Open the recovery key.', 'It stays in this browser and is forgotten when you close the tab.', 'h2')
        r = d.row(s, 'Body', gap=64, bg='sheet', r=20, pad=[44, 64, 44, 64])
        iso.key(d, r, 1, wrong=bad)
        c = d.box(r, 'Form', gap=18)
        if bad:
            note(d, c, 'This is a personal key, not the recovery key.', 'Look for the file you stored offline during setup. We do not have a copy.', 'bad')
        field(d, c, 'Recovery key file', 'sarah-personal-key.asc' if bad else 'northstar-recovery-key.asc', ic='file', trail='x')
        if not bad:
            field(d, c, 'Recovery passphrase', '\u2022' * 20, trail='eye')
        actions(d, c, [('Choose another file', 'RecoverFile')] if bad else [('Share 12 reports', 'RecoverRun', 'primary', 'page'), ('Cancel', 'RecoverStart', 'quiet', 'page')])

    s = app(d, pg, 'RecoverRun', 'Recovery key: reports shared', *X(4), active='People', gap=28)
    state(d, s, iso.people, 'All 12 reports are open again.', 'Sarah Chen and Mina Patel can read everything they could before, including internal notes. The recovery is on the record.', [('Open reports', 'Queue'), ('See the history', 'Audit')], 1.1, h=600)

    for key, title, xy, done in (('RewrapResearcher', 'Share a report with the researcher\u2019s new key', X(5), False), ('RewrapResearcherDone', 'Researcher can read again', X(5, 1), True)):
        s = app(d, pg, key, title, *xy, gap=20)
        report_head(d, s)
        r = d.row(s, 'Body', gap=64, bg='sheet', r=20, pad=[40, 64, 40, 64])
        iso.key(d, r, .9)
        c = d.box(r, 'Words', gap=16)
        d.t(c, 'Alex can read this report again.' if done else 'Alex made a new key.', 'h2', w='fill')
        d.t(c, 'The new key opens what you share with Alex, and nothing else.' if done else 'Alex lost the old one and cannot open this report. You can seal it again to the new key.', 'body', 'inkSoft', w='fill')
        pairs(d, c, [('Shared with Alex', 'The report, evidence and your conversation'), ('Never shared', 'Internal notes and your private score notes'), ('New key', '91C4 \u2026 7D02, made today')], 170, 'ui')
        actions(d, c, [('Back to the report', 'Report', 'primary', 'page')] if done else [('Share with the new key', 'RewrapResearcherDone'), ('Not now', 'Report', 'quiet', 'page')])


def code_dialog(d, s, why, ok, back, under, facts_):
    head(d, s, under, None, 'h2')
    pairs(d, d.box(s, 'Page behind', gap=0, bg='sheet', r=20, pad=[28, 40, 36, 40]), facts_, 260, 'ui')
    scrim(d, s)
    from access import cells
    q = dialog(d, s, 'Enter your authenticator code')
    d.t(q, why, 'ui', 'inkSoft', w='fill')
    cells(d, q, '482 913')
    actions(d, q, [('Continue', ok), ('Cancel', back, 'quiet')])


def storage(d, pg, X):
    code_dialog(d, app(d, pg, 'GithubCode', 'GitHub: confirm the new token', *X(0), active='Settings', gap=28, fixed=True), 'The token lets us read your commit history, so replacing it needs a fresh code.', 'Github', 'GithubBad', 'GitHub stopped accepting our token.', [('Repositories', 'northstar/api, northstar/web'), ('Permission', 'Read contents only'), ('New token', 'Pasted, waiting for your code')])
    from admin import settings
    for key, title, xy, lock in (('Reserve', 'Edge: protected space running low', X(1), False), ('ReserveLock', 'Edge: workspace is read-only', X(2), True)):
        s, c = settings(d, pg, key, title, xy, 'Storage', 'The workspace is read-only.' if lock else 'Protected space is 80 percent used.', 'The protected space is full. Reading and exporting still work. Nothing is lost.' if lock else 'This space keeps triage, retests and the history working when new reports are paused.')
        r = d.row(c, 'Storage', gap=56, bg='sheet', r=20, pad=[40, 48, 40, 40])
        iso.tank(d, r, .85, 1 if lock else .8)
        q = d.box(r, 'Words', gap=16)
        pairs(d, q, [('New reports', '19.0 of 19.0 MB'), ('Kept for replies', '0.2 of 1.0 MB'), ('Protected for your team', '%s of 6.0 MB' % ('6.0' if lock else '4.8')), ('Always kept for security', '300 KB, still free'), ('Files', '0.4 of 1.0 GB')], 200, 'ui')
        d.t(q, 'An owner can borrow 1 or 2 MB from the shared emergency space, once a code is confirmed.', 'sm', 'inkSoft', w='fill')
        actions(d, q, [('Borrow 1 MB', 'ReserveCode'), ('Export old reports', None, 'quiet')])
    code_dialog(d, app(d, pg, 'ReserveCode', 'Storage: confirm emergency space', *X(3), active='Settings', gap=28, fixed=True), 'You are borrowing 1 MB from the shared emergency space. The history will show who did it and why.', 'Capacity', 'Reserve', 'Protected space is 80 percent used.', [('New reports', '19.0 of 19.0 MB'), ('Kept for replies', '0.2 of 1.0 MB'), ('Protected for your team', '4.8 of 6.0 MB')])
