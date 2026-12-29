"""Linking a fix by picking from the repository's recent commits (SCR-04, FR-6.2)."""
import iso
from kit import *

# (day, [(id, message, author, time)])
LOG = [('Monday 19 October', [('9b07d3e', 'Check workspace membership before export', 'Mina Patel', '13:41'), ('6e12c90', 'Add tests for exports across workspaces', 'Mina Patel', '13:02')]),
       ('Sunday 18 October', [('d40b7a1', 'Cache invoice totals', 'Jonah Brooks', '17:26'), ('2fa9e66', 'Rename the export button', 'Ines Costa', '10:14')]),
       ('Saturday 17 October', [('71c3d08', 'Raise the export timeout to 60 seconds', 'Jonah Brooks', '16:48')])]
OLD = [('a85f210', 'Release v0.8.3', 'Jonah Brooks', '17 Oct, 09:30')]
LOG2 = [('Thursday 22 October', [('c51e8aa', 'Scope recent exports to the caller\u2019s workspaces', 'Mina Patel', '09:18')]),
        ('Wednesday 21 October', [('e07f4b2', 'Share one membership check between routes', 'Mina Patel', '16:55'), ('83ad1c5', 'Update invoice footer', 'Ines Costa', '11:20')])]
OLD2 = [('9b07d3e', 'Check workspace membership before export', 'Attempt 1, retest failed', None)]


def crow(d, p, c, on=False, off=False, dest=None, pad=18):
    i, msg, who, tm = c
    r = d.row(p, 'Commit ' + i, gap=14, pad=[10, pad, 10, pad], bg='tint2' if on else None, line='line', sides=[0, 0, 1, 0])
    b = d.row(r, 'Mark', w=20, h=20, r=10, bg='white' if not off else 'tint2', line='action' if on else 'lineStrong' if not off else 'line', lw=2 if on else 1.5, just='center')
    if on:
        d.rect(b, 0, 0, 9, 9, 'action', 4.5, 'Chosen')
    w = d.box(r, 'Words', gap=0)
    d.t(w, msg, 'uiB' if on else 'uiM', 'inkSoft' if off else 'ink', w='fill')
    d.t(w, who + (', ' + tm if tm else ''), 'cap', 'inkSoft', w='fill')
    d.t(r, i, 'monoM', 'inkSoft' if off else 'teal')
    if dest:
        d.go(r, dest, 'state')
    return r


def clist(d, p, chosen=None, log=LOG, old=OLD, dest=None, note_old='Dated before the report. Choose one only if it was merged later', pad=18, h='fill'):
    """The scrolling list. Commits that cannot be the fix stay visible, switched off, with the reason."""
    b = d.box(p, 'Recent commits', gap=0, line='lineStrong', r=12, h=h, bg='white', clip=True, overflow='vertical')
    for day, cs in log:
        d.t(d.row(b, day, pad=[7, pad, 7, pad], bg='tint'), day, 'capM', 'inkSoft')
        for c in cs:
            crow(d, b, c, c[0] == chosen, dest=dest if dest and c[0] != chosen and c is log[0][1][0] else None, pad=pad)
    if old:
        d.t(d.row(b, 'Cannot be the fix', pad=[7, pad, 7, pad], bg='tint'), note_old, 'capM', 'inkSoft', w='fill')
        for c in old:
            crow(d, b, c, off='before' not in note_old, pad=pad)
    return b


def where(d, w):
    r = d.row(w, 'Where', gap=14, align='min')
    field(d, r, 'Repository', 'northstar/api', trail='down', h=44)
    field(d, r, 'Release branch', 'main', trail='down', h=44)


def find(d, w, value='', dest=None):
    b = d.row(w, 'Search commits', gap=10, h=44, pad=[0, 14, 0, 14], r=10, bg='white', line='action' if value else 'lineStrong', lw=2 if value else 1)
    icon(d, b, 'search', 'inkSoft', 18)
    d.t(b, value or 'Search by message, author or ID', 'ui', 'ink' if value else 'inkSoft', w='fill')
    if value:
        icon(d, b, 'x', 'inkSoft', 18)
    if dest:
        d.go(b, dest, 'state')


def fresh(d, w, text='Read from GitHub just now. We never write to it.'):
    r = d.row(w, 'Source', gap=8)
    icon(d, r, 'retry', 'teal', 16)
    d.t(r, text, 'cap', 'inkSoft', w='fill')


