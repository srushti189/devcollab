/**
 * Simple API smoke test. Start the server first (npm run server), then run:
 *   npm --prefix server run smoke
 * Checks the auth, project, task and notification flows.
 */
const API = process.env.API_URL || `http://localhost:${process.env.PORT || 5000}`;

async function call(method, path, body, token) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data.error || ''}`);
  console.log(`ok  ${method} ${path}`);
  return data;
}

async function main() {
  const id = Date.now();
  await call('GET', '/api/health');

  // Auth: register two users and log in
  const a = await call('POST', '/api/auth/register', { name: 'Smoke A', email: `a${id}@test.dev`, password: 'secret123' });
  const b = await call('POST', '/api/auth/register', { name: 'Smoke B', email: `b${id}@test.dev`, password: 'secret123' });
  await call('POST', '/api/auth/login', { email: `a${id}@test.dev`, password: 'secret123' });
  await call('GET', '/api/auth/me', null, a.token);

  // Project: create one and add user B
  const project = await call('POST', '/api/projects', { name: 'Smoke project' }, a.token);
  await call('POST', `/api/projects/${project._id}/members`, { email: `b${id}@test.dev` }, a.token);

  // Task: create, assign to B, move to done
  const task = await call('POST', `/api/projects/${project._id}/tasks`, { title: 'Smoke task' }, a.token);
  await call('PATCH', `/api/tasks/${task._id}`, { assignee: b.user._id, status: 'done' }, a.token);
  await call('GET', `/api/projects/${project._id}/tasks`, null, b.token);

  // Notifications: B should have been notified
  const notes = await call('GET', '/api/notifications', null, b.token);
  if (!notes.length) throw new Error('Expected user B to have notifications');
  await call('POST', '/api/notifications/read', null, b.token);

  await call('DELETE', `/api/projects/${project._id}`, null, a.token);
  console.log('\nAll smoke tests passed');
}

main().catch((e) => {
  console.error('\nSmoke test failed:', e.message);
  console.error(`Is the server running at ${API}?`);
  process.exit(1);
});
