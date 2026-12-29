"""Plays the prototype in FigCraft's real presenter with mouse clicks, on a copy of the file.
usage: playback.py <file.figcraft> <folder for captures> [port]"""
import json
import os
import socket
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.environ.get('FIGCRAFT', os.path.expanduser('~/Applications/figcraft-0.7.0-linux-x86_64.AppImage'))
FILE, OUT = sys.argv[1], sys.argv[2]
PORT = int(sys.argv[3]) if len(sys.argv) > 3 else 7996
FOLD = 835  # keep clicks above the presenter toolbar
PART = os.environ.get('PART', 'all')  # flows, swipes or all
led = json.load(open(os.path.join(HERE, 'ledger.json')))
S = led['screens']
KEY = {s['id']: k for k, s in S.items()}
TEXT = {i: s for i, s, *_ in led['texts']}
os.makedirs(OUT, exist_ok=True)
app = subprocess.Popen([APP, '--control', str(PORT), FILE], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(60):
    try:
        sock = socket.create_connection(('127.0.0.1', PORT), timeout=2)
        break
    except OSError:
        time.sleep(.5)
sock.settimeout(40)
wire, seq, steps, failed = sock.makefile('rwb'), 0, 0, []


def call(method, params=None):
    global seq
    seq += 1
    wire.write((json.dumps({'id': seq, 'method': method, 'params': params or {}}) + '\n').encode())
    wire.flush()
    r = json.loads(wire.readline())
    if not r.get('ok'):
        raise RuntimeError(str(r)[:400])
    return r['result']


def do(command, **params):
    return call('engine.execute', {'command': command, 'params': params})


def here():
    return call('ui.inspect')['presenter']


def shot(name):
    call('ui.screenshot', {'path': os.path.join(OUT, name + '.png')})


def present(key):
    do('proto.present', start=S[key]['id'])
    time.sleep(.3)


def wait(dest, limit=6):
    end = time.time() + limit
    while time.time() < end:
        if KEY.get(here()['current']) == dest:
            return True
        time.sleep(.05)
    return False


def click(dest, frames=0, scroll=0):
    """Click whichever hotspot on this screen leads to dest."""
    global steps
    src = KEY.get(here()['current'])
    ids = [n for n, d, m, t in led['links'] if d == dest and t == 'onClick']
    for _ in range(16):
        hs = [h for h in here()['hotspots'] if h['id'] in ids and h['rect'][3] > h['rect'][1] and h['rect'][1] >= 40 and (h['rect'][1] + h['rect'][3]) / 2 < FOLD]
        if hs:
            a, b, c, e = hs[0]['rect']
            x, y = (a + c) / 2, (b + e) / 2
            call('ui.input', {'events': [{'move': [x, y]}, {'down': [x, y]}, {'up': [x, y]}]})
            for f in range(frames):
                time.sleep(.06)
                shot('%s-to-%s-%d' % (src, dest, f))
            if wait(dest, 3):
                steps += 1
                time.sleep(.45)
                return
        call('ui.input', {'events': [{'move': [700, 600]}, {'scroll': [0, -420]}]})
        time.sleep(.35)  # let the scroll settle before aiming
    failed.append((src, dest))
    present(dest)



def drag(label, dx, dest, then=None):
    """Press on the row, move sideways, let go."""
    global steps
    src = KEY.get(here()['current'])
    ids = [n for n, d, m, t in led['links'] if t == 'onDrag' and d == dest]
    h = next(h for h in here()['hotspots'] if h['id'] in ids)
    a, b, c, e = h['rect']
    x, y = (a + c) / 2, (b + e) / 2
    call('ui.input', {'events': [{'move': [x, y]}, {'down': [x, y]}]})
    for i in range(1, 7):
        call('ui.input', {'events': [{'move': [x + dx * i / 6, y]}]})
        time.sleep(.03)
    call('ui.input', {'events': [{'up': [x + dx, y]}]})
    time.sleep(.09)
    shot('swipe-' + label)
    # a right swipe carries on by itself, so its end state counts as arriving
    if wait(then or dest, 3):
        steps += 1
        time.sleep(.3)
        shot('swiped-' + label)
    else:
        failed.append((src, dest, 'drag'))
        present(dest)


try:
    do('proto.presentOptions', scale='fit', deviceFrame=False, hotspotHints=False)
    if PART != 'swipes':
        present('LandingIntro')
        for i in range(5):
            shot('assemble-%d' % i)
            time.sleep(.12)
        if not wait('Landing'):
            failed.append(('LandingIntro', 'Landing'))
        time.sleep(1.2)
        shot('landing-settled')
        for d in ('Directory', 'Program', 'Access', 'Compose'):
            click(d)
        click('Seal1')
        for i in range(6):
            shot('seal-%d' % i)
            time.sleep(.2)
        if not wait('Receipt', 8):
            failed.append(('Seal3', 'Receipt'))
        time.sleep(.6)
        shot('receipt')
        present('Queue')
        shot('queue')
        click('Report', frames=5)
        shot('report-settled')
        present('MLanding')
        shot('mobile')
        present('Start')
        click('LandingIntro')
        wait('Landing')
        time.sleep(1.2)
        shot('from-start')
        for start, path in (('QueueLocked', ('Unlock',)), ('Queue', ('Notices', 'ReportFailed', 'ProposeFix2', 'ReportLinked2', 'Deploy2', 'FixHistory')), ('Verified', ('ReopenWhy', 'Reopened')), ('ReportLinked', ('WithdrawWhy', 'ReportAccepted')), ('Keys', ('RecoverStart', 'RecoverCode', 'RecoverFile', 'RecoverRun')), ('GithubBad', ('GithubCode', 'Github')), ('LearnTeam', ('Onb1',)), ('MLanding', ('MLearn',)), ('ReportAccepted', ('ProposeFix', 'FixChosen', 'ReportLinked')), ('Queue', ('Spaces', 'QueueLarkspur')), ('Spaces', ('MySpace',)), ('Learn', ('Lesson', 'Lesson2', 'Lesson3', 'Compose')), ('MReport', ('MPick', 'MPicked')), ('MQueue', ('MSpaces', 'MQueueLarkspur')),
                            ('ReportLinked', ('Deploy',)), ('Register', ('VerifyEmail',)), ('Queue', ('Search',)), ('Start', ('GIndex', 'AuditBad')),
                            ('MLanding', ('MProgram', 'MCompose')), ('MTrack', ('MRetest', 'MRetestFail', 'MFailed'))):
            present(start)
            for d in path:
                click(d)
    if PART != 'flows':
        for k in ('', 'M'):
            present(k + 'Notices')
            drag(k + 'left', -170, k + 'NoticesLeft')
            click(k + 'NoticesArchiving')
            for i in range(3):
                shot('%sarchive-%d' % (k, i))
                time.sleep(.05)
            if not wait(k + 'NoticesArchived'):
                failed.append((k + 'NoticesArchiving', 'Archived'))
            time.sleep(.6)
            shot(k + 'archived')
            click(k + 'Notices')
            drag(k + 'right', 130, k + 'NoticesRight', k + 'NoticesRead')
    print(PART, 'actions that arrived:', steps, 'failed:', failed or 'none')
finally:
    app.terminate()