def picker(d, pg, X):
    from fixes import ACC, FAILED, over, tabs2

    def base(key, title, xy, sub='Choose the commit that fixes it. The report stays open until a retest passes.'):
        w = over(d, pg, key, title, xy, ACC, 'Link the fix', sub, 'ReportAccepted', w=680)
        d.set(w, gap=16)
        tabs2(d, w, ('Code commit', 'Configuration'), 'Code commit', (None, 'FixSnapshot'))
        return w

    w = base('ProposeFix', 'Link a fix: recent commits', X(0))
    where(d, w)
    find(d, w, dest='FixSearch')
    clist(d, w, dest='FixChosen')
    fresh(d, w)
    actions(d, w, [('Choose a commit', None, 'off'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    w = base('FixChosen', 'Link a fix: commit chosen', X(1))
    where(d, w)
    find(d, w, dest='FixSearch')
    clist(d, w, '9b07d3e')
    field(d, w, 'What changed, shared with Alex', 'For example: exports now check who is asking.', h=72, ph=True, help='Write this yourself. Commit messages stay private and are never copied here.')
    actions(d, w, [('Link 9b07d3e', 'ReportLinked', 'primary', 'drawerOut'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    w = base('FixSearch', 'Link a fix: search commits', X(2))
    where(d, w)
    find(d, w, 'export')
    hits = [('3 commits mention \u201cexport\u201d', [LOG[0][1][0], LOG[0][1][1], LOG[2][1][0]])]
    clist(d, w, log=hits, old=None, dest='FixChosen', h='hug')
    fresh(d, w, 'Searched main since the report arrived.')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Choose a commit', None, 'off'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    w = over(d, pg, 'ProposeFix2', 'Link a second fix', X(3), FAILED, 'Link the second fix', 'Attempt 2. Attempt 1 stays on the record as failed.', 'ReportFailed', w=680)
    d.set(w, gap=16)
    where(d, w)
    clist(d, w, 'c51e8aa', LOG2, OLD2, note_old='Already tried', h='hug')
    field(d, w, 'What changed, shared with Alex', 'Every export route now goes through the same membership check.', h=72)
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Link c51e8aa', 'ReportLinked2', 'primary', 'drawerOut'), ('Cancel', 'ReportFailed', 'quiet', 'drawerOut')])

    # edges
    w = base('FixLoading', 'Edge: commits loading', X(0, 1))
    where(d, w)
    find(d, w)
    b = d.box(w, 'Loading', gap=0, line='lineStrong', r=12, h='fill', clip=True)
    for i in range(7):
        r = d.row(b, 'Loading row', gap=14, pad=[15, 18, 15, 18], line='line', sides=[0, 0, 1, 0])
        d.box(r, 'Bone', None, w=20, h=20, r=10, bg='tint2')
        c = d.box(r, 'Bones', gap=8)
        d.box(c, 'Bone', None, w=(300, 260, 220, 340, 240, 280, 200)[i], h=12, r=4, bg='tint2')
        d.box(c, 'Bone', None, w=130, h=9, r=4, bg='tint')
    actions(d, w, [('Choose a commit', None, 'off'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    w = base('FixMissing', 'Edge: commit not merged yet', X(1, 1))
    where(d, w)
    find(d, w, 'membership')
    c = d.row(w, 'Not on main', gap=24, bg='tint', r=14, pad=20)
    iso.commits(d, c, .52, missing=True)
    q = d.box(c, 'Words', gap=8)
    d.t(q, 'Not on main yet.', 'h4', w='fill')
    d.t(q, 'One matching commit is on fix/export-check. Merge it first, so Alex tests what your customers run.', 'ui', 'inkSoft', w='fill')
    clist(d, w, log=[], h='hug', old=[('9b07d3e', 'Check workspace membership before export', 'Mina Patel', 'today, 13:20')], note_old='On fix/export-check. You can link it once it reaches main')
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Check again', 'ProposeFix', 'quiet'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    w = base('FixGithubDown', 'Edge: GitHub is not answering', X(2, 1))
    where(d, w)
    note(d, w, 'GitHub is limiting requests until 14:20.', 'The list cannot load. The report is unchanged, and your note is kept in this browser.', 'wait', 'Try again', dest='ProposeFix')
    field(d, w, 'Or paste the commit ID', '9b07d3e', mono=True, ic='commit', help='We still have to check it with GitHub, so linking has to wait too.')
    field(d, w, 'What changed, shared with Alex', 'Exports now check workspace membership.', h=72)
    d.box(w, 'Spring', None, h='fill')
    actions(d, w, [('Link it', None, 'off'), ('Cancel', 'ReportAccepted', 'quiet', 'drawerOut')])

    for i, (key, title, h, b, acts) in enumerate((('FixNoNew', 'Edge: nothing new since the report', 'Nothing has reached main since the report.', 'The last commit was a85f210 on 17 October, two hours before Alex wrote. Merge the fix, or attach a configuration change.', [('Check again', 'ProposeFix'), ('Attach a configuration', 'FixSnapshot', 'quiet')]),
                                                 ('FixNoGithub', 'Edge: GitHub not connected', 'Connect GitHub to see your commits.', 'We ask for read access to one repository. You can also attach a configuration change without it.', [('Connect GitHub', 'Github', 'primary', 'page'), ('Attach a configuration', 'FixSnapshot', 'quiet')]))):
        w = base(key, title, X(3 + i, 1))
        d.box(w, 'Spring', None, h='fill')
        z = d.row(w, 'Picture', bg='tint2', r=16, h=360, just='center')
        (iso.commits if i == 0 else iso.unplugged)(d, z, .95 if i == 0 else .85, **({'missing': True} if i == 0 else {}))
        d.t(w, h, 'h3', w='fill')
        d.t(w, b, 'body', 'inkSoft', w='fill')
        actions(d, w, acts)
        d.box(w, 'Spring', None, h='fill')
