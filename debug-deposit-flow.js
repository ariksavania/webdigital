/* End-to-end deposit flow smoke test.
   Usage: node debug-deposit-flow.js
   Requires server running on http://localhost:3000
*/

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { _nonJson: text };
  }
}

async function main() {
  const base = process.env.BASE_URL || 'http://localhost:3000';
  const adminKey = process.env.ADMIN_KEY || 'admin123';

  const rand = Math.random().toString(36).slice(2, 8);
  const username = `dep_test_${rand}`;
  const email = `${username}@example.com`;
  const password = 'pass12345';

  const regRes = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email,
      password,
      confirmPassword: password,
    }),
  });
  const regBody = await readJson(regRes);
  console.log('register', regRes.status, regBody.success ? 'ok' : regBody);

  const loginRes = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const loginBody = await readJson(loginRes);
  console.log('login', loginRes.status, loginBody.success ? 'ok' : loginBody);
  if (!loginBody.success) process.exit(1);

  const token = loginBody.token;

  const prof1Res = await fetch(`${base}/api/user/profile`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const prof1 = await readJson(prof1Res);
  console.log('profile_before', prof1Res.status, {
    email: prof1.email,
    balance: prof1.balance,
  });

  const depAmount = 50000;
  const depRes = await fetch(`${base}/api/deposits`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ amount: depAmount, payment_method: 'transfer' }),
  });
  const dep = await readJson(depRes);
  console.log('deposit_create', depRes.status, dep);
  if (!dep.success) process.exit(1);

  const listRes = await fetch(`${base}/api/admin/deposits`, {
    headers: { 'x-admin-key': adminKey },
  });
  const list = await readJson(listRes);
  console.log('admin_list', listRes.status, Array.isArray(list) ? `rows ${list.length}` : list);

  const confirmRes = await fetch(`${base}/api/admin/deposits/${dep.deposit_id}/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-key': adminKey,
    },
    body: JSON.stringify({ notes: 'auto-test confirm' }),
  });
  const confirm = await readJson(confirmRes);
  console.log('deposit_confirm', confirmRes.status, confirm);
  if (!confirm.success) process.exit(1);

  const prof2Res = await fetch(`${base}/api/user/profile`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const prof2 = await readJson(prof2Res);
  console.log('profile_after', prof2Res.status, {
    balance: prof2.balance,
  });

  const myDepsRes = await fetch(`${base}/api/deposits`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const myDeps = await readJson(myDepsRes);
  const mine = Array.isArray(myDeps) ? myDeps.find((d) => d.id === dep.deposit_id) : null;
  console.log('deposit_status_after', mine ? { id: mine.id, status: mine.status, confirmed_at: mine.confirmed_at } : null);

  const expectedMin = Number(prof1.balance || 0) + depAmount;
  const actual = Number(prof2.balance || 0);

  if (Number.isFinite(expectedMin) && Number.isFinite(actual) && actual >= expectedMin) {
    console.log('RESULT ok: balance increased');
    process.exit(0);
  }

  console.log('RESULT check: balance did not increase as expected');
  process.exit(2);
}

main().catch((e) => {
  console.error('fatal', e);
  process.exit(99);
});
