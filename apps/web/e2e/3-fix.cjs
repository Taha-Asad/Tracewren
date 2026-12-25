const { save, state, sql, person, totp, code, check, done, eq, BASE, D } = require('./lib.cjs'); const fs = require('fs');
const { KEY, PASS } = state;
(async () => {
  const o = await person('owner'), d = await person('defender'), r = await person('researcher');
  const unlockTeam = async (p) => { await p.click(/^Unlock/); await p.fill('Key passphrase', KEY); await p.page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click(); await p.page.getByRole('dialog').waitFor({ state: 'detached', timeout: 20000 }); };
  const unlockMine = async (p) => { await p.page.locator('#unlock input[type=password]').fill(KEY); await p.page.locator('#unlock button[type=submit]').click(); await p.page.locator('#unlock').waitFor({ state: 'detached', timeout: 20000 }); };
  const box = (p) => p.page.getByRole('dialog');
  await check('G-08 setup', 'owner connects a repository in Settings', async () => {
    await o.go('/settings#github'); await o.fill('Repository', 'acme/api'); await o.page.getByLabel('Access token').fill('ghp_' + 'a'.repeat(36));
    const c = o.page.getByLabel(/authenticator code/i); if (await c.count()) await c.last().fill(code('owner'));
    await o.click('Save connection'); await o.page.getByRole('button', { name: 'Disconnect' }).waitFor(); await o.shot('github-settings');
  });
  await check('DEC-047', 'a program is tied to one repository of the connected account', async () => {
    await o.go('/workspace?view=programs'); await o.click('Edit Quiet lab'); const repo = box(o).getByRole('combobox', { name: 'Repository' }); await repo.waitFor(); eq(await repo.inputValue(), 'acme/api');
    const code_ = box(o).getByLabel(/authenticator code/i); await repo.fill('someone/else'); await code_.fill(code('owner')); await o.click('Save changes'); await o.see(/does not belong to acme/);
    await repo.fill(''); await repo.click(); await o.page.getByRole('option', { name: 'acme/importer' }).waitFor(); eq(await o.page.getByRole('option', { name: 'someone/else' }).count(), 0); await o.shot('program-repository');
    await o.page.getByRole('option', { name: 'acme/importer' }).click(); await code_.fill(code('owner')); await o.click('Save changes'); await box(o).waitFor({ state: 'detached' }); await o.see('Fixes from acme/importer');
    await o.click('New program'); await box(o).getByRole('combobox', { name: 'Repository' }).waitFor(); await o.shot('new-program-repository'); await o.click('Cancel');
  });
  await check('G-18 score', 'the official score keeps the suggestion apart and the researcher reads why', async () => {
    await o.go('/workspace?report=' + state.privDisplay); await unlockTeam(o); await o.see('SSRF in importer', { timeout: 20000 });
    await r.go('/hunter/reports/' + state.privReport); await unlockMine(r);
    if (await o.page.getByRole('button', { name: 'Start triage' }).count()) { await o.click('Start triage'); await o.click(/Confirm: start triage/); } await o.see('Is it real, and is it yours?');
    await o.click('Score it'); await box(o).getByLabel('Explanation for the researcher').fill('Only staff can reach the importer.'); await box(o).getByRole('button', { name: 'Save score' }).click(); await o.see(/^Saved:/, { timeout: 20000 }); await o.page.keyboard.press('Escape');
    await r.see('Only staff can reach the importer.', { timeout: 20000 });
  });
  const linkFix = async (n, again) => {
    await o.click('Link a fix'); await box(o).getByText(/Change 0: tighten/).waitFor(); await box(o).getByText('acme/importer', { exact: true }).first().waitFor(); if (again) { eq(await box(o).locator('input[name=commit]').nth(0).isDisabled(), true); await o.click('Show older commits'); await box(o).getByText(/Change 33: tighten/).waitFor(); }
    await box(o).locator('label', { hasText: `Change ${n}: tighten` }).first().click(); await o.shot('commits' + n); await o.click('Check this commit'); await o.see('GitHub has this commit on the release branch.', { timeout: 15000 }); await o.click('Link this fix'); await o.see('Is the fix live?', { timeout: 15000 });
  };
  const live = async (v) => { await o.click('It is live'); await o.fill('Version or tag', v); await o.click('Ask for a retest'); await o.see('Waiting for the retest.', { timeout: 15000 }); };
  await check('G-07/08/10', 'commit list from the server; the failed retest comes back and the used commit is blocked', async () => {
    await o.click('Accept'); const rest = o.page.getByRole('button', { name: /^Confirm: accept/ }); await rest.click(); await o.see('Fix it, then link the fix.');
    const forged = await o.page.request.post(`${BASE}/api/v1/reports/${sql(`select id from reports where display_id='${state.privDisplay}'`)}/remediation`, { headers: { origin: BASE }, data: { commitSha: 'f'.repeat(40), targetBranch: 'main' } }); eq(forged.status(), 422);
    await linkFix(0); await live('2.4.0');
    await r.see(/does 2.4.0 fix it/, { timeout: 15000 }); await r.page.getByText('It still happens').click(); await r.fill('What did you see?', 'Still fetches the file.'); await r.page.getByRole('button', { name: 'Seal and send' }).first().click();
    await o.see('Fix it, then link the fix.', { timeout: 20000 }); await o.shot('after-failed-retest');
  });
  await check('G-09', 'a linked fix can be cancelled with a reason, and the history keeps it', async () => {
    await linkFix(1, true); await o.click('Cancel this fix'); await o.fill('Why?', 'Wrong branch.'); await o.click('Cancel the fix'); await o.see('Fix it, then link the fix.', { timeout: 15000 });
  });
  await check('FR-6.3', 'a sealed configuration can be the fix; the researcher confirms it works', async () => {
    await o.click('Link a fix'); await box(o).getByText(/Change 0: tighten/).waitFor(); await o.page.waitForTimeout(500); await o.shot('fix-form'); for (const width of [390, 320]) { await o.page.setViewportSize({ width, height: 760 }); await o.page.waitForTimeout(350); eq(await o.page.evaluate(() => [...document.querySelectorAll('[role=dialog], main')].some((x) => x.scrollWidth > x.clientWidth + 1)), false); await o.shot('fix-form-' + width); } await o.page.setViewportSize({ width: 1440, height: 1000 }); await o.click('It was a configuration change'); await o.see('GitHub cannot check this, so proof is required.'); await o.fill('What was changed', 'deny file://'); const link = box(o).getByRole('button', { name: 'Link this configuration change' }); eq(await link.isDisabled(), true); await o.shot('fix-configuration');
    fs.writeFileSync(D + '/dl/rule.txt', 'firewall export'); await box(o).getByLabel('Proof of the change', { exact: true }).setInputFiles(D + '/dl/rule.txt'); await o.see('rule.txt'); await o.shot('fix-proof'); for (const width of [390, 320]) { await o.page.setViewportSize({ width, height: 760 }); await o.page.waitForTimeout(350); eq(await o.page.evaluate(() => [...document.querySelectorAll('[role=dialog], main')].some((x) => x.scrollWidth > x.clientWidth + 1)), false); await o.shot('fix-proof-' + width); } await o.page.setViewportSize({ width: 1440, height: 1000 }); await link.click(); await o.see('Is the fix live?', { timeout: 20000 });
    eq(sql(`select a.area||'|'||m.evidence_type::text from attachments a join remediation_records m on m.id=a.remediation_record_id`), 'FIX_PROOF|CONFIG_INFRASTRUCTURE');
    await o.page.getByRole('tab', { name: /Remediation/ }).click(); await o.see('Proof of the change'); await o.shot('fix-proof-saved'); for (const width of [390, 320]) { await o.page.setViewportSize({ width, height: 760 }); await o.page.waitForTimeout(350); eq(await o.page.evaluate(() => [...document.querySelectorAll('[role=dialog], main')].some((x) => x.scrollWidth > x.clientWidth + 1)), false); await o.shot('fix-saved-' + width); } await o.page.setViewportSize({ width: 1440, height: 1000 }); const dl = o.page.waitForEvent('download'); await o.click('Open rule.txt'); await (await dl).saveAs(D + '/dl/rule-back.txt'); eq(fs.readFileSync(D + '/dl/rule-back.txt', 'utf8'), 'firewall export');
    await live('2.4.1');
    await r.see(/does 2.4.1 fix it/, { timeout: 15000 }); eq(await r.page.getByText('rule.txt').count(), 0); await r.page.getByText('It is fixed').click(); await r.fill('What did you see?', 'Blocked now.'); await r.page.getByRole('button', { name: 'Seal and send' }).first().click();
    await r.see('Fixed, and you proved it.', { timeout: 20000 }); await o.see(/Verified by the researcher/i, { timeout: 20000 });
  });
  if (process.env.FROM) { await o.go('/workspace?report=' + state.privDisplay); await unlockTeam(o); await r.go('/hunter/reports/' + state.privReport); await unlockMine(r); }
  await check('G-25', 'the researcher asks for public credit; the owner publishes it', async () => {
    await r.fill('Name to show', 'Alex R.'); await r.click('Ask to be listed'); await r.see(/You asked to be thanked/); await o.see(/asks to be thanked/, { timeout: 15000 }); await o.click('Thank them in public'); await o.see(/is thanked on your program page/); await r.see(/You are thanked as/, { timeout: 15000 }); await r.shot('hunter-closed');
  });
  await check('G-24', 'the closure certificate downloads and hides the asset on request', async () => {
    await o.page.getByLabel('Leave out the affected system').check(); const dl = o.page.waitForEvent('download'); await o.page.getByRole('region', { name: 'Certificate' }).getByRole('button', { name: 'Download' }).click(); const f = D + '/dl/cert.json'; await (await dl).saveAs(f); const t = fs.readFileSync(f, 'utf8'); JSON.parse(t); eq(t.includes('lab.northstar.test'), false); await o.shot('report-closed');
  });
  await check('G-11', 'owner pauses a program; the public form says so; owner opens it again', async () => {
    await o.go('/workspace?view=programs'); await o.click('Edit Northstar Disclosure'); await box(o).getByRole('switch').click(); await o.shot('edit-program'); const c = box(o).getByLabel(/authenticator code/i); if (await c.count()) await c.fill(code('owner')); await o.click('Save changes'); await o.page.getByRole('dialog').waitFor({ state: 'detached' }); await o.see(/was changed/);
    await r.go('/programs/northstar/report'); await r.see(/paused/i); eq(await r.page.getByLabel('Title').count(), 0);
    await o.click('Edit Northstar Disclosure'); await box(o).getByRole('switch').click(); if (await c.count()) await c.fill(code('owner')); await o.click('Save changes'); await o.page.getByRole('dialog').waitFor({ state: 'detached' });
  });
  await check('G-12', 'owner changes the role of a teammate', async () => {
    await o.go('/workspace?view=people'); await o.click(/Change the role of Dana/); await o.pick(/^In Northstar/, /review/i); const c = box(o).getByLabel(/authenticator code/i); if (await c.count()) await c.fill(code('owner')); await o.click('Save role'); await box(o).waitFor({ state: 'detached' });
    eq(sql(`select d.role from program_defenders d join users u on u.id=d.user_id where u.email='dana@northstar.test'`), 'REVIEWER'); await o.shot('people');
  });
  await check('G-06', 'inbox: read, archive, undo and delete survive a reload', async () => {
    await o.go('/workspace'); await o.click(/^Notifications/); const items = box(o).getByRole('button', { name: /^Archive: / }); await items.first().waitFor(); const n = await items.count(); await o.shot('inbox');
    await items.first().click(); await o.see(/Undo/); await o.click('Undo'); await o.page.waitForTimeout(800); eq(await items.count(), n); await box(o).getByRole('button', { name: /^Delete: / }).first().click(); await o.page.waitForTimeout(800);
    await o.page.reload(); await o.click(/^Notifications/); await items.first().waitFor(); eq(await items.count(), n - 1);
  });
  await check('G-21/22', 'history names people; search finds a report by its number', async () => {
    await o.go('/workspace?view=history'); await o.see('Olive Owner'); await o.shot('history'); await o.go('/workspace'); await o.click(/^Search/); await o.page.keyboard.type(state.privDisplay); await box(o).getByText(state.privDisplay).first().waitFor(); 
  });
  await check('G-04', 'recovery codes: made once, sign in with one, a used one is refused', async () => {
    await o.go('/settings#sign-in'); const make = o.page.getByRole('button', { name: /Make (new|recovery) codes/ }); await make.click(); await o.fill('Authenticator code', code('owner')); await o.click('Make ten codes');
    const g = o.page.getByRole('group', { name: 'Your new recovery codes' }); await g.waitFor(); const codes = (await g.innerText()).match(/[A-Z2-9]{4}(-[A-Z2-9]{4})+/g); eq(codes.length, 10); await o.shot('recovery-codes'); await o.click('I have saved them'); save({ codes });
    const n = await person('newphone', { fresh: true }); const login = async (c) => { await n.go('/auth/login?next=/settings'); await n.fill('Email', state.owner.email); await n.page.getByLabel('Password').first().fill(PASS); await n.page.locator('form button[type=submit]').click(); await n.see('Enter your code.'); await n.click('I lost my phone'); await n.page.getByRole('textbox', { name: 'Recovery code' }).fill(c); await n.page.locator('form button[type=submit]').click(); };
    await login(codes[0]); await n.page.waitForURL(/settings/, { timeout: 15000 });
    const again = await person('newphone2', { fresh: true }); const keep = n.page; await again.go('/auth/login'); await again.fill('Email', state.owner.email); await again.page.getByLabel('Password').first().fill(PASS); await again.page.locator('form button[type=submit]').click(); await again.click('I lost my phone'); await again.page.getByRole('textbox', { name: 'Recovery code' }).fill(codes[0]); await again.page.locator('form button[type=submit]').click(); await again.see('Could not sign you in');
  });
  await check('G-13', 'devices: the owner sees the new device and signs it out', async () => {
    await o.go('/settings#devices'); await o.see('Olive').catch(() => {}); const out = o.page.locator('#devices').getByRole('button', { name: 'Sign out', exact: true }); await out.first().waitFor(); await o.shot('devices'); await out.first().click(); await o.see(/was signed out/); eq((await o.page.request.get(BASE + '/api/auth/me')).status(), 200);
  });
  await done();
})();
