"""Sign-in, onboarding and keys (SCR-07, SCR-09, SCR-10) with their edge states."""
import iso
from data import *
from desk import finding, split, base_report, aside, section
from kit import *


def door(d, pg, key, title, xy, h1, sub, scene, side, s=1.0, **sk):
    """Forms sit on the open canvas at the left; one picture on the right says why this step exists."""
    f = d.screen(pg, key, title, *xy, bg='sheet', fixed=True)
    r = d.box(f, 'Door', 'h', h='fill')
    a = d.box(r, 'Form side', gap=0, h='fill', pad=[32, 96, 40, 96], w=720)
    z = wordmark(d, a)
    d.go(z, 'Landing', 'page')
    d.box(a, 'Spring', None, h='fill')
    c = d.box(a, 'Form', gap=20, w=440)
    q = d.box(c, 'Heading', gap=8)
    d.t(q, h1, 'h2', w='fill')
    if sub:
        d.t(q, sub, 'ui', 'inkSoft', w='fill')
    d.box(a, 'Spring', None, h='fill')
    d.t(a, 'Private by design. We cannot read reports.', 'sm', 'inkSoft')
    p = d.box(r, 'Picture side', gap=28, h='fill', bg='tint2', pad=[0, 72, 0, 72], just='center', align='center')
    scene(d, p, s, **sk)
    d.t(p, side, 'h4', w=420, align='center')
    return c


def link(d, p, text, label, dest, motion='state'):
    r = d.row(p, 'Alternative', gap=6)
    d.t(r, text, 'ui', 'inkSoft')
    z = btn(d, r, label, 'plain')
    d.go(z, dest, motion)


def cells(d, p, digits='482 913', bad=False):
    f = d.box(p, 'Code', gap=8)
    d.t(f, 'Six-digit code', 'smM')
    r = d.row(f, 'Digits', gap=10)
    for i, ch in enumerate(digits.replace(' ', '')):
        if i == 3:
            d.box(r, 'Gap', None, w=8, h=1)
        c = d.row(r, 'Digit', w=58, h=66, r=12, bg='white', line='ember' if bad else 'action' if ch == '_' else 'lineStrong', lw=2 if bad or ch == '_' else 1, just='center')
        d.t(c, ch if ch != '_' else ' ', 'h3')
    if bad:
        q = d.row(f, 'Error', gap=7, align='min')
        icon(d, q, 'warn', 'ember', 18)
        d.t(q, 'That code did not match. Codes change every 30 seconds, so wait for the next one. 4 tries left.', 'sm', 'ember', w='fill')


