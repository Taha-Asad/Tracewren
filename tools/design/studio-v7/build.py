"""Build every page of Studio v7 into commands.json and ledger.json. Run from anywhere."""
import json
import os

import access
import admin
import commits
import desk
import fixes
import guide
import inbox
import intake
import learn
import mobile
import public
import recover
import spaces
from engine import Doc

HERE = os.path.dirname(os.path.abspath(__file__))
PAGES = ['Start and guide', '1 Public site', '2 Send a report', '3 Sign in and set up', '4 Reports', '5 Fix and retest', '6 Keys', '7 Team and settings', '8 Mobile', '9 Dark mode', 'Components']


def grid(second, w=1560):
    return lambda i, j=0: (i * w, 160 + j * second)


def label(d, pg, y, title, sub):
    d.t(pg, title, 'h2', x=0, y=y)
    d.t(pg, sub, 'lead', 'inkSoft', x=0, y=y + 52)


def build():
    d = Doc()
    d.do('file.rename', name='BugBountyTracker Studio v7')
    for p in PAGES:
        d.page(p)
    d.tokens()
    P = d.pages
    guide.start(d, P['Start and guide'])
    guide.guide(d, P['Start and guide'])
    plan = [('1 Public site', 12400, (public.landing, public.programs, public.errors, learn.learn)), ('2 Send a report', 1700, (intake.intake,)),
            ('3 Sign in and set up', 1300, (access.auth,)), ('4 Reports', 1300, (desk.queue,)), ('5 Fix and retest', 1700, (fixes.fixes,)),
            ('6 Keys', 1300, (access.keys,)), ('7 Team and settings', 1400, (admin.admin,))]
    for name, second, fns in plan:
        pg = P[name]
        X = grid(second)
        for fn in fns:
            fn(d, pg, X, 0) if fn is desk.queue else fn(d, pg, X)
        label(d, pg, 0, 'Main path', 'Left to right, in the order people meet it')
        label(d, pg, second, 'Edge states', 'What happens when it does not go to plan')
    # two flows share a page: place the second below the first
    X = lambda i, j=0: (i * 1560, 2960 + j * 1300)
    access.onboarding(d, P['3 Sign in and set up'], X)
    label(d, P['3 Sign in and set up'], 2800, 'Set up a program', 'Seven steps, then their edge states')
    X = lambda i, j=0: (i * 1560, 2960 + j * 1700)
    desk.report(d, P['4 Reports'], X, 0)
    label(d, P['4 Reports'], 2800, 'Inside a report', 'Sealed, unlocked, scored and discussed, then edge states')
    pg = P['5 Fix and retest']
    commits.picker(d, pg, lambda i, j=0: (i * 1560, 3460 + j * 1100))
    label(d, pg, 3300, 'Pick the commit', 'Recent commits to choose from, then what happens when there is no list')
    recover.lifecycle(d, pg, lambda i, j=0: (i * 1560, 5860 + j * 1500))
    label(d, pg, 5700, 'Withdraw, reopen and try again', 'Every step back asks for a reason and keeps the record')
    recover.keys(d, P['6 Keys'], lambda i, j=0: (i * 1560, 2860 + j * 1300))
    label(d, P['6 Keys'], 2700, 'Backups and recovery', 'Import your own key, use the recovery key, or share again with a researcher')
    pg = P['7 Team and settings']
    inbox.inbox(d, pg, lambda i, j=0: (i * 1560, 2960 + j * 1100))
    label(d, pg, 2800, 'Notifications', 'Swipe right to read, left to archive or delete')
    spaces.spaces(d, pg, lambda i, j=0: (i * 1560, 5360 + j * 1100))
    recover.storage(d, pg, lambda i, j=0: (i * 1560, 7760 + j * 1300))
    label(d, pg, 7600, 'Codes and protected space', 'Sensitive changes ask for a fresh code; storage never blocks security work')
    label(d, pg, 5200, 'Workspaces', 'One account, several teams, and your own research')
    pg = P['8 Mobile']
    spaces.mobile_spaces(d, pg, lambda i, j=0: (i * 470, 3700))
    commits_x = lambda i, j=0: ((i + 3) * 470, 3700)
    mobile.pick_commit(d, pg, commits_x)
    learn.mobile_learn(d, pg, lambda i, j=0: ((i + 6) * 470, 3700))
    inbox.mobile_inbox(d, pg, lambda i, j=0: ((i + 8) * 470, 3700))
    label(d, pg, 3540, 'Workspaces, commits, learning and notifications', 'The new flows on a phone')
    mobile.mobile(d, P['8 Mobile'], lambda i, j=0: (i * 470, 160 + j * 2300))
    label(d, P['8 Mobile'], 0, 'Main path', 'Researcher first, then the team')
    label(d, P['8 Mobile'], 2300, 'Edge states', 'What happens when it does not go to plan')
    dark = P['9 Dark mode']
    ids = [desk.queue_main(d, dark, 'DarkQueue', 'Dark: reports', (0, 0)), desk.report_main(d, dark, 'DarkReport', 'Dark: report', (1560, 0))]
    s = d.screen(dark, 'DarkLanding', 'Dark: landing', 3120, 0, fixed=True)
    q = d.box(s, 'Header wrap', pad=[8, 32, 0, 32])
    public.site_nav(d, q)
    public.hero(d, s)
    ids.append(s)
    s = d.screen(dark, 'DarkSeal', 'Dark: sealing', 4680, 0, fixed=True)
    r = d.row(s, 'Sealing', gap=72, h='fill', pad=[0, 120, 0, 120])
    import iso
    iso.sealed(d, r, 1.5, 1)
    c = d.box(r, 'Words', gap=14)
    d.t(c, 'Almost sealed.', 'h1', w='fill')
    d.t(c, 'Each file gets its own lock.', 'lead', 'inkSoft', w='fill')
    ids.append(s)
    guide.index(d, P['Start and guide'])
    for name, pg in P.items():  # a real screen size, so tall pages scroll instead of shrinking
        d.do('page.select', id=pg)
        w, h = (390, 844) if name == '8 Mobile' else (1440, 900)
        d.do('proto.settings', width=w, height=h, background='#C4D3D2')
    cmds = d.finish([('Start', 'Start'), ('LandingIntro', 'Send a report'), ('QueueLocked', 'Fix and retest'), ('Register', 'Set up a program'), ('MLanding', 'Researcher on a phone')])
    at = next(i for i, c in enumerate(cmds) if c['command'] == 'proto.interaction.add')
    cmds.insert(at, {'command': 'variable.setMode', 'params': {'ids': ids, 'collection': 'Frost', 'mode': 'Dark'}})
    d.dump(os.path.join(HERE, 'commands.json'))
    names = {v: k for k, v in P.items()}
    led = {k: dict(v, page=names[v['page']]) for k, v in d.screens.items()}
    json.dump(dict(screens=led, links=[[n, a, m, t] for n, a, m, t, _ in d.links], texts=[[i, s, st, c] for i, s, st, c in d.texts]), open(os.path.join(HERE, 'ledger.json'), 'w'), indent=0)
    print(len(d.screens), 'screens', len(cmds), 'commands', len(d.links), 'links')


if __name__ == '__main__':
    build()
