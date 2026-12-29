"""Trust and learning: homepage sections, the Learn pages and one worked lesson."""
import iso
from data import *
from desk import cipher
from kit import *

I['book'] = 'M10 5 C8 3.2 5 3 2.8 3.5 V15.5 C5 15 8 15.2 10 17 C12 15.2 15 15 17.2 15.5 V3.5 C15 3 12 3.2 10 5 Z M10 5 V17'
RES = [('Find where to report', 'Search for the company. Read what you may test before you start.', iso.drawers, {}, 'Directory'),
       ('Write it so they can repeat it', 'One title, the steps, and proof. Your draft stays in your browser.', iso.envelope, {}, 'Compose'),
       ('Seal it and save your way back', 'The report locks before it leaves. Keep the recovery file somewhere safe.', iso.key, {}, 'Receipt'),
       ('Answer questions', 'The team writes to you in one thread. You can stay anonymous.', iso.people, {}, 'TrackGuest'),
       ('Test the fix', 'Run your steps again and say what you saw. Only then is it verified.', iso.seated, {}, 'Retest')]
TEAM = [('Open your program', 'Prove your domain, make your key and publish what may be tested.', iso.dns, {}, 'Onb1'),
        ('Unlock and read', 'Your passphrase opens reports on your device, nowhere else.', iso.sealed, {}, 'Locked'),
        ('Score it together', 'Answer eight questions. The researcher sees your score and your reason.', iso.tray, {'items': 2}, 'Score'),
        ('Pick the commit that fixes it', 'Choose from your recent commits, then say when it went live.', iso.commits, {}, 'ProposeFix'),
        ('Wait for the proof', 'The researcher tests the live version. If it still fails, it comes back.', iso.returned, {}, 'ReportFailed')]


# -- homepage ----------------------------------------------------------------------------------------------------
def two_views(d, s):
    """Trust 1: one report drawn twice, line for line."""
    b = d.box(s, 'What we can read', gap=40, bg='sheet', pad=[112, 32, 104, 32])
    r = d.row(b, 'Heading', gap=80, align='max')
    d.t(r, 'What your team reads, and what we hold.', 'h1', w=720)
    d.t(r, 'Five facts stay readable so the queue and the deadlines work. Everything a researcher writes is sealed.', 'body', 'inkSoft', w='fill')
    v = d.row(b, 'Two views', gap=0, align='min', r=20, clip=True, line='line')
    for deep in (False, True):
        q = d.box(v, 'On our servers' if deep else 'On your screen', gap=0, bg='deep' if deep else 'white', pad=[28, 36, 32, 36])
        ink, soft = ('onDeep', 'onDeepSoft') if deep else ('ink', 'inkSoft')
        d.t(q, 'On our servers' if deep else 'On your screen', 'h4', ink)
        d.box(q, 'Space', w=1, h=14)
        for k, val, sealed in (('System', 'api.northstar.example', 0), ('Kind', 'Access control', 0), ('Severity', '6.5 Medium', 0), ('Status', 'Waiting on retest', 0), ('Dates', 'Reported 17 October, closes 2 November', 0),
                               ('Title', T241, 1), ('Report', 'Changing workspace_id returns someone else\u2019s exports.', 1), ('Proof', 'evidence-request.txt', 1), ('Messages', '\u201cBoth workspaces are mine.\u201d', 1)):
            z = d.row(q, k, gap=16, h=52, line='lineDeep' if deep else 'line', sides=[1, 0, 0, 0])
            icon(d, z, 'lock' if sealed else 'eye', 'artTealTop' if deep and sealed else soft, 18)
            d.t(z, k, 'sm', soft, w=84)
            if deep and sealed:
                d.t(z, cipher(1, 52, sum(map(ord, k))), 'mono', 'onDeepSoft', w='fill')
            else:
                d.t(z, val, 'uiM', ink, w='fill')
    return b


def start_here(d, s):
    """Learning on the homepage: one side open, five steps as a staircase of pictures."""
    b = d.box(s, 'Learn', gap=44, pad=[112, 32, 104, 32])
    r = d.row(b, 'Heading', just='between', align='max')
    c = d.box(r, 'Words', gap=14)
    d.t(c, 'Learn it in five steps.', 'h1', w='fill')
    d.t(c, 'Never sent a report before? Follow the beetle. Each step opens a short guide with the real screen.', 'lead', 'inkSoft', w=640)
    side_tabs(d, r, 'Researcher', 'LearnTeam')
    st = d.box(b, 'Steps', None, w=1376, h=520)
    for i, (t, x, sc, k, dest) in enumerate(RES):
        q = d.box(st, t, gap=8, w=252, x=i * 281, y=(4 - i) * 38)
        z = d.box(q, 'Picture', None, w=252, h=196)
        sc(d, z, .52, **k)
        d.t(q, '%d. %s' % (i + 1, t), 'h4', w='fill')
        d.t(q, x, 'ui', 'inkSoft', w='fill')
        d.go(q, 'Lesson', 'page')
    a = d.row(b, 'Actions', gap=12)
    z = btn(d, a, 'Open the guide', 'primary', h=52, trail='arrow')
    d.go(z, 'Learn')
    z = btn(d, a, 'I run a program', 'quiet', h=52)
    d.go(z, 'LearnTeam')


