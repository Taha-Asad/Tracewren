const { save, state, sql, person, totp, code, check, done, eq, BASE, D } = require('./lib.cjs'); const fs = require('fs');
const { KEY, PASS } = state;
(async () => {
  const o = await person('owner'), d = await person('defender'), r = await person('researcher'), g = await person('guest');
  const box = (p) => p.page.getByRole('dialog');
  const unlockTeam = async (p) => { await p.click(/^Unlock/); await p.fill('Key passphrase', KEY); await box(p).getByRole('button', { name: 'Unlock' }).click(); await box(p).waitFor({ state: 'detached', timeout: 20000 }); };
  await check('security.txt', 'the owner signs it in the browser and the public file verifies as published', async () => {
    await o.go('/settings#keys'); // the private key file, exactly as the browser keeps it
    const key = await o.page.evaluate(async () => { const dbs = await indexedDB.databases(); for (const { name } of dbs) { const db = await new Promise((ok, no) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); q.onerror = no; }); for (const st of db.objectStoreNames) { const all = await new Promise((ok) => { const q = db.transaction(st).objectStore(st).getAll(); q.onsuccess = () => ok(q.result); }); const m = JSON.stringify(all).match(/-----BEGIN PGP PRIVATE KEY BLOCK-----.*?-----END PGP PRIVATE KEY BLOCK-----/); if (m) return JSON.parse('"' + m[0] + '"'); } } return null; });
    fs.writeFileSync(D + '/dl/owner.asc', key);
    await o.go('/workspace?view=programs'); await o.page.getByRole('button', { name: /^(Re-)?[Ss]ign$/ }).last().click(); await box(o).getByRole('button').filter({ hasText: /draft|preview|prepare|build/i }).first().click(); await box(o).locator('input[type=file]').setInputFiles(D + '/dl/owner.asc'); await o.fill('Key passphrase', KEY); await o.fill('Authenticator code', code('owner')); await o.shot('sign'); await o.click('Sign in browser and publish'); await box(o).waitFor({ state: 'detached', timeout: 25000 });
    const t = await (await o.page.request.get(BASE + '/api/v1/programs/northstar/security.txt')).text(); eq(t.includes('BEGIN PGP SIGNED MESSAGE'), true);
  });
  await check('settings', 'going to Settings and back loads no page and keeps the opened key; a reload closes it', async () => {
    await o.go('/workspace?report=' + state.privDisplay); await unlockTeam(o); await o.see('SSRF in importer', { timeout: 20000 });
    let loads = 0; const count = (q) => { if (q.isNavigationRequest()) loads += 1; }; o.page.on('request', count);
    const nav = o.page.getByRole('navigation', { name: 'Workspace' }), open = o.page.getByRole('button', { name: 'Reports are unlocked. Lock them' });
    await nav.getByRole('link', { name: 'Settings' }).click(); await o.page.getByRole('heading', { name: 'Your keys' }).waitFor(); await open.waitFor(); await nav.getByRole('link', { name: 'Reports' }).click(); await o.page.waitForURL(/workspace$/); await open.waitFor(); await o.page.goBack(); await o.page.getByRole('heading', { name: 'Your keys' }).waitFor(); await o.page.goBack(); await o.see('SSRF in importer'); o.page.off('request', count); eq(loads, 0);
    await o.page.reload(); await o.page.getByRole('button', { name: 'Reports are locked. Unlock them' }).waitFor();
  });
  await check('names', 'a researcher who gave no name is "Researcher" to the team, never an address', async () => {
    await o.go('/workspace?report=' + state.privDisplay); await o.page.locator('header dl > div', { hasText: /^From\s*Researcher$/ }).waitFor(); await o.page.getByRole('tab', { name: 'Conversation' }).click(); await o.page.locator('article').first().waitFor();
    eq((await o.page.locator('body').innerText()).includes('alex'), false);
  });
  await check('remove', 'removing a teammate asks for re-sealing and ends their access', async () => {
    await o.go('/workspace?view=people'); await o.page.getByRole('button', { name: /Remove Dana/ }).click(); await box(o).getByLabel('Authenticator code').fill(code('owner')); await o.shot('remove'); await box(o).getByRole('button', { name: 'Remove member' }).click(); await o.see(/Dana Defender was removed/, { timeout: 15000 });
    await o.page.getByRole('link', { name: 'Re-seal reports' }).waitFor();
    eq((await d.page.request.get(BASE + '/api/v1/reports/' + state.guestReport + '/attachments')).status() >= 401, true);
    eq((await d.page.request.get(BASE + '/api/v1/hunter/programs/quiet-lab')).status(), 403);
  });
  const resealAll = async () => {
    await o.go('/settings#reseal'); await o.click('Unlock to re-seal'); await box(o).getByLabel('Key passphrase').fill(KEY); await box(o).getByRole('button', { name: 'Unlock' }).click(); await box(o).waitFor({ state: 'detached', timeout: 20000 });
    await o.click(/^Re-seal \d+ report/); await o.see('Every report is sealed for the right people.', { timeout: 40000 }); await o.shot('resealed');
    eq(sql("select count(*) from reports r join programs p on p.id=r.program_id where p.slug in ('northstar','quiet-lab') and r.report_recipient_version<>p.recipient_set_version"), '0');
  };
  await check('reseal', 'the owner re-seals a report after a removal, and one with messages, score, fixes, retests and a file', async () => {
    sql("update programs set recipient_set_version=recipient_set_version+1 where slug='quiet-lab'"); await resealAll();
    await o.go('/workspace?report=' + state.privDisplay); await unlockTeam(o); await o.see('SSRF in importer', { timeout: 20000 }); await o.page.getByRole('tab', { name: 'Conversation' }).click(); await o.see('It also works on 2.1.'); await o.click('Team only'); await o.see('Looks real to me.');
    await r.go('/hunter/reports/' + state.privReport); await r.page.locator('#unlock input[type=password]').fill(KEY); await r.page.locator('#unlock button[type=submit]').click(); await r.see('Reading it now.', { timeout: 20000 }); await r.see('Only staff can reach the importer.'); const dl = r.page.waitForEvent('download'); await r.click('Open poc.txt'); await (await dl).saveAs(D + '/dl/poc2.txt'); eq(fs.readFileSync(D + '/dl/poc2.txt', 'utf8'), 'poc');
    await o.go('/workspace?report=' + state.guestDisplay); await unlockTeam(o); await o.see('Stored XSS in profile', { timeout: 20000 }); const d2 = o.page.waitForEvent('download'); await o.click('Open proof.txt'); await (await d2).saveAs(D + '/dl/after.txt'); eq(fs.readFileSync(D + '/dl/after.txt', 'utf8') === fs.readFileSync(D + '/dl/proof.txt', 'utf8'), true);
  });
  await check('G-33', 'the last person who can read a program cannot be removed', async () => {
    await o.go('/workspace?view=people'); await o.page.getByRole('button', { name: /Remove Olive/ }).first().click(); await box(o).getByLabel('Authenticator code').fill(code('owner')); await box(o).getByRole('button', { name: 'Remove member' }).click(); await o.see(/only person who can read/); await o.shot('last-defender');
  });
  await check('G-29 link', 'the guest replaces the private link, the new recovery file works and the old one does not', async () => {
    const open = async (file) => { await g.go('/report/restore'); await g.choose(/Recovery file|Choose your/, file); await g.fill('Recovery passphrase', 'guest recovery phrase'); await g.click('Open my report'); await g.page.getByTestId('restored-session-card').waitFor({ timeout: 25000 }).catch(() => {}); if (!/track/.test(g.page.url())) await g.click('Open my report'); await g.page.waitForURL(/track/); };
    await open(D + '/dl/recovery.json'); await g.page.locator('#unlock input[type=password]').fill('guest recovery phrase'); await g.page.locator('#unlock button[type=submit]').click(); await g.page.locator('#unlock').waitFor({ state: 'detached', timeout: 20000 });
    const dl = g.page.waitForEvent('download', { timeout: 30000 }); await g.click('Replace my private link'); await g.shot('rotate'); await g.fill('Recovery passphrase', 'guest recovery phrase'); await g.click('Replace the link'); const f = await dl; await f.saveAs(D + '/dl/recovery2.json'); await g.page.waitForTimeout(1500); await g.shot('rotated');
    await open(D + '/dl/recovery2.json'); await g.see('Your access', { timeout: 15000 }); await open(D + '/dl/recovery.json'); await g.see('This private link does not open anything.', { timeout: 15000 });
  });
  await check('G-04 phone', 'the owner moves the authenticator to a new phone with a recovery code', async () => {
    await o.go('/settings#sign-in'); await o.click('Move to a new phone'); const secret = (await o.page.locator('code').first().innerText()).replace(/\s/g, ''); await o.page.getByLabel('Password').first().fill(PASS); await o.page.getByRole('textbox', { name: 'Recovery code' }).fill(state.codes[1]); await o.fill('Six-digit code from the new app', totp(secret)); await o.shot('new-phone'); await o.click('Use the new app'); await o.see('The new app is in use.', { timeout: 15000 }); save({ owner: { ...state.owner, secret } });
  });
  // Last on purpose: a moved clock stays moved for every later page of this person.
  await check('auto-lock', 'an unlocked key locks itself after 15 minutes without use, and a half-written message stays', async () => {
    const page = await o.ctx.newPage(); await page.clock.install();
    await page.goto(BASE + '/workspace?report=' + state.privDisplay); await page.getByRole('button', { name: /Unlock them/ }).click();
    await page.getByRole('dialog').getByLabel('Key passphrase').fill(KEY); await page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click(); await page.getByText('SSRF in importer').first().waitFor({ timeout: 20000 });
    await page.getByRole('tab', { name: 'Conversation' }).click(); await page.getByLabel('Write to the researcher').fill('half a thought');
    await page.clock.fastForward('14:00'); eq(await page.getByText('SSRF in importer').count() > 0, true);
    await page.clock.fastForward('02:00'); await page.getByRole('button', { name: /Unlock them/ }).waitFor(); await page.getByText('SSRF in importer').first().waitFor({ state: 'detached' });
    eq(await page.getByLabel('Write to the researcher').inputValue(), 'half a thought'); await page.close();
  });
  await done();
})();
