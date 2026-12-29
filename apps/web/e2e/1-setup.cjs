const { save, state, sql, person, totp, code, check, done, eq, D } = require('./lib.cjs');
const PASS = 'correct horse battery', KEY = 'my key passphrase one';
async function register(p, email) {
  await p.fill('Password', PASS); await p.page.getByRole('checkbox', { name: /Terms of Use/ }).check(); await p.click('Continue');
  await p.fill('Key passphrase', KEY); await p.fill('Confirm key passphrase', KEY); await p.click('Create account');
  await p.see('Account created', { timeout: 30000 });
}
(async () => {
  const o = await person('owner', { fresh: true });
  await check('G-05/16', 'owner signs up: 12-character password, consent to the published documents, TOTP', async () => {
    await o.go('/workspace/new'); await o.fill('Company or team', 'Northstar'); await o.fill('Program address', 'northstar'); await o.fill(/Your domain/, 'northstar.test'); await o.click('Continue');
    await o.fill('Full name (optional)', 'Olive Owner'); await o.fill('Work email', 'owner@northstar.test'); await o.fill('Password', 'short-pass'); await o.fill('Repeat password', 'short-pass'); await o.click('Continue');
    await o.see('Use at least 12 characters for the password.');
    const needs = async () => Object.fromEntries(await o.page.getByRole('list', { name: 'What it needs' }).locator('li').evaluateAll((all) => all.map((li) => [li.lastElementChild.firstChild.textContent, li.hasAttribute('data-met')])));
    eq(await needs(), { '12 to 128 characters': false, 'Typed the same twice': true }); await o.shot('password-needs');
    await o.fill('Password', PASS); eq(await needs(), { '12 to 128 characters': true, 'Typed the same twice': false }); await o.fill('Repeat password', PASS); eq(await needs(), { '12 to 128 characters': true, 'Typed the same twice': true }); await o.shot('password-needs-met'); await o.page.getByLabel(/may publish disclosure rules/).check(); await o.click('Continue');
    await o.see('Read and accept the documents to continue.');
    await o.page.getByLabel(/I have read and accept/).check(); await o.click('Continue');
    const secret = (await o.page.locator('code').first().innerText()).replace(/\s/g, ''); save({ owner: { email: 'owner@northstar.test', secret }, PASS, KEY });
    await o.fill('Six-digit code', totp(secret)); await o.click('Create workspace'); await o.page.waitForURL(/onboarding/, { timeout: 20000 });
    eq(sql(`select string_agg(document::text||':'||version, ',' order by document::text) from user_consents c join users u on u.id=c.user_id where u.email='owner@northstar.test'`), 'PRIVACY:test-1,TERMS:test-1');
  });
  await check('G-15', 'setup asks for the program name, contact and scope, and stores them', async () => {
    sql(`update organizations set domain_verified=true where slug='northstar'`); // needs a real DNS record
    await o.go('/workspace'); await o.see('Setup is not finished.'); await o.shot('setup-unfinished'); await o.link('Continue setup'); await o.page.waitForURL(/onboarding\?slug=northstar/);
    await o.go('/onboarding?slug=northstar&step=4');
    await o.fill('Key passphrase', KEY); await o.fill('Repeat key passphrase', KEY); await o.click('Create my key'); await o.see('Save the recovery key.', { timeout: 40000 });
    await o.fill('Recovery passphrase', 'recovery phrase number two'); await o.fill('Repeat recovery passphrase', 'recovery phrase number two'); await o.click('Download recovery key');
    await o.page.getByLabel('Type the recovery passphrase again').fill('recovery phrase number two', { timeout: 40000 }); await o.click('Test the key');
    await o.page.getByText('You can open reports. Who else should?').waitFor({ timeout: 40000 }); await o.click('Continue');
    await o.see('Connect your main GitHub account.'); await o.page.getByLabel('Access token').waitFor(); await o.shot('onboarding-github'); for (const width of [390, 320]) { await o.page.setViewportSize({ width, height: 760 }); await o.page.waitForTimeout(350); eq(await o.page.evaluate(() => [...document.querySelectorAll('[role=dialog], main')].some((x) => x.scrollWidth > x.clientWidth + 1)), false); await o.shot('onboarding-github-' + width); } await o.page.setViewportSize({ width: 1440, height: 1000 }); await o.click('Do this later');
    await o.fill('Program name', 'Northstar Disclosure'); await o.fill('Contact email (optional)', 'security@northstar.test'); await o.fill('They may test', 'app.northstar.test\napi.northstar.test'); await o.fill(/leave alone/, 'status.northstar.test');
    await o.shot('onboarding-open'); await o.click('Open my program'); await o.page.waitForURL(/\/workspace$/, { timeout: 20000 }); await o.see('Connect your GitHub account.'); await o.shot('github-missing');
    eq(sql(`select name||'|'||contact_email||'|'||array_to_string(in_scope_assets,',')||'|'||array_to_string(out_of_scope_assets,',') from programs where slug='northstar'`), 'Northstar Disclosure|security@northstar.test|app.northstar.test,api.northstar.test|status.northstar.test');
  });
  const v = await person('visitor', { fresh: true });
  await check('G-23', 'public program page shows contact, targets from the server and scope', async () => {
    await v.go('/programs/northstar'); await v.see('security@northstar.test'); await v.page.getByRole('row', { name: 'Critical 48 hours 14 days' }).waitFor(); await v.see('status.northstar.test'); await v.see(/No one has been listed yet/); await v.shot('public-program');
  });
  await check('G-05', 'published Terms are readable and linked in the footer', async () => { await v.page.getByRole('contentinfo').getByRole('link', { name: 'Terms of Use' }).click(); await v.see('Version test-1'); });
  await check('private', 'owner opens an invitation-only program', async () => {
    await o.go('/workspace?view=programs'); await o.click('New program'); await o.fill('Program name', 'Quiet lab'); await o.fill('Program address', 'quiet-lab'); await o.fill(/^In scope/, 'lab.northstar.test');
    const vis = o.page.getByRole('combobox', { name: /Visibility|Who can find it/ }); await vis.click(); await o.shot('new-program'); await o.page.getByRole('option', { name: /invit/i }).click();
    // Any wide picture will do as the banner: this one is a piece of the page itself.
    await o.page.screenshot({ path: D + '/banner.png', clip: { x: 0, y: 0, width: 1440, height: 500 } }); await o.choose('Choose file: Company banner (optional)', D + '/banner.png'); await o.see('How it looks on your program page.'); await o.shot('new-program-banner');
    await o.fill('Authenticator code', code('owner')); await o.click('Create program'); await o.see('Quiet lab is open.');
    eq(sql(`select visibility from programs where slug='quiet-lab'`), 'INVITE_ONLY');
    eq(sql(`select b.content_type||'|'||(octet_length(b.bytes)<=512000) from program_banners b join programs p on p.id=b.program_id where p.slug='quiet-lab'`), 'image/webp|true');
  });
  await check('DEC-049', 'a banner is added, shown to visitors, and removed; standard terms are linked', async () => {
    const drawn = () => v.page.locator('main img').first().evaluate((i) => i.decode().then(() => i.naturalWidth));
    await o.go('/workspace?view=programs'); await o.click('Edit Northstar Disclosure'); await o.choose('Choose file: Company banner (optional)', D + '/banner.png'); await o.see('How it looks on your program page.');
    await o.fill('Authenticator code', code('owner')); await o.click('Save changes'); await o.see('Northstar Disclosure was changed.');
    await v.go('/programs/northstar'); await v.page.locator('#rules').waitFor(); eq(await drawn(), 1440); await v.shot('public-program-banner');
    await o.click('Edit Northstar Disclosure'); await o.click('Remove the banner'); await o.fill('Authenticator code', code('owner')); await o.click('Save changes'); await o.page.getByRole('dialog').waitFor({ state: 'hidden' });
    eq(sql(`select count(*) from program_banners b join programs p on p.id=b.program_id where p.slug='northstar'`), '0');
    await v.go('/safe-harbor'); await v.see(/helpful to the overall security of the Internet/);
  });
  let team;
  const invite = async (email, role, program) => {
    await o.go('/workspace?view=people'); await o.click(/Add someone/);
    await o.fill('Email', email); await o.pick('Role', role); await o.pick('Program', program); await o.fill('Authenticator code', code('owner')); await o.page.getByRole('dialog').getByRole('button', { name: /Add to program|Invite researcher/ }).click();
    const url = await o.page.getByLabel('Invitation link').inputValue(); await o.shot(`invited-${role.source ?? role}`); return url;
  };
  await check('G-02', 'a teammate without an account joins from the invitation link', async () => {
    const url = await invite('dana@northstar.test', /^Triager/, 'Northstar Disclosure');
    const d = await person('defender', { fresh: true }); team = d; await d.go(url); await d.see('Join Northstar.'); await d.shot('invite'); await d.link('Create an account'); await d.page.waitForURL(/register/);
    eq(await d.page.getByLabel('Email').inputValue(), 'dana@northstar.test'); await d.fill('Name or handle (optional)', 'Dana Defender'); await register(d); await d.link('Continue');
    await d.click('Accept the invitation'); await d.page.waitForURL(/\/workspace/); await d.see('No reports yet.'); save({ defender: { email: 'dana@northstar.test' } });
    await d.go(url); await d.see('This invitation was already used.');
  });
  await check('G-27', 'an invited researcher joins the private program; others cannot see it', async () => {
    const url = await invite('alex@research.test', /Researcher/, 'Quiet lab');
    await v.go('/programs/quiet-lab'); await v.see('Program not found.');
    const r = await person('researcher', { fresh: true }); await r.go(url); await r.see('Quiet lab invited you.'); await r.link('Create an account'); await r.page.waitForURL(/register/);
    await register(r); await r.link('Continue'); await r.click('Accept the invitation'); await r.page.waitForURL(/programs\/quiet-lab$/); await r.see('A private program'); await r.see('lab.northstar.test'); await r.shot('private-program');
  });
  await check('own program', 'someone signs in, opens their own program from the landing page and gets the team page; signed out it is the normal page', async () => {
    const s = await person('signin', { fresh: true }), main = s.page.getByRole('main'); const submit = () => s.page.locator('form button[type=submit]').click();
    const asks = async (p) => p.page.getByRole('main').locator('a[href$="/report"]').count();
    await s.go('/auth/login'); await s.fill('Email', 'owner@northstar.test'); await s.page.getByLabel('Password').first().fill('not the password'); await submit(); await s.see('Could not sign you in');
    await s.page.getByLabel('Password').first().fill(PASS); await submit(); await s.see('Enter your code.'); await s.fill('Six-digit code', code('owner')); await submit(); await s.page.waitForURL(/\/workspace/, { timeout: 15000 });
    await s.go('/'); await main.locator('a[href="/programs/northstar"]').first().click(); await s.page.waitForURL(/programs\/northstar$/); await s.see('This is your own program.'); await main.getByRole('link', { name: 'Manage program' }).waitFor();
    eq(await asks(s), 0); eq(await main.getByText(/Report a problem$|How reporting works|could be the first name|Send a report/).count(), 0); await s.shot('own-program');
    for (const width of [390, 320]) { await s.page.setViewportSize({ width, height: 760 }); await s.page.waitForTimeout(350); eq(await s.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1), false); await s.shot('own-program-' + width); } await s.page.setViewportSize({ width: 1440, height: 1000 });
    await s.go('/programs/northstar/report'); await s.see('This is your own program.'); eq(await s.page.getByLabel('Title').count(), 0); await s.shot('own-report-form');
    await s.go('/programs/quiet-lab'); await s.see('This is your own program.'); await s.see(/Only your team and the researchers you invited/); eq(await asks(s), 0); await s.shot('own-private-program');
    await s.link('Manage program'); await s.page.waitForURL(/workspace\?view=programs/); await s.page.getByRole('heading', { name: /Quiet lab/ }).waitFor();
    const d = team; await d.go('/programs/northstar'); await d.see('This is your own program.'); await d.page.getByRole('link', { name: 'Open in workspace' }).waitFor(); eq(await asks(d), 0);
    await s.go('/programs/northstar'); await s.see('This is your own program.'); await s.click('Sign out'); await s.page.waitForURL((u) => u.pathname === '/'); await s.go('/programs/northstar'); await main.getByRole('link', { name: 'Report a problem' }).first().waitFor(); eq(await s.page.getByText('This is your own program.').count(), 0);
    await s.go('/programs/quiet-lab'); await s.see('Program not found.');
  });
  await done();
})();