def auth(d, pg, X):
    def signin(key, title, xy, err=False, lim=False):
        c = door(d, pg, key, title, xy, 'Welcome back.', None, iso.sealed, 'Signing in opens your workspace. Your key opens the reports.', 1.1)
        if lim:
            note(d, c, 'Too many tries. Wait 14 minutes.', 'This protects your account from guessing. Resetting your password works right away.', 'wait')
        field(d, c, 'Work email', 'sarah.chen@northstar.example')
        field(d, c, 'Password', '\u2022' * 12, trail='eye', err='Email or password is wrong. After 3 more tries we pause sign-in for 15 minutes.' if err else None)
        z = btn(d, c, 'Sign in', 'off' if lim else 'primary', h=52, w='fill')
        if not lim:
            d.go(z, 'Mfa', 'step')
        r = d.row(c, 'Links', just='between')
        z = btn(d, r, 'Reset password', 'plain')
        d.go(z, 'Reset', 'step')
        z = btn(d, r, 'Create an account', 'plain')
        d.go(z, 'Register', 'step')
    signin('SignIn', 'Sign in', X(0))
    signin('SignInWrong', 'Edge: wrong password', X(0, 1), err=True)
    signin('SignInLimited', 'Edge: too many tries', X(1, 1), lim=True)

    for key, title, xy, bad in (('Mfa', 'Authenticator code', X(1), False), ('MfaWrong', 'Edge: wrong code', X(2, 1), True)):
        c = door(d, pg, key, title, xy, 'Enter your code.', 'Open your authenticator app and find BugBountyTracker.', iso.phone, 'Owners always sign in with two steps.', 1.1, bad=bad)
        cells(d, c, '482 913', bad)
        z = btn(d, c, 'Continue', 'primary', h=52, w='fill')
        d.go(z, 'QueueLocked', 'page')
        link(d, c, 'Lost your phone?', 'Use a recovery code', 'Mfa')

    c = door(d, pg, 'Register', 'Create an account', X(2), 'Create your account.', 'One account works for reporting and for running a program.', iso.people, 'Only people holding a key can open a report. You choose who.', 1.05)
    field(d, c, 'Full name', 'Sarah Chen')
    field(d, c, 'Work email', 'sarah.chen@northstar.example')
    field(d, c, 'Password', '\u2022' * 14, trail='eye', help='At least 12 characters. A short sentence works well.')
    z = btn(d, c, 'Create account', 'primary', h=52, w='fill')
    d.go(z, 'VerifyEmail', 'step')
    link(d, c, 'Already have one?', 'Sign in', 'SignIn', 'back')
    c = door(d, pg, 'RegisterErrors', 'Edge: details need fixing', X(3, 1), 'Create your account.', 'Two things to fix.', iso.people, 'Only people holding a key can open a report. You choose who.', 1.05)
    field(d, c, 'Full name', 'Sarah Chen')
    field(d, c, 'Work email', 'sarah.chen@northstar', err='This address is missing its ending, such as .com')
    field(d, c, 'Password', '\u2022' * 8, trail='eye', err='Too short. Use at least 12 characters.')
    btn(d, c, 'Create account', 'primary', h=52, w='fill')

    c = door(d, pg, 'VerifyEmail', 'Check your email', X(3), 'Check your email.', 'We sent a link to sarah.chen@northstar.example. It works for 30 minutes.', iso.envelope, 'We only email status and links. Never what a report says.', 1.15)
    z = btn(d, c, 'I opened the link', 'primary', h=52, w='fill')
    d.go(z, 'Onb1', 'page')
    link(d, c, 'Nothing there after a minute?', 'Send it again', 'VerifyEmail')
    c = door(d, pg, 'VerifyExpired', 'Edge: link expired', X(4, 1), 'That link has expired.', 'Links stop working after 30 minutes. Your account details are saved.', iso.envelope, 'Short-lived links are harder to misuse.', 1.15, old=True)
    z = btn(d, c, 'Send a new link', 'primary', h=52, w='fill')
    d.go(z, 'VerifyEmail', 'step')
    c = door(d, pg, 'Reset', 'Reset password', X(4), 'Reset your password.', 'This signs out your other devices.', iso.key, 'A new password does not replace your encryption key. Keep your key backup.', 1.05)
    field(d, c, 'Work email', 'sarah.chen@northstar.example')
    z = btn(d, c, 'Send reset link', 'primary', h=52, w='fill')
    d.go(z, 'ResetSent', 'step')
    link(d, c, 'Remembered it?', 'Sign in', 'SignIn', 'back')
    c = door(d, pg, 'ResetSent', 'Reset link sent', X(5), 'If that account exists, a link is on its way.', 'We say the same thing either way, so nobody can use this page to find out who has an account.', iso.envelope, 'The link works once, for 30 minutes.', 1.15)
    z = btn(d, c, 'Back to sign in', 'quiet', h=52, w='fill')
    d.go(z, 'SignIn', 'back')

    s = base_report(d, pg, 'SessionExpired', 'Edge: signed out while working', X(5, 1))
    a, b = split(d, s)
    finding(d, a)
    scrim(d, s)
    q = dialog(d, s, 'You were signed out.')
    d.t(q, 'You had been away for 30 minutes. Your unsent message is still on this page. Sign in and you will be right back here.', 'ui', 'inkSoft', w='fill')
    field(d, q, 'Password for sarah.chen@northstar.example', '', focus=True, trail='eye')
    actions(d, q, [('Sign in and continue', 'Report'), ('Use another account', 'SignIn', 'quiet', 'page')])
    pg, X = d.pages['5 Fix and retest'], lambda i, j=0: (i * 1560, 160 + j * 1700)
    s = base_report(d, pg, 'StepUp', 'Confirm it is you', X(14), at=1)
    a, b = split(d, s)
    finding(d, a)
    scrim(d, s)
    q = dialog(d, s, 'Confirm it is you')
    d.t(q, 'Accepting a risk needs a fresh code. We will not ask again for 10 minutes.', 'ui', 'inkSoft', w='fill')
    cells(d, q, '204 7__')
    actions(d, q, [('Accept the risk', 'ClosedRisk'), ('Cancel', 'ReportAccepted', 'quiet')])
    s = app(d, pg, 'ClosedRisk', 'Closed: risk accepted', *X(15), gap=20)
    from desk import report_head, facts
    report_head(d, s, at=1, end='stopped', notes=['17 Oct, 11:41', 'Risk accepted 20 Oct', None, None, None])
    note(d, s, 'This was accepted, not fixed. Review it on 30 November.', 'Approved by Sarah Chen with two-step sign-in. Alex sees the outcome and the review date.', 'wait')
    a, b = split(d, s)
    finding(d, a)
    facts(d, b)


