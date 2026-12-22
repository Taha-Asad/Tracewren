"""Start page and the working design guide: colour, type, the track, illustrations and motion."""
import iso
from engine import EASE, MOTION, TOKENS
from kit import *


def sheet(d, pg, key, title, x, y, h1, sub, w=1440):
    s = d.screen(pg, key, title, x, y, w=w, bg='sheet', gap=44, pad=[72, 72, 88, 72])
    c = d.box(s, 'Heading', gap=12)
    d.t(c, h1, 'h1', w='fill')
    d.t(c, sub, 'lead', 'inkSoft', w='fill', maxWidth=860)
    return s


def start(d, pg):
    s = d.screen(pg, 'Start', 'Start here', 0, 0, bg='deep', fixed=True)
    r = d.row(s, 'Cover', gap=20, h='fill', pad=[0, 40, 0, 72])
    c = d.box(r, 'Words', gap=22)
    logo(d, c, 'onDeep', 56)
    d.t(c, 'BugBountyTracker', 'hero', 'onDeep', w='fill')
    d.t(c, 'Product design, version 7. Every screen, its edge states and the motion between them.', 'lead', 'onDeepSoft', w=520)
    a = d.box(c, 'Flows', gap=0, pad=[14, 0, 0, 0], w=520)
    for l, dest in (('Visit the site and send a report', 'LandingIntro'), ('Open a report, fix it, see the retest', 'QueueLocked'), ('Set up a program', 'Register'), ('Researcher on a phone', 'MLanding'), ('Every screen and edge state', 'GIndex')):
        q = d.row(a, l, h=58, line='lineDeep', sides=[1, 0, 0, 0])
        d.t(q, l, 'h4', 'onDeep', w='fill')
        icon(d, q, 'arrow', 'onDeep', 20)
        d.go(q, dest, 'page')
    iso.stack(d, r, 1.05, 138, ground='deep2')


