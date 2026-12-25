const { save, state, sql, person, totp, code, check, done, eq, D } = require('./lib.cjs'); const fs = require('fs');
const { KEY } = state;

(async () => {
  const o = await person('owner'), d = await person('defender'), r = await person('researcher'), g = await person('guest', { fresh: true });
  const unlockTeam = async (p) => { await p.click(/^Unlock/); await p.fill('Key passphrase', KEY); await p.page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click(); await p.page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 }); };
  const unlockMine = async (p, pass) => { await p.page.locator('#unlock input[type=password]').fill(pass); await p.page.locator('#unlock button[type=submit]').click(); await p.page.locator('#unlock').waitFor({ state: 'detached', timeout: 20000 }); };
  const report = async (p, slug, asset, title, body) => { await p.go(`/programs/${slug}/report`); await p.page.getByRole('combobox', { name: /Affected system/ }).fill(asset); await p.fill('Title', title); await p.fill(/What happens, and how/, body); };

  await check('G-26', 'a new report reaches the open team queue without reloading', async () => {
    await d.go('/workspace'); await d.see('No reports yet.');
    await report(g, 'northstar', 'app.northstar.test', 'Stored XSS in profile', '1. Open the profile\n2. **Boom**'); await g.fill('Recovery passphrase', 'guest recovery phrase');
    const dl = g.page.waitForEvent('download'); await g.click('Seal and send'); await (await dl).saveAs(D + '/dl/recovery.json'); await g.see('Keep your way back', { timeout: 30000 });
    const t = Date.now(); await d.page.getByText(/One report needs you/).waitFor({ timeout: 15000 }); console.log(`     shown ${Date.now() - t} ms after the sender saw it`);
    save({ guestReport: sql(`select id from reports where guest_actor_id is not null order by created_at desc limit 1`), guestDisplay: (await d.page.locator('main a[href*="report="]').first().getAttribute('href')).match(/report=([^&]+)/)[1] }); console.log('    ', state.guestDisplay);
  });
  await check('G-18/19', 'the queue says the severity is only suggested and nobody is assigned; opens the sealed title', async () => {
    await d.see('Suggested'); await d.shot('queue'); await d.page.locator('main a[href*="report="]').first().click();
    await unlockTeam(d); await d.see('Stored XSS in profile', { timeout: 20000 });
    eq(await d.page.getByRole('combobox', { name: 'Assigned to' }).inputValue(), ''); await d.shot('report-new');
    await d.pick('Assigned to', /Dana/); await d.page.waitForTimeout(500); eq(sql(`select count(*) from reports where id='${state.guestReport}' and assigned_defender_id is not null`), '1');
  });
  await check('G-29', 'the guest opens the report from the recovery file and reads what the team writes, live', async () => {
    await d.click('Start triage'); await d.page.getByRole('button', { name: /Confirm: start triage/i }).click(); await d.see('Is it real, and is it yours?');
    await d.page.getByRole('tab', { name: 'Conversation' }).click(); await d.fill('Write to the researcher', 'Which browser did you use?'); await d.click('Seal and send'); await d.see('Which browser did you use?', { timeout: 20000 });
    await g.go('/report/restore'); await g.choose(/Recovery file|Choose your/, D + '/dl/recovery.json'); await g.fill('Recovery passphrase', 'guest recovery phrase'); await g.click('Open my report'); await g.see('Open my report', { timeout: 30000 }).catch(() => {});
    if (!/track/.test(g.page.url())) await g.click('Open my report'); await g.page.waitForURL(/track/); await unlockMine(g, 'guest recovery phrase');
    await g.see('Which browser did you use?', { timeout: 20000 }); await g.see('Stored XSS in profile'); await g.shot('guest-report');
    await g.fill('Write to the team', 'Firefox 140.'); await g.click('Send'); await g.see('Sent and sealed.', { timeout: 20000 });
    await d.see('Firefox 140.', { timeout: 15000 });
  });
  await check('G-14 guest', 'a guest adds a file; the team opens the same bytes', async () => {
    fs.writeFileSync(D + '/dl/proof.txt', 'proof ' + 'x'.repeat(5000)); await g.page.locator('[data-testid=report-files] input[type=file]').setInputFiles(D + '/dl/proof.txt'); await g.see(/proof.txt was sealed and added/, { timeout: 25000 });
    await d.go(`/workspace?report=${state.guestDisplay}`); await d.see(/Next step|Is it real/); await unlockTeam(d); const files = d.page.getByRole('button', { name: 'Open proof.txt' });
    if (!(await files.isVisible().catch(() => false))) for (const t of await d.page.getByRole('tab').all()) { await t.click(); await d.page.waitForTimeout(400); if (await files.isVisible().catch(() => false)) break; }
    await d.page.waitForTimeout(6500); /* the link from the first list has expired by now */ const dl = d.page.waitForEvent('download'); await files.click(); await (await dl).saveAs(D + '/dl/opened.txt'); eq(fs.readFileSync(D + '/dl/opened.txt', 'utf8') === fs.readFileSync(D + '/dl/proof.txt', 'utf8'), true); await d.shot('report-files');
  });
  await check('G-14 team', 'the team adds a file that the guest can open', async () => {
    fs.writeFileSync(D + '/dl/answer.txt', 'try this build'); eq(await d.page.locator('[data-testid=files-researcher] input[type=file]').count(), 0); await d.page.getByLabel('Send to the researcher: choose a file').setInputFiles(D + '/dl/answer.txt'); await d.see(/answer.txt was sealed and added/, { timeout: 25000 });
    fs.writeFileSync(D + '/dl/inside.txt', 'for us'); await d.page.getByLabel('Add for the team: choose a file').setInputFiles(D + '/dl/inside.txt'); await d.see(/inside.txt was sealed and added/, { timeout: 25000 }); await d.shot('report-files-areas'); for (const width of [390, 320]) { await d.page.setViewportSize({ width, height: 760 }); await d.page.waitForTimeout(350); eq(await d.page.evaluate(() => [...document.querySelectorAll('[role=dialog], main')].some((x) => x.scrollWidth > x.clientWidth + 1)), false); await d.shot('files-' + width); } await d.page.setViewportSize({ width: 1440, height: 1000 });
    await g.page.reload(); await g.see(/private link/); // the token leaves the address, so a reload needs the file again
    await g.go('/report/restore'); await g.choose(/Recovery file|Choose your/, D + '/dl/recovery.json'); await g.fill('Recovery passphrase', 'guest recovery phrase'); await g.click('Open my report'); await g.page.getByTestId('restored-session-card').waitFor({ timeout: 25000 }).catch(() => {}); if (!/track/.test(g.page.url())) await g.click('Open my report'); await g.page.waitForURL(/track/); await unlockMine(g, 'guest recovery phrase');
    const dl = g.page.waitForEvent('download'); await g.click('Open answer.txt'); await (await dl).saveAs(D + '/dl/back.txt'); eq(fs.readFileSync(D + '/dl/back.txt', 'utf8'), 'try this build'); eq(await g.page.locator('[data-testid=report-files] li').count(), 2); eq(await g.page.getByText('inside.txt').count(), 0); await g.shot('guest-files');
  });
  await check('G-27/30', 'the invited researcher reports to the private program and both sides can write and add files', async () => {
    await o.go('/workspace'); await report(r, 'quiet-lab', 'lab.northstar.test', 'SSRF in importer', 'Send a file URL.'); await r.click('Seal and send'); await r.see('Your report is sent.', { timeout: 30000 }); await r.link('Open the report'); await r.page.waitForURL(/hunter\/reports\/[0-9a-f-]{36}/);
    save({ privReport: r.page.url().split('/').pop() }); const href = o.page.locator('main a[href*="report=QL"]').first(); await href.waitFor({ timeout: 15000 }); save({ privDisplay: (await href.getAttribute('href')).match(/report=([^&]+)/)[1] });
    await unlockMine(r, KEY); await r.see('SSRF in importer', { timeout: 20000 });
    await o.page.locator('main a[href*="report=QL"]').first().click(); await unlockTeam(o); await o.see('SSRF in importer', { timeout: 20000 });
    await o.page.getByRole('tab', { name: 'Conversation' }).click(); await o.fill('Write to the researcher', 'Reading it now.'); await o.click('Seal and send'); await r.see('Reading it now.', { timeout: 25000 });
    await o.click('Team only'); await o.fill('Write to the team', 'Looks real to me.'); await o.click('Seal and send'); await o.see('Looks real to me.', { timeout: 20000 });
    fs.writeFileSync(D + '/dl/poc.txt', 'poc'); await r.page.locator('[data-testid=report-files] input[type=file]').setInputFiles(D + '/dl/poc.txt'); await r.see(/poc.txt was sealed and added/, { timeout: 25000 });
    await r.fill('Write to the team', 'It also works on 2.1.'); await r.click('Send'); await r.see('Sent and sealed.', { timeout: 20000 }); await o.click('With the researcher'); await o.see('It also works on 2.1.', { timeout: 15000 });
    eq(await r.page.getByText('Looks real to me.').count(), 0); await r.shot('hunter-report');
  });
  await check('G-01 list', 'the researcher sees the report, a bell with news and the private program in one place', async () => {
    await r.go('/hunter/reports'); await r.see('Quiet lab'); await r.page.getByRole('button', { name: /Notifications, \d+ unread/ }).click(); await r.see(/New message on/); await r.shot('hunter-list');
  });
  await done();
})();