STEPS = ['Workspace', 'Two-step', 'Domain', 'Your key', 'Recovery', 'security.txt', 'Ready']


def onb(d, pg, key, title, xy, i, h1, sub, scene, sc=1.1, **sk):
    s = d.screen(pg, key, title, *xy, bg='canvas', fixed=True, pad=32, gap=32)
    t = d.row(s, 'Top', just='between')
    wordmark(d, t)
    st = d.row(t, 'Progress', gap=0, w='hug')
    for n, l in enumerate(STEPS):
        if n:
            d.box(st, 'Link', None, w=26, h=2, bg='action' if n <= i else 'lineStrong')
        q = d.row(st, 'Step ' + l, gap=8, w='hug', pad=[0, 8, 0, 8])
        m = d.row(q, 'Station', w=20, h=20, r=6, bg='action' if n < i else 'white', line='action' if n == i else None if n < i else 'lineStrong', lw=2, just='center')
        if n < i:
            icon(d, m, 'check', 'onAction', 13, 2.4)
        elif n == i:
            d.box(m, 'Now', None, w=8, h=8, r=2, bg='accent')
        if n == i:
            d.t(q, l, 'smM')
    z = btn(d, t, 'Save and leave', 'plain')
    r = d.box(s, 'Step', 'h', bg='sheet', r=22, h='fill', clip=True)
    a = d.box(r, 'Task', gap=22, w=720, h='fill', pad=[0, 88, 0, 88], just='center')
    q = d.box(a, 'Heading', gap=10)
    d.t(q, h1, 'h2', w='fill')
    d.t(q, sub, 'body', 'inkSoft', w='fill')
    b = d.box(r, 'Picture', h='fill', bg='tint2', just='center', align='center')
    scene(d, b, sc, **sk)
    return a


