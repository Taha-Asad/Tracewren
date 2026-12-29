"""Notifications that move sideways: right marks as read, left archives or deletes (FR-5.3 metadata only)."""
import iso
from desk import group, YOU
from kit import *

I['archive'] = 'M3 4 H17 V7.5 H3 Z M4.5 7.5 V16.5 H15.5 V7.5 M8 11 H12'
I['trash'] = 'M3.5 5.5 H16.5 M7.5 5.5 V3 H12.5 V5.5 M5 5.5 L6 17 H14 L15 5.5 M8.4 9 V13.6 M11.6 9 V13.6'
N = [('a', 'clock', 'Fix due tomorrow on 0239', 'Critical. No fix linked yet.', '20 min', 'ReportAccepted'), ('b', 'bell', 'New report 0246', 'Reply due in 46 hours.', '2 h', 'ReportNew'),
     ('c', 'retry', 'Retest failed on 0230', 'It is back with your team.', 'Yesterday', 'ReportFailed'), ('d', 'user', 'Jonah Brooks joined', 'They still need to make a key.', 'Yesterday', None)]


def lane(d, p, n, w, dx=0, read=False, commit=None, err=None, h=84, go=None):
    """One row in its own track. The face slides over the actions, so each action is seen before it happens."""
    k, ic, t, b, tm, dest = n
    s = d.box(p, 'Lane ' + k, None, w=w, h=h, clip=True, bg='tint2')
    l = d.row(s, 'Read side', gap=10, w=w, h=h, bg='action' if dx >= 0 else 'tint2', pad=[0, 24, 0, 24])
    icon(d, l, 'check', 'onAction', 20, 2.2)
    d.t(l, 'Mark read', 'smM', 'onAction')
    a = d.row(s, 'Archive', gap=0, w=w if commit == 'Archive' else 88, h=h, bg='teal', just='center' if commit != 'Archive' else 'max', pad=[0, 24, 0, 24] if commit == 'Archive' else 0, x=0 if commit == 'Archive' else w - 176, visible=dx < 0)
    q = d.box(a, 'Label', gap=4, w='hug', align='center')
    icon(d, q, 'archive', 'white', 20)
    d.t(q, 'Archive', 'capM', 'white')
    z = d.row(s, 'Delete', gap=0, w=w if commit == 'Delete' else 88, h=h, bg='ember', just='center' if commit != 'Delete' else 'max', pad=[0, 24, 0, 24] if commit == 'Delete' else 0, x=0 if commit == 'Delete' else w - 88, visible=dx < 0 and commit != 'Archive')
    q = d.box(z, 'Label', gap=4, w='hug', align='center')
    icon(d, q, 'trash', 'white', 20)
    d.t(q, 'Delete', 'capM', 'white')
    f = d.row(s, 'Face', gap=14, w=w, h=h, bg='white', pad=[0, 6, 0, 16], line='line', sides=[0, 0, 1, 0], x=dx)
    dot = d.box(f, 'Unread', None, w=8, h=8, r=2, bg='action', opacity=0 if read else 1)
    icon(d, f, ic, 'ember' if ic == 'clock' else 'teal', 20)
    c = d.box(f, 'Words', gap=1, pad=[2, 0, 2, 0])
    d.t(c, t, 'ui' if read else 'uiB', 'inkSoft' if read else 'ink', w='fill')
    d.t(c, err or b, 'sm', 'ember' if err else 'inkSoft', w='fill')
    d.t(f, tm, 'cap', 'inkSoft')
    m = d.row(f, 'More', w=44, h=44, r=10, just='center')
    icon(d, m, 'more', 'inkSoft', 20, 2.2)
    return dict(face=f, archive=a, delete=z, more=m, words=c, dest=dest)


def toast(d, w, text, sub, dest, x, y, tw):
    t = d.row(w, 'Undo', gap=14, w=tw, bg='deep', r=14, pad=[10, 10, 10, 18], absolute=True, shadow=(14, 34, '40'))
    d.set(t, x=x, y=y)
    c = d.box(t, 'Words', gap=0)
    d.t(c, text, 'uiB', 'onDeep', w='fill')
    d.t(c, sub, 'cap', 'onDeepSoft', w='fill')
    b = d.row(t, 'Undo button', w='hug', h=44, r=10, pad=[0, 16, 0, 16], bg='deep2')
    d.t(b, 'Undo', 'uiM', 'onDeep')
    d.go(b, dest, 'close')


