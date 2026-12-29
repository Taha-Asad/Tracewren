"""Programs, settings, people, history, storage, notifications and search (SCR-06, SCR-11, SCR-12)."""
import iso
from data import *
from desk import section, aside, group, THEM, YOU
from kit import *

SETS = [('Domain and security.txt', 'SecurityTxt'), ('GitHub', 'Github'), ('Storage', 'Capacity'), ('Your keys', 'Keys')]


def settings(d, pg, key, title, xy, on, h1, sub=None, fixed=False):
    s = app(d, pg, key, title, *xy, active='Settings', gap=32, fixed=fixed)
    r = d.row(s, 'Settings', gap=56, align='min')
    n = d.box(r, 'Sections', gap=2, w=250, pad=[8, 0, 0, 0])
    for l, dest in SETS:
        q = d.row(n, l, h=44, r=10, pad=[0, 14, 0, 14], bg='tint2' if l == on else None)
        d.t(q, l, 'uiM', 'ink' if l == on else 'inkSoft')
        if l != on:
            d.go(q, dest, 'state')
    c = d.box(r, 'Content', gap=24)
    head(d, c, h1, sub, 'h2')
    return s, c


def member(d, p, ini, n, mail, role, key, st, dest=None, muted=False):
    r = d.row(p, n, gap=20, pad=[14, 24, 14, 24], line='line', sides=[0, 0, 1, 0])
    avatar(d, r, ini, 40)
    c = d.box(r, 'Name', gap=1)
    d.t(c, n, 'uiB', w='fill')
    d.t(c, mail, 'cap', 'inkSoft', w='fill')
    d.t(r, role, 'ui', w=200)
    d.t(r, key, 'mono' if key[0] == '7' or key[1:2].isdigit() else 'sm', 'inkSoft', w=210)
    q = d.row(r, 'State', w=190)
    chip(d, q, st, 'honey' if muted else 'plain')
    q = d.row(r, 'More', w=44, h=44, just='center')
    icon(d, q, 'more', 'ink', 20, 2.4)
    if dest:
        d.go(q, dest, 'dialog')


def roster(d, s, small=False):
    sh = d.box(s, 'Sheet', bg='white', r=14, clip=True)
    member(d, sh, 'SC', 'Sarah Chen', 'sarah.chen@northstar.example', 'Owner and defender', '7B4E 912C \u2026 88B2', 'Can open reports', 'LastOwner')
    member(d, sh, 'MP', 'Mina Patel', 'mina.patel@northstar.example', 'Defender', '3FA9 114C \u2026 77DC', 'Can open reports', 'RemoveMember')
    member(d, sh, 'JB', 'Jonah Brooks', 'jonah.brooks@northstar.example', 'Defender', 'No key yet', 'Cannot open reports', muted=True)
    member(d, sh, 'DO', 'Dana Okafor', 'dana.okafor@northstar.example', 'Auditor, read only', 'Not needed', 'Status only')