def onboarding(d, pg, X):
    a = onb(d, pg, 'Onb1', '1 Workspace', X(0), 0, 'Name your workspace.', 'Researchers see this name on your program page.', iso.tray, 1.25)
    field(d, a, 'Company or team', 'Northstar Labs')
    field(d, a, 'Program address', 'bugbountytracker.com/programs/northstar', help='You can publish it when you are ready.')
    actions(d, a, [('Continue', 'Onb2', 'primary', 'step')], 52)
    for key, title, xy, bad in (('Onb2', '2 Two-step sign-in', X(1), False), ('OnbMfaWrong', 'Edge: code did not match', X(1, 1), True)):
        a = onb(d, pg, key, title, xy, 1, 'Protect the owner account.', 'Scan the square with an authenticator app, then type the code it shows. Owners cannot skip this.', iso.phone, 1.25, bad=bad)
        r = d.row(a, 'Scan', gap=24)
        qr(d, r, 148)
        c = d.box(r, 'Or type', gap=8)
        d.t(c, 'Cannot scan? Type this key:', 'sm', 'inkSoft', w='fill')
        d.t(c, 'JBSW Y3DP\nEHPK 3PXP', 'code')
        z = btn(d, c, 'Copy key', 'plain', 'copy')
        cells(d, a, '482 913', bad)
        actions(d, a, [('Turn on two-step sign-in', 'Onb3', 'primary', 'step')], 52)
    for key, title, xy, wait in (('Onb3', '3 Prove your domain', X(2), False), ('OnbDnsWaiting', 'Edge: record not visible yet', X(2, 1), True)):
        a = onb(d, pg, key, title, xy, 2, 'Prove the domain is yours.', 'Add this TXT record where you manage northstar.example. It stops anyone else opening a program in your name.', iso.dns, 1.25, waiting=wait)
        pr = d.box(a, 'Record', gap=0, bg='white', r=14, pad=[6, 20, 6, 20])
        for k, v in (('Type', 'TXT'), ('Name', '_bbt-challenge'), ('Value', 'bbt-verify=50fd0526')):
            r = d.row(pr, k, gap=16, pad=[8, 0, 8, 0], line='line' if k != 'Value' else None, sides=[0, 0, 1, 0])
            d.t(r, k, 'sm', 'inkSoft', w=70)
            d.t(r, v, 'mono', w='fill')
            q = d.row(r, 'Copy', w=44, h=44, just='center')
            icon(d, q, 'copy', 'teal', 18)
        if wait:
            note(d, a, 'We cannot see the record yet.', 'New records can take up to an hour. We check every 5 minutes and will email you. You can carry on with the next step.', 'wait')
            actions(d, a, [('Continue meanwhile', 'Onb4', 'primary', 'step'), ('Check again', 'Onb3', 'quiet')], 52)
        else:
            actions(d, a, [('Check the record', 'Onb4', 'primary', 'step'), ('It is not showing', 'OnbDnsWaiting', 'quiet')], 52)
    a = onb(d, pg, 'Onb4', '4 Make your key', X(3), 3, 'Make the key that opens reports.', 'It is created in this browser and never leaves it unprotected. Pick a passphrase you do not use anywhere else.', iso.sealed, 1.25, part=0)
    field(d, a, 'Key passphrase', '\u2022' * 22, trail='eye', help='Strong. Four or more unrelated words is ideal.')
    field(d, a, 'Repeat it', '\u2022' * 22, trail='eye')
    actions(d, a, [('Create my key', 'OnbKeygen', 'primary', 'state')], 52)
    a = onb(d, pg, 'OnbKeygen', 'Creating the key', X(3, 1), 3, 'Making your key.', 'This takes a few seconds on purpose. Slow to make means slow to guess.', iso.sealed, 1.25, part=1)
    b = d.box(a, 'Progress', None, w=440, h=8, bg='tint2', r=3)
    d.rect(b, 0, 0, 290, 8, 'action', 3, 'Done')
    d.t(a, 'Protecting it with your passphrase', 'ui')
    d.auto('OnbKeygen', 'Onb5', 1300)
    for key, title, xy, bad in (('Onb5', '5 Save the recovery key', X(4), False), ('OnbRecoveryWrong', 'Edge: wrong recovery file', X(4, 1), True)):
        a = onb(d, pg, key, title, xy, 4, 'Save the key of last resort.', 'If every defender loses their key, this file is the only way back into your reports. We do not keep a copy.', iso.key, 1.2, wrong=bad)
        for n, (t, b_, dn) in enumerate((('Download it', 'northstar-recovery-key.asc', True), ('Store it offline', 'A password manager or a USB stick in a safe. Not this laptop.', True), ('Prove it opens', 'Drop the file here to check it. This happens in your browser.', False))):
            r = d.row(a, t, gap=16, align='min')
            m = d.row(r, 'Station', w=28, h=28, r=8, bg='action' if dn else 'white', line=None if dn else 'action', lw=2, just='center')
            if dn:
                icon(d, m, 'check', 'onAction', 16, 2.2)
            c = d.box(r, 'Words', gap=2)
            d.t(c, t, 'uiB', w='fill')
            d.t(c, b_, 'sm', 'inkSoft', w='fill')
        if bad:
            note(d, a, 'This is a different key.', 'You dropped sarah-personal-key.asc. Look for the file named northstar-recovery-key.asc.', 'bad')
        z = d.row(a, 'Drop zone', gap=12, h=72, r=12, line='ember' if bad else 'lineStrong', lw=1.5, dashes=[6, 6], just='center', bg='tint')
        icon(d, z, 'upload', 'teal', 20)
        d.t(z, 'Drop the recovery key, or choose a file', 'uiM', 'teal')
        d.go(z, 'Onb6', 'step')
    a = onb(d, pg, 'Onb6', '6 Publish security.txt', X(5), 5, 'Tell researchers where to go.', 'security.txt is the standard place people look. We write it, you sign it with your key.', iso.dns, 1.25)
    c = d.box(a, 'File', bg='tint', r=12, pad=[16, 20, 16, 20])
    d.t(c, 'Contact: https://bugbountytracker.com/programs/northstar\nEncryption: https://bugbountytracker.com/keys/northstar.asc\nPolicy: https://bugbountytracker.com/programs/northstar\nExpires: 2027-10-17T00:00:00Z', 'mono', w='fill')
    actions(d, a, [('Sign and publish', 'Onb7', 'primary', 'step'), ('Do this later', 'Onb7', 'quiet', 'step')], 52)
    a = onb(d, pg, 'Onb7', '7 Ready', X(6), 6, 'Your program is open.', 'Researchers can now report to you privately. Invite a second defender soon, so one lost laptop never blocks you.', iso.seated, 1.25)
    pairs(d, a, [('Domain', 'northstar.example, proven'), ('Your key', '7B4E 912C \u2026 88B2'), ('Recovery key', 'Tested today')], 130, 'ui')
    actions(d, a, [('Invite a defender', 'Invite', 'primary', 'page'), ('Open reports', 'QueueEmpty', 'quiet', 'page')], 52)