def questions(d, s):
    b = d.box(s, 'Questions', 'h', gap=88, bg='sheet', pad=[112, 32, 104, 32], align='min')
    c = d.box(b, 'Words', gap=16, w=420)
    d.t(c, 'Questions people ask first', 'h1', w='fill')
    z = btn(d, c, 'See the full guide', 'plain', trail='arrow')
    d.go(z, 'Learn')
    c = d.box(b, 'Answers', gap=0)
    for i, (q, a) in enumerate((('Can BugBountyTracker read my report?', 'No. It is encrypted in your browser for the people named on the form. We store the sealed version, plus the system, kind, severity, status and dates.'),
                                ('Do I need an account to report?', None), ('What if I lose my recovery file?', None), ('Does closed always mean fixed?', None), ('Who decides the reward?', None))):
        r = d.box(c, q, gap=8, pad=[20, 0, 20, 0], line='lineStrong', sides=[0 if i == 0 else 1, 0, 0, 0])
        h = d.row(r, 'Question', h=44)
        d.t(h, q, 'h4', w='fill')
        icon(d, h, 'x' if a else 'plus', 'teal', 20)
        if a:
            d.t(r, a, 'body', 'inkSoft', w='fill', maxWidth=680)


def side_tabs(d, p, on, dest):
    r = d.row(p, 'Side', gap=2, w='hug', bg='tint2', r=12, pad=4)
    for l in ('Researcher', 'Team'):
        q = d.row(r, l, w='hug', h=44, r=9, pad=[0, 18, 0, 18], bg='white' if l == on else None)
        d.t(q, l, 'uiM', 'ink' if l == on else 'inkSoft')
        if l != on:
            d.go(q, dest, 'page')


def team_path(d, b, steps):
    """Words and pictures change sides at every step; the path itself runs down the middle."""
    H = 392
    for i, (t, x, sc, k, dest) in enumerate(steps):
        r = d.row(b, t, gap=72, h=H)

        def words():
            z = d.row(r, 'Words side', h=H, just='min' if i % 2 else 'max')
            q = d.box(z, 'Words', gap=12, w=460)
            d.t(q, t, 'h2', w='fill')
            d.t(q, x, 'lead', 'inkSoft', w='fill')
            d.go(btn(d, q, 'Open this screen', 'plain', trail='arrow'), dest)

        def picture():
            z = d.row(r, 'Picture side', h=H, just='max' if i % 2 else 'min')
            sc(d, z, 1.08, **k)
        (picture if i % 2 else words)()
        tr = d.box(r, 'Track', None, w=52, h=H)
        d.rect(tr, 24, H / 2 if i == 0 else 0, 4, H / 2 if i in (0, len(steps) - 1) else H, 'action', name='Path')
        z = d.row(tr, 'Number', w=52, h=52, r=14, bg='action', just='center', y=(H - 52) / 2)
        d.t(z, str(i + 1), 'h4', 'onAction')
        (words if i % 2 else picture)()


