"""One consistent sample dataset (synthetic). Scores are real CVSS 3.1 results for the vectors shown."""
T241 = 'Workspace export crosses the authorization boundary'
V65, V81 = 'AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N', 'AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N'
# id, title, neutral label (server-readable), asset, severity, score, track(at, loops, end), clock text, clock kind, owner, next step
R = {
    '0246': ('Password reset link stays valid after use', 'Authentication', 'app.northstar.example', 'Unscored', None, (0, 0, None), 'Reply due in 46 h', 'inkSoft', 'SC', 'Claim and read'),
    '0239': ('SQL injection in invoice search', 'Injection', 'app.northstar.example', 'Critical', '9.8', (1, 0, None), 'Fix due tomorrow', 'ember', 'MP', 'Link a fix'),
    '0230': ('Stored script in document comments', 'Cross-site scripting', 'docs.northstar.example', 'Medium', '6.1', (2, 1, None), 'Fix due in 38 d', 'inkSoft', 'MP', 'Confirm deployment'),
    '0241': (T241, 'Access control', 'api.northstar.example', 'Medium', '6.5', (3, 0, None), 'Retest closes in 12 d', 'inkSoft', 'SC', 'Alex is retesting'),
    '0235': ('Build metadata exposed in response headers', 'Information disclosure', 'app.northstar.example', 'Low', '3.7', (1, 0, None), 'Answer due in 9 d', 'inkSoft', 'SC', 'Question sent'),
    '0237': ('TLS 1.0 still accepted on the CDN host', 'Crypto configuration', 'cdn.northstar.example', 'Medium', '5.3', (3, 1, None), 'Retest closes in 5 d', 'honey', 'JB', 'Second retest'),
    '0227': ('Two-factor step can be skipped on mobile sign-in', 'Authentication', 'api.northstar.example', 'High', '8.8', (4, 0, 'verified'), 'Verified 14 Oct', 'inkSoft', 'SC', None),
    '1104': ('Card details shown in a support export', 'Information disclosure', 'api.larkspur.example', 'High', '7.5', (1, 0, None), 'Fix due in 4 d', 'honey', 'RT', 'With the defenders'),
    '1098': ('Login limit resets on app restart', 'Authentication', 'Larkspur for Android', 'Medium', '5.3', (3, 0, None), 'Retest closes in 9 d', 'inkSoft', 'RT', 'With the researcher'),
}
YOU, THEM = ['0246', '0239', '0230'], ['0241', '0235', '0237']
REQ = 'GET /api/exports?workspace_id=B HTTP/1.1\nHost: api.northstar.example\nAuthorization: Bearer <account A>'
RES = 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{ "workspace_id": "B", "items": 37 }'
FP = '7B4E 912C FA82 19D4 53C0 A1E6 0F7D 2B96 C418 E05A 3D71 9F2E 6A8B D304 57CE 88B2'  # 64 hex digits, OpenPGP v6