def qr(d, p, n):
    """Decorative stand-in for the enrolment code; not scannable, no secret encoded."""
    import random
    r = random.Random(11)
    f = d.box(p, 'Enrolment code (sample)', None, w=n, h=n, bg='white', r=12)
    u = (n - 24) / 21
    for a, b in ((0, 0), (14, 0), (0, 14)):
        d.rect(f, 12 + a * u, 12 + b * u, 7 * u, 7 * u, 'white', 3, 'Finder', stroke='ink', strokeWeight=u, strokeAlign='inside')
        d.rect(f, 12 + (a + 2) * u, 12 + (b + 2) * u, 3 * u, 3 * u, 'ink', 1, 'Finder core')
    for y in range(21):
        x = 0
        while x < 21:
            run = r.choice((1, 1, 2, 3))
            corner = (x < 8 and y < 8) or (x + run > 13 and y < 8) or (x < 8 and y > 12)
            if not corner and r.random() < .48:
                d.rect(f, 12 + x * u, 12 + y * u, min(run, 21 - x) * u, u, 'ink', 0, 'Module')
            x += run


def key_page(d, s):
    head(d, s, 'Your keys', 'A password opens your account. A key opens reports. Losing one does not affect the other.', 'h2')
    r = d.row(s, 'Body', gap=28, align='min')
    a = section(d, r, 'The key on this device')
    q = d.row(a, 'Key', gap=28)
    iso.key(d, q, .6)
    c = d.box(q, 'Details', gap=10)
    d.t(c, FP, 'code', w='fill')
    d.t(c, 'Made on 10 October 2026. Opens 7 reports in 2 programs.', 'ui', 'inkSoft', w='fill')
    r2 = d.row(c, 'Chips', gap=8)
    chip(d, r2, 'Unlocked', 'plain', 'unlock')
    chip(d, r2, 'Backed up 10 Oct', 'plain', 'check')
    actions(d, a, [('Download a backup', None), ('Change passphrase', None, 'quiet'), ('Replace this key', 'RevokeKey', 'quiet', 'dialog')])
    b = d.box(r, 'Help column', gap=18, w=404)
    for t, x, l, dest in (('Moving to a new laptop?', 'Import the backup file and your passphrase.', 'Import a backup', 'KeyImport'), ('Reported without an account?', 'Use your recovery file to get back to that report.', 'Restore guest access', 'Restore'), ('Lost everything?', 'Another defender can share reports with your new key.', 'Share old reports', 'Rewrap'), ('Nobody can open reports?', 'An owner can use the recovery key from setup.', 'Use the recovery key', 'RecoverStart')):
        q = aside(d, b, t)
        d.t(q, x, 'ui', 'inkSoft', w='fill')
        z = btn(d, q, l, 'plain', trail='arrow')
        d.go(z, dest, 'page')