def admin(d, pg, X):
    s = app(d, pg, 'Programs', 'Programs', *X(0), active='Programs', gap=30)
    h = head(d, s, 'Two programs, one open to everyone.', None, 'h2')
    z = btn(d, h, 'New program', 'primary', 'plus')
    d.go(z, 'ProgramEdit', 'page')
    for n, kind, sub, st, facts_, dest in (('Core products', 'web', 'app, api and docs on northstar.example', 'Public', '6 open reports', 'Program'), ('Cloud infrastructure', 'api', 'Invited researchers only', 'Private', '1 open report', 'ProgramEdit')):
        r = d.row(s, n, gap=36, bg='white', r=18, pad=[26, 36, 26, 28])
        iso.asset(d, r, kind, 1.1)
        c = d.box(r, 'Words', gap=6)
        d.t(c, n, 'h3', w='fill')
        d.t(c, sub, 'ui', 'inkSoft', w='fill')
        d.t(r, facts_, 'uiM', w=140)
        chip(d, r, st, 'solid' if st == 'Public' else 'line', 'globe' if st == 'Public' else 'lock')
        z = btn(d, r, 'Edit scope', 'quiet')
        d.go(z, 'ProgramEdit', 'page')
    for key, title, xy, err in (('ProgramEdit', 'Edit scope', X(1), False), ('ProgramEditError', 'Edge: overlapping scope', X(1, 1), True)):
        s = app(d, pg, key, title, *xy, active='Programs', gap=28)
        h = head(d, s, 'Core products: what may be tested', 'Researchers see this before they start. Be specific and they will be too.', 'h2')
        r = d.row(s, 'Body', gap=28, align='min')
        a = section(d, r, 'In scope')
        for v, k in (('app.northstar.example', 'Web app'), ('api.northstar.example', 'Public API'), ('docs.northstar.example', 'Documentation')):
            q = d.row(a, v, gap=12, align='min')
            field(d, q, 'System', v, mono=True, err='Also listed as out of scope. Keep it in one list.' if err and v[0] == 'd' else None)
            field(d, q, 'Label', k)
        z = btn(d, a, 'Add a system', 'plain', 'plus')
        b = section(d, r, 'Out of scope')
        for v, k in ((('docs.northstar.example', 'Third-party hosting'),) if err else (('Payment pages', 'Run by another company'),)) + (('Offices and staff', 'No phishing or physical access'),):
            q = d.row(b, v, gap=12, align='min')
            field(d, q, 'What', v)
            field(d, q, 'Why', k)
        z = btn(d, b, 'Add an exclusion', 'plain', 'plus')
        actions(d, s, [('Publish changes', None if err else 'Program', 'off' if err else 'primary', 'page'), ('Discard', 'Programs', 'quiet', 'page')])

    s, c = settings(d, pg, 'SecurityTxt', 'Domain and security.txt', X(2), 'Domain and security.txt', 'northstar.example is proven and signed.', 'Researchers find your program through this file.')
    q = section(d, c, 'Your published file')
    f = d.box(q, 'File', bg='tint', r=12, pad=[16, 20, 16, 20])
    d.t(f, 'Contact: https://bugbountytracker.com/programs/northstar\nEncryption: https://bugbountytracker.com/keys/northstar.asc\nPolicy: https://bugbountytracker.com/programs/northstar\nPreferred-Languages: en\nExpires: 2027-10-17T00:00:00Z', 'mono', w='fill')
    pairs(d, q, [('Signed by', 'Sarah Chen, 17 October 2026'), ('Domain checked', 'Today at 09:00'), ('Runs out', 'In 362 days. We remind you a month before.')], 150, 'ui')
    actions(d, q, [('Edit and sign again', None, 'quiet'), ('See it live', None, 'quiet')])
    s, c = settings(d, pg, 'SecurityTxtBad', 'Edge: domain record disappeared', X(2, 1), 'Domain and security.txt', 'We can no longer prove your domain.', 'Your program stays open for 6 more days, then it is hidden until this is fixed.')
    r = d.row(c, 'Problem', gap=48, bg='sheet', r=20, pad=[36, 48, 36, 40])
    iso.dns(d, r, .85, waiting=True)
    q = d.box(r, 'Words', gap=14)
    d.t(q, 'The TXT record is missing.', 'h3', w='fill')
    d.t(q, 'This often happens after moving DNS to a new provider. Add the record again with the same value.', 'ui', 'inkSoft', w='fill')
    pairs(d, q, [('Name', '_bbt-challenge'), ('Value', 'bbt-verify=50fd0526'), ('Last seen', '20 October, 09:00')], 100, 'ui')
    actions(d, q, [('Check again', 'SecurityTxt'), ('Copy record', None, 'quiet')])

    for key, title, xy, bad in (('Github', 'GitHub', X(3), False), ('GithubBad', 'Edge: GitHub access rejected', X(3, 1), True)):
        s, c = settings(d, pg, key, title, xy, 'GitHub', 'GitHub stopped accepting our token.' if bad else 'Fixes are checked against GitHub.', 'New fixes cannot be linked until it is replaced. Existing links are unaffected.' if bad else 'We only read commit history. We never write to your code.')
        q = section(d, c, 'northstar')
        if bad:
            note(d, q, 'The token expired on 21 October.', 'Create a new one with read access to contents, then paste it below.', 'bad')
            field(d, q, 'New token', 'github_pat_\u2026', ph=True, mono=True, help='Stored encrypted. It is never shown again after you save it.')
        else:
            pairs(d, q, [('Repositories', 'northstar/api, northstar/web'), ('Permission', 'Read contents only'), ('Token ends', '21 March 2027'), ('Last used', 'Today at 13:58, by Mina Patel')], 150, 'ui')
        actions(d, q, [('Save and test', 'GithubCode', 'primary', 'dialog')] if bad else [('Test the connection', None, 'quiet'), ('Replace token', 'GithubBad', 'quiet'), ('Disconnect', None, 'quiet')])

    s = app(d, pg, 'Members', 'People', *X(4), active='People', gap=30)
    h = head(d, s, 'Two people can open reports.', 'Jonah Brooks still has to make a key.', 'h2')
    z = btn(d, h, 'Invite someone', 'primary', 'plus')
    d.go(z, 'Invite', 'drawer')
    roster(d, s)
    r = d.row(s, 'Tip', gap=12)
    icon(d, r, 'info', 'teal', 20)
    d.t(r, 'Up to 10 defenders per program. Fewer people with keys means fewer keys to lose.', 'sm', 'inkSoft')
    s = app(d, pg, 'MembersSolo', 'Edge: only one key holder', *X(4, 1), active='People', gap=30)
    head(d, s, 'People', None, 'h3')
    state(d, s, iso.people, 'You are the only one who can open reports.', 'If your laptop is lost, your offline recovery key is the only way back in. A second defender makes that far less likely.', [('Invite a defender', 'Invite', 'primary', 'drawer'), ('Test my recovery key', 'Onb5', 'quiet')], 1.05, h=560)
    s = app(d, pg, 'Invite', 'Invite someone', *X(5), active='People', gap=30, fixed=True)
    head(d, s, 'Two people can open reports.', 'Jonah Brooks still has to make a key.', 'h2')
    roster(d, s)
    scrim(d, s)
    w = drawer(d, s, 'Invite someone', 'They get an email with a link that works for 7 days.', close='Members')
    field(d, w, 'Work email', 'lena.novak@northstar.example')
    from fixes import radio
    d.t(w, 'What will they do?', 'smM')
    radio(d, w, 'Defend', 'Opens, scores and closes reports. Needs their own key.', True)
    radio(d, w, 'Own', 'Manages people and settings. Cannot open reports unless they also defend.')
    radio(d, w, 'Audit', 'Sees status, deadlines and history. Never sees report contents.')
    field(d, w, 'Program', 'Core products', trail='down')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Send invitation', 'Members', 'primary', 'drawerOut'), ('Cancel', 'Members', 'quiet', 'drawerOut')])
    for key, title, xy, last in (('RemoveMember', 'Remove a defender', X(6), False), ('LastOwner', 'Edge: last owner', X(6, 1), True)):
        s = app(d, pg, key, title, *xy, active='People', gap=30, fixed=True)
        head(d, s, 'Two people can open reports.', 'Jonah Brooks still has to make a key.', 'h2')
        roster(d, s)
        scrim(d, s)
        if last:
            q = dialog(d, s, 'You are the only owner.')
            d.t(q, 'Make someone else an owner before you leave. Without one, nobody could manage people, approve accepted risks or renew your domain.', 'ui', 'inkSoft', w='fill')
            actions(d, q, [('Choose a new owner', None), ('Stay', 'Members', 'quiet')])
        else:
            q = dialog(d, s, 'Remove Mina from Core products?', 600)
            pairs(d, q, [('Right away', 'Mina can no longer open or receive reports here'), ('Already read', 'We cannot take back what Mina has seen'), ('Mina\u2019s work', '3 open reports move to you'), ('Other programs', 'Not affected')], 140, 'ui')
            actions(d, q, [('Remove Mina', 'MembersSolo', 'danger', 'page'), ('Cancel', 'Members', 'quiet')])
    s = d.screen(pg, 'InviteExpired', 'Edge: invitation expired', *X(5, 1), fixed=True, pad=32, gap=32)
    wordmark(d, s)
    state(d, s, iso.calendar, 'This invitation has run out.', 'Invitations last 7 days. Ask Sarah Chen at Northstar Labs to send a new one. It takes them a few seconds.', [('Ask for a new one', None), ('Go to the start', 'Landing')], 1.15, h='fill')

    # history
    ev = [('1 284', '22 Oct, 09:14', 'Sarah Chen', 'Claimed report 0246', 'e19c 40b7'), ('1 283', '22 Oct, 08:51', 'Researcher', 'Submitted report 0246', '5d02 9af1'), ('1 282', '21 Oct, 17:30', 'Mina Patel', 'Linked fix attempt 2 on 0230', 'b7e4 1c68'), ('1 281', '21 Oct, 16:02', 'System', 'Reminder sent for 0237', '03fa d215'), ('1 280', '21 Oct, 11:47', 'Researcher', 'Failed the retest on 0230', '98c1 77e3'), ('1 279', '20 Oct, 15:10', 'Sarah Chen', 'Signed security.txt', '4ab6 e09d'), ('1 278', '20 Oct, 10:33', 'Sarah Chen', 'Invited Jonah Brooks', 'cc70 3b52')]

    def ledger(key, title, xy, mode):
        s = app(d, pg, key, title, *xy, active='History', gap=28)
        h = head(d, s, {'ok': 'Nothing in the history has been changed.', None: 'History', 'run': 'Checking 1,284 entries.', 'bad': 'Entry 1,281 does not match.'}[mode],
                 {'ok': 'All 1,284 entries checked in this browser just now.', None: 'Every decision, in order. Each entry carries a digest of the one before.', 'run': 'This happens in your browser, not on our servers.', 'bad': 'It was changed, or one before it was removed. Entries up to 1,280 are sound.'}[mode], 'h2')
        if mode == 'bad':
            z = btn(d, h, 'Download evidence', 'primary', 'download')
        else:
            z = btn(d, h, {'ok': 'Check again', None: 'Check the whole chain', 'run': 'Stop'}[mode], 'quiet' if mode else 'primary', None if mode else 'link')
            d.go(z, 'AuditRun' if mode != 'run' else 'Audit', 'state')
        if mode == 'run':
            b = d.box(s, 'Bar', None, w=1376, h=8, bg='tint2', r=3)
            d.rect(b, 0, 0, 880, 8, 'action', 3, 'Done')
        if mode == 'bad':
            note(d, s, 'Do not close reports until this is understood.', 'Download the evidence first, then contact us. The signed checkpoint from 20 October, 23:00 proves what the entry used to say.', 'bad')
        sh = d.box(s, 'Ledger', bg='white', r=14, pad=[8, 28, 8, 28])
        for i, (n, tm, who, what, dg) in enumerate(ev):
            broken_ = mode == 'bad' and i == 3
            r = d.row(sh, n, gap=24, h=56)
            q = d.box(r, 'Chain', None, w=20, h=56)
            un = mode == 'bad' and i <= 3
            if i:
                d.rect(q, 9, 0, 2, 20, 'ember' if un else 'action', name='Link up')
            if i < len(ev) - 1:
                d.rect(q, 9, 36, 2, 20, 'ember' if un and i < 3 else 'action', name='Link down', **({'opacity': 0} if broken_ else {}))
            d.rect(q, 2, 20, 16, 16, 'emberFill' if broken_ else 'white' if un else 'action', 5, 'Entry', stroke='ember' if un else 'action', strokeWeight=2, strokeAlign='inside')
            d.t(r, n.replace(' ', ','), 'mono', 'inkSoft', w=52)
            d.t(r, tm, 'sm', 'inkSoft', w=120)
            d.t(r, who, 'smM', w=120)
            d.t(r, what, 'uiB' if broken_ else 'ui', 'ember' if broken_ else 'ink', w='fill')
            d.t(r, dg if not broken_ else 'expected 03fa d215, found 71c8 0e44', 'mono', 'ember' if broken_ else 'inkSoft')
    ledger('Audit', 'History', X(7), None)
    ledger('AuditRun', 'History, checking', X(8), 'run')
    ledger('AuditOk', 'History, verified', X(9), 'ok')
    ledger('AuditBad', 'Edge: chain does not match', X(9, 1), 'bad')
    d.auto('AuditRun', 'AuditOk', 1500, 'state')

    for key, title, xy, full in (('Capacity', 'Storage', X(8, 1), False), ('CapacityFull', 'Edge: storage full', X(7, 1), True)):
        s, c = settings(d, pg, key, title, xy, 'Storage', 'New reports are paused.' if full else 'You have room for about 40 more reports.', 'You used all 19.0 MB for new reports. Replies on open reports still work.' if full else None)
        r = d.row(c, 'Storage', gap=56, bg='sheet', r=20, pad=[40, 56, 40, 40])
        iso.tank(d, r, .95, 1 if full else .62)
        q = d.box(r, 'Words', gap=16)
        pairs(d, q, [('Reports and messages', '19.0 of 19.0 MB' if full else '11.8 of 19.0 MB'), ('Kept for replies', '1.0 MB, not used'), ('Protected for your team', '1.2 of 6.0 MB'), ('Files', '0.4 of 1.0 GB')], 190, 'ui')
        d.t(q, 'Largest closed reports: 0198 (1.9 MB), 0174 (1.4 MB), 0166 (1.1 MB).', 'sm', 'inkSoft', w='fill')
        actions(d, q, [('Export and remove old reports', None), ('See protected space', 'Reserve', 'quiet')] if full else [('Export and remove old reports', None, 'quiet')])

    # notifications and search
    for key, title, xy, none in (('Search', 'Search', X(10), False), ('SearchNone', 'Edge: search finds nothing', X(10, 1), True)):
        s = app(d, pg, key, title, *xy, gap=34, fixed=True)
        head(d, s, 'Three reports need you today.', None, 'h2')
        group(d, s, 'Your move', 'Nothing happens on these until your team acts', YOU)
        scrim(d, s)
        q = d.box(s, 'Search panel', gap=0, w=720, bg='white', r=18, absolute=True, shadow=(24, 60, '40'), clip=True)
        d.set(q, x=360, y=110)
        r = d.row(q, 'Query', gap=14, h=64, pad=[0, 22, 0, 22], line='line', sides=[0, 0, 1, 0])
        icon(d, r, 'search', 'inkSoft', 22)
        d.t(r, 'webhook' if none else 'export', 'h4', w='fill')
        c = d.box(q, 'Results', gap=4, pad=[14, 14, 18, 14])
        if none:
            r = d.row(c, 'None', gap=28, pad=[14, 20, 14, 20])
            iso.drawers(d, r, .5)
            w = d.box(r, 'Words', gap=6)
            d.t(w, 'Nothing mentions \u201cwebhook\u201d.', 'h4', w='fill')
            d.t(w, 'We searched the 7 reports your key can open. Titles you cannot open are not searched.', 'ui', 'inkSoft', w='fill')
        else:
            for i, (ic, t, b_) in enumerate((('file', T241, 'Report 0241, waiting on retest'), ('download', 'Create a closure record', 'Action on a closed report'), ('commit', 'Scope recent exports to the caller\u2019s workspaces', 'Commit c51e8aa on 0241'))):
                r = d.row(c, t, gap=14, pad=[10, 14, 10, 14], r=10, bg='tint2' if i == 0 else None)
                icon(d, r, ic, 'teal', 20)
                w = d.box(r, 'Words', gap=1)
                d.t(w, t, 'uiB', w='fill')
                d.t(w, b_, 'cap', 'inkSoft', w='fill')
                if i == 0:
                    d.go(r, 'Report', 'carry')
            d.t(c, 'Searched on this device. Your words are not sent to us.', 'cap', 'inkSoft', w='fill')
