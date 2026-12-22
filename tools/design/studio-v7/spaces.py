"""Switching workspaces. One account can belong to several organisations and also report as a researcher (SRS 2.4.2)."""
import iso
from desk import group, YOU, queue_main
from kit import *

# name, initials, role, state, destination
W = [('Northstar Labs', 'NL', 'Owner and defender', '3 need you', None), ('Larkspur Pay', 'LP', 'Auditor, read only', '1 due soon', 'QueueLarkspur')]
MINE = ('Sarah Chen', 'SC', 'Reports you sent to others', '1 to retest', 'MySpace')


def space_row(d, p, sp, on=False, dest=None, motion='page', h=68):
    n, ini, role, st, _ = sp
    r = d.row(p, n, gap=14, h=h, r=12, pad=[0, 14, 0, 12], bg='tint2' if on else None)
    avatar(d, r, ini, 40, 'action' if on else 'tint2', 'onAction' if on else 'teal')
    c = d.box(r, 'Words', gap=0)
    d.t(c, n, 'uiB', w='fill')
    d.t(c, role, 'cap', 'inkSoft', w='fill')
    d.t(r, st, 'smM', 'honey' if on or 'retest' in st else 'inkSoft')
    q = d.row(r, 'Here', w=20, h=20, just='center')
    if on:
        icon(d, q, 'check', 'action', 20, 2.2)
    if dest:
        d.go(r, dest, motion)
    return r


def menu(d, p, on='Northstar Labs', dests=True, extra=(), mobile=False):
    k = 'M' if mobile else ''
    d.t(d.row(p, 'Teams', pad=[8, 12, 6, 12]), 'Your workspaces', 'capM', 'inkSoft')
    for sp in W + list(extra):
        here = sp[0] == on
        to = {'Northstar Labs': k + 'Queue', 'Larkspur Pay': k + 'QueueLarkspur'}.get(sp[0])
        space_row(d, p, sp, here, to if dests or here else None, 'state' if here else 'page')
    d.box(p, 'Gap', w=1, h=6)
    rule(d, p)
    d.t(d.row(p, 'Own', pad=[12, 12, 6, 12]), 'Your own research', 'capM', 'inkSoft')
    space_row(d, p, MINE, on == 'Sarah Chen', 'MTrack' if mobile else 'MySpace')
    d.box(p, 'Gap', w=1, h=6)
    rule(d, p)
    for ic, l, dest in (('plus', 'Create a workspace', None if mobile else 'Onb1'), ('key', 'Use an invitation', None)):
        r = d.row(p, l, gap=14, h=48, pad=[0, 14, 0, 22])
        icon(d, r, ic, 'teal', 20)
        d.t(r, l, 'uiM', 'teal', w='fill')
        if dest:
            d.go(r, dest, 'page')


def panel(d, s, w=440):
    b = d.box(s, 'Workspace menu', gap=2, w=w, bg='white', r=18, pad=[10, 10, 10, 10], absolute=True, shadow=(24, 60, '40'))
    d.set(b, x=66, y=88)
    return b


def arrived(d, s, text, sub):
    note(d, s, text, sub, 'info')