def keys(d, pg, X):
    s = app(d, pg, 'Keys', 'Your keys', *X(0), active='Settings', gap=28)
    key_page(d, s)

    for key, title, xy, bad in (('Restore', 'Restore guest access', X(1), False), ('RestoreWrong', 'Edge: file does not match', X(1, 1), True)):
        c = door(d, pg, key, title, xy, 'Get back to your report.', 'Use the recovery file you saved when you sent it. It is opened in this browser and not uploaded.', iso.key, 'No account needed. The file and its passphrase are enough.', 1.1, wrong=bad)
        if bad:
            note(d, c, 'This file belongs to another report.', 'It is for 0212, not 0241. Check for a file named 0241.bbt-recovery.json.', 'bad')
        field(d, c, 'Recovery file', '0212.bbt-recovery.json' if bad else '0241.bbt-recovery.json', ic='file', trail='x')
        field(d, c, 'Recovery passphrase', '\u2022' * 16, trail='eye')
        z = btn(d, c, 'Open my report', 'primary', h=52, w='fill')
        d.go(z, 'Restored' if not bad else 'Restore', 'step')
        d.t(c, 'Lost the file? We cannot recreate it. You can still send a new report and mention the old number.', 'sm', 'inkSoft', w='fill')
    c = door(d, pg, 'Restored', 'Access restored', X(2), 'You are back in.', 'We made you a new private link and switched off the old one.', iso.seated, 'Save the new recovery file. The old one no longer works.', 1.1)
    z = btn(d, c, 'Save new recovery file', 'primary', 'download', h=52, w='fill')
    d.go(z, 'TrackGuest', 'page')
    z = btn(d, c, 'Open report 0241', 'quiet', h=52, w='fill')
    d.go(z, 'TrackGuest', 'page')

    s = app(d, pg, 'Rewrap', 'Share old reports with a new key', *X(3), active='People', gap=28)
    head(d, s, 'Sharing 12 reports with Mina\u2019s new key', 'Each report is opened and sealed again on your device. Keep this tab open.', 'h2')
    r = d.row(s, 'Body', gap=56, bg='sheet', r=20, pad=[44, 64, 44, 64])
    iso.people(d, r, .95)
    c = d.box(r, 'Progress', gap=18)
    d.t(c, '8 of 12 done', 'h3')
    b = d.box(c, 'Bar', None, w=560, h=10, bg='tint2', r=3)
    d.rect(b, 0, 0, 373, 10, 'action', 3, 'Done')
    pairs(d, c, [('Now', '0230 Stored script in document comments'), ('Can read them', 'Sarah Chen, Mina Patel, and the researcher on each'), ('Skipped', 'None')], 130, 'ui')
    actions(d, c, [('Pause', 'RewrapPaused', 'quiet')])
    s = app(d, pg, 'RewrapPaused', 'Edge: sharing interrupted', *X(3, 1), active='People', gap=28)
    head(d, s, 'Sharing stopped after 8 of 12', 'Your connection dropped. The 8 finished reports are safe and will not be repeated.', 'h2')
    q = section(d, s, 'Still to share')
    for i in ('0230', '0227', '0219', '0212'):
        r = d.row(q, i, gap=16, pad=[10, 0, 10, 0], line='line', sides=[0, 0, 1, 0])
        d.t(r, i, 'monoM', 'inkSoft', w=60)
        d.t(r, R[i][0] if i in R else 'Older report', 'ui', w='fill')
        d.t(r, 'Mina cannot read this yet', 'sm', 'honey')
    actions(d, s, [('Continue with 4 reports', 'Rewrap'), ('Finish later', 'Keys', 'quiet', 'page')])

    s = app(d, pg, 'RevokeKey', 'Replace a key', *X(2, 1), active='Settings', gap=28, fixed=True)
    key_page(d, s)
    scrim(d, s)
    q = dialog(d, s, 'Replace this key?', 600)
    d.t(q, 'Do this if someone else may have your key file. New reports will be sealed to the new key. Another defender must share 7 older reports with you before you can read them again.', 'ui', 'inkSoft', w='fill')
    field(d, q, 'Type REPLACE to confirm', 'REPLACE', mono=True)
    actions(d, q, [('Replace key', 'Rewrap', 'danger', 'page'), ('Keep this key', 'Keys', 'quiet')])