def guide(d, pg):
    s = sheet(d, pg, 'GColour', 'Colour', 1540, 0, 'One hue, and one warm exception.', 'Everything is teal. Warm interface colours appear only when something failed or a person has to act. Every colour has a dark value.')
    for t, use, ks in (('Surfaces', 'Lightest where people read', ('canvas', 'sheet', 'white', 'tint', 'tint2', 'line')), ('Ink and action', 'Text, primary buttons, solid track', ('ink', 'inkSoft', 'teal', 'action', 'accent', 'accentSoft')), ('Team only', 'A dark surface means the researcher cannot see it, or it is our frame', ('deep', 'deep2', 'lineDeep', 'onDeep', 'onDeepSoft')), ('Attention', 'Failed, late or waiting on someone', ('ember', 'emberFill', 'emberSoft', 'honey', 'honeySoft'))):
        r = d.row(s, t, gap=32, align='min', pad=[20, 0, 0, 0], line='lineStrong', sides=[1, 0, 0, 0])
        c = d.box(r, 'Role', gap=4, w=250)
        d.t(c, t, 'h4', w='fill')
        d.t(c, use, 'sm', 'inkSoft', w='fill')
        q = d.row(r, 'Swatches', gap=0, align='min')
        for k in ks:
            c = d.box(q, k, gap=6, w='fill')
            d.box(c, 'Swatch', None, h=92, bg=k, line='line')
            d.t(c, k, 'smM', w='fill')
            d.t(c, '%s\n%s' % TOKENS[k], 'mono', 'inkSoft', w='fill')

    s = sheet(d, pg, 'GType', 'Type', 3080, 0, 'Geist does the talking. Geist Mono only shows real data.', 'Large headlines on public pages. Inside the product, one tight scale so rows and forms stay calm.')
    for st, say in (('hero', 'Proof the fix worked'), ('h1', 'A failed fix goes back'), ('h2', 'Three reports need you today'), ('h3', 'Workspace export crosses the boundary'), ('h4', 'How to reproduce it'), ('lead', 'Researchers report through a channel sealed in their own browser.'), ('body', 'The same helper is used in another route. I will check it before we ship.'), ('ui', 'Alex has until 2 November.'), ('sm', '4 KB, sealed 17 October'), ('mono', 'GET /api/exports?workspace_id=B')):
        from engine import TYPE
        r = d.row(s, st, gap=32, pad=[14, 0, 0, 0], line='line', sides=[1, 0, 0, 0], align='center')
        d.t(r, st, 'smM', w=80)
        d.t(r, '%d / %d  %s' % TYPE[st][:3], 'mono', 'inkSoft', w=200)
        d.t(r, say, st, w='fill')

    s = sheet(d, pg, 'GTrack', 'The loop track', 0, 1500, 'The track shows what really happened.', 'It is the one signature element. It appears in every row, on every report and across the landing page, and it always means the same thing.')
    for t, b, a in (('On its way', 'Solid has happened. Dashed has not.', (3, 0, None)), ('Turned back', 'A failed retest draws a line back to Fix. It never disappears.', (3, 1, None)), ('Verified', 'Closes with a filled station.', (4, 1, 'verified')), ('Never retested', 'Ends open. A timeout must not look like a fix.', (4, 0, 'timeout')), ('Closed early', 'Duplicate, spam or accepted risk: the line simply stops.', (1, 0, 'stopped'))):
        r = d.row(s, t, gap=48, pad=[26, 0, 0, 0], line='lineStrong', sides=[1, 0, 0, 0], align='min')
        c = d.box(r, 'Words', gap=4, w=290)
        d.t(c, t, 'h4', w='fill')
        d.t(c, b, 'ui', 'inkSoft', w='fill')
        track(d, r, 730, *a, big=True)
        track(d, r, 190, *a)

    s = sheet(d, pg, 'GArt', 'Illustrations', 1540, 1500, 'One set of objects, and one beetle.', 'Drawn for this product on a 30-degree grid. The beetle reacts to what happened: it sleeps in an empty inbox, pushes the lock down, carries a loose cable. Amber belongs to the beetle alone, so it never means a warning.')
    r = d.box(s, 'Library', None, w=1296, h=1640)
    for i, (n, fn) in enumerate(iso.SCENES.items()):
        x, y = (i % 4) * 324, (i // 4) * 330
        fn(d, r, .36 if n == 'Layers' else .62, x=x + 20, y=y)
        d.t(r, n, 'smM', x=x + 20, y=y + 270)

    s = sheet(d, pg, 'GMotion', 'Motion', 3080, 1500, 'Motion explains where something went.', 'Eight moves, each with one job. Nothing loops and nothing bounces. With reduced motion turned on, every move becomes a 120 ms fade and the sealing steps change without travel.')
    for nm, key, what, where in (('Assemble', 'assemble', 'The three layers separate, once', 'First landing visit'), ('Carry', 'carry', 'The row\u2019s track grows into the report\u2019s track', 'Reports to a report, and back'), ('Seal', 'seal', 'Words become ciphertext as the lock drops', 'Sending a report'), ('Page', 'page', 'The dark bar stays put while the content changes', 'Between sections'), ('Step', 'step', 'The next question pushes in from the right', 'Onboarding and sign-in'), ('Swipe', 'swipe', 'A notification follows the finger, then leaves sideways', 'Read, archive, delete'), ('Drawer', 'drawer', 'Work slides in beside the report', 'Scoring, fixes, retests'), ('Settle', 'state', 'A quick fade in place', 'Tabs, errors, dialogs')):
        tr, dr, ms, ez = MOTION[key]
        r = d.row(s, nm, gap=32, pad=[18, 0, 0, 0], line='lineStrong', sides=[1, 0, 0, 0])
        d.t(r, nm, 'h4', w=130)
        c = d.box(r, 'Words', gap=2)
        d.t(c, what, 'uiM', w='fill')
        d.t(c, where, 'sm', 'inkSoft', w='fill')
        d.t(r, '%d ms' % ms, 'h4', w=110)
        x1, y1, x2, y2 = EASE[ez]
        d.t(r, 'cubic-bezier(%g, %g, %g, %g)' % EASE[ez], 'mono', 'inkSoft', w=280)
        g = d.box(r, 'Curve', None, w=96, h=72, bg='tint2', r=8)
        d.path(g, [(12, 60), ('C', 12 + 72 * x1, 60 - 48 * y1, 12 + 72 * x2, 60 - 48 * y2, 84, 12)], None, 'action', 2.5, name='Easing')
    d.t(s, 'Carry, frame by frame', 'h3')
    r = d.row(s, 'Storyboard', gap=24, align='min')
    for cap, w, a, bg in (('0 ms: the row is pressed', 190, False, 'sheet'), ('180 ms: neighbours fade, the track widens', 300, False, 'tint'), ('520 ms: stations are labelled, text arrives', 380, False, 'tint2')):
        c = d.box(r, cap, gap=14, w='fill')
        q = d.box(c, 'Frame', None, h=170, bg='white', r=12, line='line')
        track(d, q, w - 40, 3, 1)
        d.set(d.kids[q][-1], x=24, y=70 if w < 300 else 44 if w < 380 else 30)
        d.t(c, cap, 'sm', 'inkSoft', w='fill')

    s = sheet(d, pg, 'GRules', 'Rules for new screens', 0, 3300, 'Seven rules for anything added later.', 'Use these to judge a new screen before it is built.')
    for t, b in (('Say whose move it is.', 'The first sentence on a working screen names the next action and who takes it.'), ('One primary button.', 'If two actions look equally important, the screen has not decided yet.'), ('Dark means hidden from the researcher.', 'Team notes and sealed content sit on deep teal. Shared content never does.'), ('Keep what people typed.', 'Every error leaves the form intact and says how to recover, next to the field.'), ('Never let an unverified report look fixed.', 'The open end, the wording and the colour all have to agree.'), ('Colour is never alone.', 'Severity also shows filled blocks and a word. Status also shows shape.'), ('44 pixels to touch, 320 to fit.', 'Focus is a 2-pixel action-coloured ring with a 2-pixel gap, on every control.')):
        r = d.row(s, t, gap=48, pad=[20, 0, 0, 0], line='lineStrong', sides=[1, 0, 0, 0], align='min')
        d.t(r, t, 'h4', w=460)
        d.t(r, b, 'body', 'inkSoft', w='fill')
    r = d.row(s, 'Control states', gap=28, pad=[10, 0, 0, 0])
    for nm, kind in (('Rest', 'primary'), ('Hover', 'primary'), ('Focus', 'primary'), ('Pressed', 'primary'), ('Working', 'primary'), ('Off', 'off')):
        c = d.box(r, nm, gap=10, w='hug')
        w = d.box(c, 'Ring', w='hug', pad=4, r=14, line='action' if nm == 'Focus' else None, lw=2)
        b = btn(d, w, 'Sealing' if nm == 'Working' else 'Seal and send', kind, 'retry' if nm == 'Working' else None)
        if nm == 'Hover':
            d.set(b, opacity=.9)
        if nm == 'Pressed':
            d.set(b, opacity=.78)
        d.t(c, nm, 'sm', 'inkSoft')


def index(d, pg):
    """Every screen as a link, so no edge state needs hunting for on the canvas."""
    s = sheet(d, pg, 'GIndex', 'Every screen', 1540, 4000, 'Open any screen from here.', 'Most edge states depend on something going wrong, so they cannot be reached by clicking through a normal visit. This list opens each one.')
    names = {v: k for k, v in d.pages.items()}
    groups = {}
    for key, sc in d.screens.items():
        if sc['page'] != pg:
            groups.setdefault(names[sc['page']], []).append((key, sc['title']))
    for g, items in groups.items():
        r = d.row(s, g, gap=32, pad=[22, 0, 0, 0], line='lineStrong', sides=[1, 0, 0, 0], align='min')
        c = d.box(r, 'Name', gap=2, w=230)
        d.t(c, g.lstrip('0123456789 '), 'h4', w='fill')
        d.t(c, '%d screens' % len(items), 'sm', 'inkSoft', w='fill')
        n = -(-len(items) // 3)
        for j in range(3):
            c = d.box(r, 'Column', gap=0)
            for key, title in items[j * n:(j + 1) * n]:
                q = d.row(c, title, h=44)
                d.t(q, title.replace('Edge: ', '')[:1].upper() + title.replace('Edge: ', '')[1:], 'uiM' if 'Edge' not in title else 'ui', 'teal', w='fill')
                d.go(q, key, 'state')
