// Shared helpers for the browser check. Started by run.sh, which sets every E2E_ variable.
const { chromium } = require(process.env.E2E_WORK + '/node_modules/playwright-core');
const { execFileSync } = require('child_process'); const { createHmac } = require('crypto'); const fs = require('fs'); const path = require('path');
const D = process.env.E2E_WORK, BASE = process.env.E2E_WEB, STORE = process.env.E2E_STORE;
const LINK_LIFE = 5000; // stands for the five minutes a download link really works
const statePath = D + '/state.json';
const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath)) : {};
const save = (o) => { Object.assign(state, o); fs.writeFileSync(statePath, JSON.stringify(state, null, 1)); };
const sql = (q) => execFileSync('docker', ['exec', '-i', process.env.E2E_DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'bbt', '-Atc', 'set search_path=bbt_core; ' + q]).toString().trim().replace(/^SET\n?/, '');
const problems = [];
async function person(name, { fresh } = {}) {
  const dir = `${D}/prof/${name}`; if (fresh && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true });
  const ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 1440, height: 1000 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  ctx.setDefaultTimeout(12000);
  // The site's policy allows only the real storage host. Uploads go to that name and are answered by the local store.
  await ctx.route(/\/api\/v1\/.*attachments/, async (r) => { const res = await r.fetch(); const t = (await res.text()).replaceAll(STORE, 'https://e2e.r2.cloudflarestorage.com'); await r.fulfill({ response: res, body: t }); });
  await ctx.route('https://e2e.r2.cloudflarestorage.com/**', async (r) => { const q = r.request(); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    // Like the real storage: an old link is refused, and the refusal carries no CORS headers, so the page only sees "Failed to fetch".
    const u = new URL(q.url()), made = u.searchParams.get('X-Amz-Date')?.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'); if (q.method() === 'GET' && Date.now() - Date.parse(made) > LINK_LIFE) return r.fulfill({ status: 403, body: 'Request has expired' });
    const res = await fetch(q.url().replace('https://e2e.r2.cloudflarestorage.com', STORE), { method: q.method(), body: q.postDataBuffer() ?? undefined }); await r.fulfill({ status: res.status, headers: h, body: Buffer.from(await res.arrayBuffer()) }); });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} @${page.url().replace(BASE, '').slice(0, 60)}: ${m.text().slice(0, 260)} ${m.location().url?.replace(BASE, '') ?? ''}`); });
  page.on('response', async (r) => { if (r.status() >= 400 && r.status() !== 401 && /\/api\//.test(r.url())) problems.push(`${name} ${r.status()} ${r.url().replace(BASE, '')} ${(await r.text().catch(() => '')).slice(0, 300)}`); });
  page.on('pageerror', (e) => problems.push(`${name} PAGEERROR ${e.message}`));
  const p = { name, ctx, page,
    go: (u) => page.goto(u.startsWith('http') ? u : BASE + u, { waitUntil: 'load' }),
    fill: (l, v) => page.getByLabel(l).first().fill(v),
    click: (n, o = {}) => page.getByRole('button', { name: n, exact: typeof n === 'string', ...o }).first().click(),
    link: (n) => page.getByRole('link', { name: n, exact: typeof n === 'string' }).first().click(),
    see: (t, o = {}) => page.getByText(t).first().waitFor(o),
    pick: async (l, opt) => { await page.getByRole('combobox', { name: l }).first().click(); await page.getByRole('option', { name: opt }).first().click(); },
    // Through the visible button, like a person. Filling the hidden input right after a page loads can beat the page's own scripts, and the file is lost.
    choose: async (button, file) => {
      for (let i = 0; i < 6; i++) {
        const opened = page.waitForEvent('filechooser', { timeout: 2000 }).catch(() => null);
        await page.getByRole('button', { name: button }).first().click();
        const chooser = await opened;
        if (chooser) return chooser.setFiles(file);
      }
      throw new Error(`No file window from ${button}`);
    },
    shot: (n) => page.screenshot({ path: `${D}/${n}.png`, fullPage: true }) };
  return p;
}
function totp(secret) { let bits = ''; for (const c of secret.replace(/\s/g, '')) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0'); const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000))); const h = createHmac('sha1', key).update(m).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); }
/** A code works once per 30 seconds. Waiting is right for people and slow here, so the memory of the last one is cleared. */
const code = (who) => { sql(`update users set last_totp_counter=null where email='${state[who].email}'`); return totp(state[who].secret); };
let n = 0; const results = [];
async function check(id, what, fn) { if (process.env.FROM && !global.began) { if (id !== process.env.FROM) return; global.began = true; } try { await fn(); results.push([id, 'ok', what]); console.log(`ok   ${id}  ${what}`); } catch (e) { results.push([id, 'FAIL', what]); console.log(`FAIL ${id}  ${what}\n     ${String(e.message).split('\n').slice(0, 4).join('\n     ')}`); for (const p of everyone) await p.shot(`fail-${id.replace(/\W/g,'')}-${p.name}`).catch(() => {}); if (process.env.STOP !== '0') { await done(); process.exit(1); } } }
const everyone = []; const join = async (...a) => { const p = await person(...a); everyone.push(p); return p; };
const done = async () => { for (const p of everyone) await p.ctx.close(); console.log('--- console problems'); for (const x of new Set(problems)) console.log(x); };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
module.exports = { state, save, sql, person: join, totp, code, check, done, eq, BASE, D };