# key suffix: (lanes shown, {lane: dx}, lanes read, {lane: finishing action}, toast)
STEPS = {'': ('abcd', {}, 'd', {}, None), 'Right': ('abcd', {'b': 132}, 'd', {}, None), 'Read': ('abcd', {}, 'bd', {}, None),
         'Left': ('abcd', {'d': -176}, 'd', {}, None), 'Archiving': ('abcd', {'d': -1}, 'd', {'d': 'Archive'}, None), 'Deleting': ('abcd', {'d': -1}, 'd', {'d': 'Delete'}, None),
         'Archived': ('abc', {}, '', {}, ('Archived', 'Find it under Archived.')), 'Deleted': ('abc', {}, '', {}, ('Notification deleted', 'The report and its history are unchanged.')),
         'AllRead': ('abcd', {}, 'abcd', {}, None), 'Failed': ('abcd', {}, 'd', {}, None)}


def body(d, w, K, step, width, mobile=False):
    show, dxs, read, fin, tst = STEPS[step]
    unread = sum(1 for k in show if k not in read)
    r = d.row(w, 'Views', gap=4)
    for l, dest in (('Inbox', None), ('Archived', K + 'Shelf')):
        t = d.row(r, l, w='hug', h=44, r=10, pad=[0, 14, 0, 14], bg='tint2' if not dest else None)
        d.t(t, l + (' %d' % unread if not dest and unread else ''), 'smM', 'ink' if not dest else 'inkSoft')
        if dest:
            d.go(t, dest, 'state')
    d.box(r, 'Space', w='fill', h=1)
    if unread:
        t = d.row(r, 'Mark all read', w='hug', h=44)
        d.t(t, 'Mark all read', 'smM', 'teal')
        d.go(t, K + 'AllRead', 'swipe')
    q = d.box(w, 'List', gap=0, w=width, r=0 if mobile else 14, clip=True, line=None if mobile else 'line')
    for n in N:
        if n[0] not in show:
            continue
        k = n[0]
        dx = -width if k in fin else dxs.get(k, 0)
        L = lane(d, q, n, width, dx, k in read, fin.get(k), 'Could not archive. It is back where it was.' if step == 'Failed' and k == 'd' else None)
        if step in ('', 'Read', 'AllRead', 'Failed'):
            if k == 'd':
                d.go(L['face'], K + 'Left', 'swipe', 'onDrag')
                d.go(L['more'], K + 'Left', 'swipe')
            elif k == 'b' and 'b' not in read:
                d.go(L['face'], K + 'Right', 'swipe', 'onDrag')
                d.go(L['more'], K + 'Right', 'swipe')
            if L['dest']:
                d.go(L['words'], L['dest'] if not mobile else 'MReport', 'carry')
        if step == 'Left' and k == 'd':
            d.go(L['archive'], K + 'Archiving', 'swipe')
            d.go(L['delete'], K + 'Deleting', 'swipe')
            d.go(L['face'], K, 'swipe', 'onDrag')
            d.go(L['more'], K, 'swipe')
    h = d.row(w, 'How it moves', gap=10, align='min')
    icon(d, h, 'info', 'teal', 18)
    d.t(h, 'Swipe right to mark as read, left to archive or delete. The three dots do the same without swiping.', 'sm', 'inkSoft', w='fill')
    return q