# -- Learn pages -------------------------------------------------------------------------------------------------
def learn(d, pg, X):
    from public import page
    for key, title, xy, on, other, steps in (('Learn', 'Learn: for researchers', X(5), 'Researcher', 'LearnTeam', RES), ('LearnTeam', 'Learn: for teams', X(6), 'Team', 'Learn', TEAM)):
        c = page(d, pg, key, title, xy)
        r = d.row(c, 'Heading', gap=48, align='max')
        w = d.box(r, 'Words', gap=12)
        d.t(w, 'From first finding to proven fix.' if on == 'Researcher' else 'From open inbox to proven fix.', 'h1', w='fill')
        d.t(w, 'Five steps. Each one opens the real screen with sample data.', 'lead', 'inkSoft', w='fill')
        side_tabs(d, r, on, other)
        b = d.box(c, 'Path', gap=0, pad=[20, 0, 0, 0])
        if on == 'Team':
            team_path(d, b, steps)
        for i, (t, x, sc, k, dest) in enumerate(steps if on == 'Researcher' else ()):
            r = d.row(b, t, gap=56, h=300)
            tr = d.box(r, 'Track', None, w=44, h=300)
            if i < 4:
                d.rect(tr, 20, 170, 3, 130, 'action', name='Path')
            if i:
                d.rect(tr, 20, 0, 3, 130, 'action', name='Path')
            z = d.row(tr, 'Number', w=44, h=44, r=12, bg='action', just='center', y=128)
            d.t(z, str(i + 1), 'uiB', 'onAction')
            q = d.box(r, 'Words', gap=10)
            d.t(q, t, 'h2', w='fill')
            d.t(q, x, 'lead', 'inkSoft', w='fill', maxWidth=520)
            z = btn(d, q, 'Show me how' if i == 1 and on == 'Researcher' else 'Open this screen', 'plain', trail='arrow')
            d.go(z, 'Lesson' if i == 1 and on == 'Researcher' else dest)
            z = d.row(r, 'Picture', w=460, h=300, just='center')
            sc(d, z, .84, **k)
        q = d.row(c, 'Ready', gap=32, bg='deep', r=20, pad=[32, 40, 32, 40])
        w = d.box(q, 'Words', gap=4)
        d.t(w, 'Ready to try it?', 'h3', 'onDeep', w='fill')
        d.t(w, 'Reporting needs no account.' if on == 'Researcher' else 'Setting up takes seven steps.', 'body', 'onDeepSoft', w='fill')
        z = btn(d, q, 'Find a program' if on == 'Researcher' else 'Start a program', 'deepSolid', h=52)
        d.go(z, 'Directory' if on == 'Researcher' else 'Register')

    L = [('Name the place', 'Choose the system and the kind of problem. These two stay readable, so the right person is told.', 0), ('Say what happens', 'One sentence about the result. Leave out guesses about the code.', 1), ('Write steps a stranger can follow', 'Number them. Say which test accounts you used.', 2)]
    for n, (h, t, at) in enumerate(L):
        c = page(d, pg, 'Lesson' + ('' if n == 0 else str(n + 1)), 'Lesson: write a report, part %d' % (n + 1), X(7 + n))
        r = d.row(c, 'Lesson', gap=72, align='min', pad=[8, 0, 0, 0])
        a = d.box(r, 'Words', gap=18, w=460)
        z = d.row(a, 'Back', gap=8, w='hug', h=44)
        icon(d, z, 'back', 'teal', 18)
        d.t(z, 'All steps', 'uiM', 'teal')
        d.go(z, 'Learn', 'back')
        d.t(a, h, 'h1', w='fill')
        d.t(a, t, 'lead', 'inkSoft', w='fill')
        z = d.row(a, 'Progress', gap=8, pad=[6, 0, 6, 0])
        for j in range(3):
            d.box(z, 'Part', None, w=56 if j == n else 28, h=8, r=3, bg='action' if j <= n else 'line')
        actions(d, a, [('Next', 'Lesson%d' % (n + 2), 'primary', 'step') if n < 2 else ('Try it on a real form', 'Compose', 'primary', 'page')] + ([('Back', 'Lesson' + ('' if n == 1 else '2'), 'quiet', 'back')] if n else []), h=52)
        f = d.box(r, 'Sample form', gap=22, bg='white', r=20, pad=36, shadow=(18, 50, '20'))
        for j, (l, v, hh, tip) in enumerate((('Affected system', 'api.northstar.example', 48, 'Pick from what the program lists'), ('What happens, and why it matters', 'Changing workspace_id returns another workspace\u2019s exports.', 90, 'Result first, then who it hurts'), ('Steps to reproduce', '1. Create workspaces A and B with two test accounts.\n2. Signed in to A, request B\u2019s export.\n3. The response contains B\u2019s metadata.', 128, 'Numbered, with the accounts you used'))):
            z = d.box(f, 'Part %d' % (j + 1), gap=8, opacity=1 if j == at else .38)
            field(d, z, l, v, h=hh, focus=j == at)
            if j == at:
                y = d.row(z, 'Tip', gap=8)
                icon(d, y, 'arrow', 'teal', 18)
                d.t(y, tip, 'smM', 'teal', w='fill')

    c = page(d, pg, 'ProgramConflict', 'Edge: you are a member of this team', X(6, 1))
    state(d, c, iso.people, 'You are on this team.', 'Members cannot report to their own workspace, so that nobody scores their own finding. Ask someone outside the team to report it, or raise it with your own engineers.', [('Open Northstar Labs', 'Queue'), ('Find another program', 'Directory')], 1.1, h=600)


def mobile_learn(d, pg, X):
    import mobile as M
    for key, title, xy, steps in (('MLearn', 'Mobile: learn', X(0), RES),):
        s = M.m(d, pg, key, title, xy, fixed=False)
        M.top(d, s, 'Learn', 'MLanding')
        c = M.body(d, s, 12)
        d.t(c, 'From first finding to proven fix.', 'h2', w='fill')
        for i, (t, x, sc, k, dest) in enumerate(steps):
            q = d.box(c, t, gap=6, pad=[22, 0, 18, 0], line='lineStrong', sides=[0 if i == 0 else 1, 0, 0, 0])
            sc(d, q, .6, fit=300, **k)
            d.t(q, '%d. %s' % (i + 1, t), 'h4', w='fill')
            d.t(q, x, 'ui', 'inkSoft', w='fill')
        M.big(d, c, 'Find a program', 'MProgram')
