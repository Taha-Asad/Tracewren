import { createServer } from 'node:http';
// Local answers for the two outside services the check cannot use: file storage and GitHub.
const [storePort, githubPort] = process.argv.slice(2).map(Number);
const objects = new Map();
createServer((req, res) => {
  const key = req.url.split('?')[0];
  if (req.method === 'PUT') { const p = []; req.on('data', d => p.push(d)).on('end', () => { if (objects.has(key)) return res.writeHead(412).end(); objects.set(key, Buffer.concat(p)); res.writeHead(200).end(); }); return; }
  const b = objects.get(key); if (!b) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Length': b.length }); res.end(req.method === 'HEAD' ? undefined : b);
}).listen(storePort, '127.0.0.1');
const day = 86400000, commits = Array.from({ length: 34 }, (_, i) => ({ sha: (i + 10).toString(16).padStart(40, 'c'), commit: { message: `Change ${i}: tighten the check\n\nbody`, author: { name: 'Dana', email: 'd@x', date: new Date(Date.now() - i * day / 2).toISOString() }, committer: { date: new Date(Date.now() - i * day / 2).toISOString() }, verification: { verified: true, reason: 'valid' } }, author: { login: 'dana' }, html_url: 'https://github.com/acme/api/commit/x' }));
createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), send = (s, b) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(b));
  console.log(req.method, req.url, req.headers.authorization ? 'token' : 'no token');
  let m;
  if (/\/commits$/.test(u.pathname)) { const per = +(u.searchParams.get('per_page') || 30), p = +(u.searchParams.get('page') || 1); return send(200, commits.slice((p - 1) * per, p * per)); }
  if ((m = u.pathname.match(/\/commits\/([0-9a-f]+)$/))) { const c = commits.find(x => x.sha === m[1]); return c ? send(200, c) : send(404, { message: 'Not Found' }); }
  if (/\/compare\//.test(u.pathname)) return send(200, { status: 'ahead', ahead_by: 1, behind_by: 0, total_commits: 1, commits: [commits[0]] });
  if (u.pathname === '/user/repos') return send(200, ['acme/api', 'acme/importer', 'someone/else'].map(full_name => ({ full_name })));
  send(200, { full_name: u.pathname.replace('/repos/', ''), default_branch: 'main', private: false });
}).listen(githubPort, '127.0.0.1');