def shelf(d, w, K, width):
    r = d.row(w, 'Views', gap=4)
    for l, dest in (('Inbox 3', K + 'Archived'), ('Archived', None)):
        t = d.row(r, l, w='hug', h=44, r=10, pad=[0, 14, 0, 14], bg='tint2' if not dest else None)
        d.t(t, l, 'smM', 'ink' if not dest else 'inkSoft')
        if dest:
            d.go(t, dest, 'state')
    for t, tm in (('Jonah Brooks joined', 'Yesterday'), ('Domain check passed', '14 October'), ('Report 0227 was verified', '14 October')):
        q = d.row(w, t, gap=14, h=60, line='line', sides=[0, 0, 1, 0])
        icon(d, q, 'archive', 'inkSoft', 20)
        c = d.box(q, 'Words', gap=0)
        d.t(c, t, 'ui', w='fill')
        d.t(c, tm, 'cap', 'inkSoft', w='fill')
        z = d.row(q, 'Move back', w='hug', h=44)
        d.t(z, 'Move back', 'smM', 'teal')
        if 'Jonah' in t:
            d.go(z, K, 'close')
    d.t(w, 'Archiving or deleting a notification never changes the report.', 'sm', 'inkSoft', w='fill')


TITLES = {'': 'Notifications', 'Right': 'Notifications: swiping right', 'Read': 'Notifications: marked as read', 'Left': 'Notifications: swiped left', 'Archiving': 'Notifications: archiving',
          'Archived': 'Notifications: archived, with undo', 'Deleting': 'Notifications: deleting', 'Deleted': 'Notifications: deleted, with undo', 'Shelf': 'Notifications: archive', 'AllRead': 'Notifications: all read',
          'Failed': 'Edge: archive did not save', 'Empty': 'Edge: nothing new'}
ORDER = ['', 'Right', 'Read', 'Left', 'Archiving', 'Archived', 'Deleting', 'Deleted', 'Shelf']


def autos(d, K):
    d.auto(K + 'Right', K + 'Read', 420, 'swipe')
    d.auto(K + 'Archiving', K + 'Archived', 260, 'close')
    d.auto(K + 'Deleting', K + 'Deleted', 260, 'close')


def inbox(d, pg, X):
    for step in ORDER + ['AllRead', 'Failed', 'Empty']:
        xy = X(ORDER.index(step)) if step in ORDER else X({'AllRead': 9, 'Failed': 0, 'Empty': 1}[step], 0 if step == 'AllRead' else 1)
        s = app(d, pg, 'Notices' + step, TITLES[step], *xy, gap=34, fixed=True)
        head(d, s, 'Three reports need you today.', None, 'h2')
        group(d, s, 'Your move', 'Nothing happens on these until your team acts', YOU)
        scrim(d, s)
        w = drawer(d, s, 'Notifications', 'These never say what a report contains.', 560, close='Queue')
        if step == 'Shelf':
            shelf(d, w, 'Notices', 488)
        elif step == 'Empty':
            z = d.row(w, 'Picture', bg='tint2', r=16, h=330, just='center')
            iso.tray(d, z, 1.0)
            d.t(w, 'You are up to date.', 'h3')
            d.t(w, 'We only interrupt you when it is your move, or a deadline is a day away.', 'body', 'inkSoft', w='fill')
        else:
            body(d, w, 'Notices', step, 488)
            if STEPS[step][4]:
                toast(d, w, *STEPS[step][4], 'Notices', 36, 804, 488)
    autos(d, 'Notices')


def mobile_inbox(d, pg, X):
    import mobile as M
    steps = ['', 'Right', 'Read', 'Left', 'Archiving', 'Archived']
    for i, step in enumerate(steps + ['Deleting', 'Deleted', 'Shelf', 'AllRead']):
        s = M.m(d, pg, 'MNotices' + step, 'Mobile: ' + TITLES[step][0].lower() + TITLES[step][1:], X(i))
        M.top(d, s, 'Notifications', 'MQueue', None)
        c = d.box(s, 'Content', gap=16, pad=[20, 0, 0, 0])
        if step == 'Shelf':
            shelf(d, d.box(c, 'Shelf', gap=6, pad=[0, 20, 0, 20]), 'MNotices', 350)
        else:
            v = d.box(c, 'Rows', gap=14, pad=0)
            body(d, v, 'MNotices', step, 390, True)
            d.set(d.kids[v][0], padding=[0, 20, 0, 12])
            d.set(d.kids[v][-1], padding=[6, 20, 0, 20])
            if STEPS[step][4]:
                toast(d, s, *STEPS[step][4], 'MNotices', 12, 760, 366)
    autos(d, 'MNotices')