def spaces(d, pg, X):
    def back(key, title, xy):
        s = app(d, pg, key, title, *xy, gap=34, fixed=True)
        head(d, s, 'Three reports need you today.', None, 'h2')
        group(d, s, 'Your move', 'Nothing happens on these until your team acts', YOU)
        d.node('rectangle', s, 'Scrim', 0, 0, 1440, 900, fill='scrim', absolute=True, opacity=.3)
        return s
    s = back('Spaces', 'Switch workspace', X(0))
    menu(d, panel(d, s))

    s = app(d, pg, 'QueueLarkspur', 'Another workspace: Larkspur Pay', *X(1), who='auditor', unlocked=False, gap=26, org='Larkspur Pay')
    arrived(d, s, 'You are now in Larkspur Pay.', 'You are an auditor here. You can see status, deadlines and history, but reports stay sealed to their defenders.')
    head(d, s, 'Two open reports, one due this week.', None, 'h2')
    group(d, s, 'Open', 'Ordered by deadline', ['1104', '1098'], locked=True, act=False, dest=None)

    s = app(d, pg, 'MySpace', 'Your own research', *X(2), who='self', active='My reports', gap=34)
    h = head(d, s, 'Orbitkit is waiting for your retest.', 'These are reports you sent as Sarah Chen. No workspace can see this list.', 'h2')
    z = btn(d, h, 'New report', 'primary', 'plus')
    d.go(z, 'Directory', 'page')
    sh = d.box(s, 'Sheet', bg='white', r=14, clip=True)
    for rid, t, org, tr, st in (('0311', 'API key visible in build logs', 'Orbitkit', (3, 0, None), 'Your turn'), ('0274', 'Draft notes readable by other teams', 'Fieldnote', (4, 1, 'verified'), 'You verified the fix')):
        r = d.row(sh, rid, gap=24, pad=[17, 24, 17, 24], line='line', sides=[0, 0, 1, 0])
        d.t(r, rid, 'monoM', 'inkSoft', w=52)
        c = d.box(r, 'What', gap=2)
        d.t(c, t, 'uiB', w='fill')
        d.t(c, org, 'cap', 'inkSoft', w='fill')
        track(d, r, 220, *tr)
        d.t(r, st, 'smM', 'honey' if st == 'Your turn' else 'inkSoft', w=190)
    d.t(s, 'You cannot report to Northstar Labs or Larkspur Pay from here, because you are a member of both.', 'sm', 'inkSoft', w='fill')

    # edges
    s = back('SpaceDraft', 'Edge: switching with an unsent message', X(0, 1))
    q = dialog(d, s, 'Keep your unsent message?')
    d.t(q, 'You were writing to Alex on 0241. We can keep the draft on this device until you come back to Northstar Labs.', 'ui', 'inkSoft', w='fill')
    actions(d, q, [('Keep it and switch', 'QueueLarkspur', 'primary', 'page'), ('Discard and switch', 'QueueLarkspur', 'quiet', 'page'), ('Stay here', 'Queue', 'quiet')])
    s = app(d, pg, 'SpaceEnded', 'Edge: access to a workspace ended', *X(1, 1), who='self', active=None)
    state(d, s, iso.gate, 'You are no longer in Larkspur Pay.', 'An owner removed you on 21 October. Your other workspaces and your own reports are not affected.', [('Go to Northstar Labs', 'Queue'), ('See my reports', 'MySpace')], 1.2, h=700)
    s = back('SpaceMany', 'Edge: many workspaces', X(2, 1))
    b = panel(d, s)
    r = d.row(b, 'Find', gap=10, h=48, pad=[0, 14, 0, 14], r=10, line='action', lw=2)
    icon(d, r, 'search', 'inkSoft', 18)
    d.t(r, 'field', 'ui', w='fill')
    d.t(d.row(b, 'Count', pad=[10, 12, 6, 12]), '2 of 14 workspaces', 'capM', 'inkSoft')
    for n in (('Fieldnote', 'FN', 'Defender', 'Nothing due', None), ('Greenfield Clinic', 'GC', 'Auditor, read only', 'Nothing due', None)):
        space_row(d, b, n)
    s = back('SpaceOne', 'Edge: only one workspace', X(3, 1))
    b = panel(d, s)
    space_row(d, b, W[0], True, 'Queue', 'state')
    d.t(d.box(b, 'Explain', pad=[8, 14, 10, 14]), 'You belong to one workspace. Others appear here when you create one or accept an invitation.', 'sm', 'inkSoft', w='fill')
    rule(d, b)
    for ic, l in (('plus', 'Create a workspace'), ('key', 'Use an invitation')):
        r = d.row(b, l, gap=14, h=48, pad=[0, 14, 0, 22])
        icon(d, r, ic, 'teal', 20)
        d.t(r, l, 'uiM', 'teal', w='fill')
    s = back('SpaceFail', 'Edge: workspace did not open', X(4, 1))
    b = panel(d, s)
    note(d, b, 'Larkspur Pay did not open.', 'You are still in Northstar Labs. Check your connection and try again.', 'bad')
    menu(d, b)


def mobile_spaces(d, pg, X):
    import mobile as M
    s = M.m(d, pg, 'MSpaces', 'Mobile: switch workspace', X(0), bg='deep')
    r = d.row(s, 'Top', pad=[14, 14, 14, 24])
    d.t(r, 'Switch workspace', 'h4', 'onDeep', w='fill')
    q = d.row(r, 'Close', w=44, h=44, just='center')
    icon(d, q, 'x', 'onDeep', 22)
    d.go(q, 'MQueue', 'state')
    b = d.box(s, 'Sheet', gap=2, bg='white', r=20, pad=[12, 10, 20, 10], h='fill')
    menu(d, b, mobile=True)
    s = M.m(d, pg, 'MQueueLarkspur', 'Mobile: another workspace', X(1))
    M.top(d, s, 'Larkspur Pay', None, 'down', 'MSpaces')
    c = M.body(d, s, 14)
    d.t(c, 'Two open, one due this week.', 'h2', w='fill')
    note(d, c, 'You are an auditor here.', 'You can see status and deadlines. Reports stay sealed.', 'lock')
    for rid in ('1104', '1098'):
        t, lab, asset, sev, sc, tr, clock, ck, own, nxt = R[rid]
        q = d.box(c, 'Report ' + rid, gap=10, bg='white', r=14, pad=18)
        d.t(q, lab, 'uiB', w='fill')
        r = d.row(q, 'Facts', just='between')
        severity(d, r, sev, sc)
        d.t(r, clock, 'smM', ck)
        track(d, q, 314, *tr)


from data import R  # noqa: E402  (sample rows for the second workspace)
