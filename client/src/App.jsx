/**
 * DevCollab client — React 18 (Vite). Single-file UI:
 * api + auth, app shell, dashboard, project workspace (board, snippets, discussion, team).
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const RANK = { viewer: 0, member: 1, admin: 2, owner: 3 };
const STATUSES = [['todo', 'To do'], ['in_progress', 'In progress'], ['review', 'In review'], ['done', 'Done']];
const LANGS = ['javascript', 'typescript', 'python', 'java', 'go', 'rust', 'sql', 'bash', 'html', 'css', 'json', 'other'];

async function api(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('dc_token');
  let res;
  try {
    res = await fetch(`${API}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the DevCollab server. Check that it is running and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

const initials = (n = '?') => n.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const isLate = (t) => t.status !== 'done' && t.dueDate && new Date(t.dueDate) < new Date();

/** Subscribe to a socket event for the lifetime of the component. */
function useSocketEvent(socket, event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!socket) return;
    const fn = (...a) => ref.current(...a);
    socket.on(event, fn);
    return () => socket.off(event, fn);
  }, [socket, event]);
}

/* ───────────── small UI pieces ───────────── */
const Avatar = ({ u, size = 28 }) => u ? (
  <span className="avatar" title={u.name} style={{ background: u.color, width: size, height: size }}>{initials(u.name)}</span>
) : null;

function Modal({ title, onClose, children }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="row"><h2 className="grow">{title}</h2><button className="btn sm" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}
const Field = ({ label, children }) => <label className="field">{label}{children}</label>;

/* ───────────── Auth ───────────── */
function AuthPage({ onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const data = await api(`/auth/${mode}`, { method: 'POST', body: f });
      localStorage.setItem('dc_token', data.token);
      onAuth(data.user);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <div className="hero">
        <div style={{ fontWeight: 700, fontSize: 20 }}>DevCollab</div>
        <h1>Ship together, without the status meetings.</h1>
        <p>Workspaces for your projects: a task board, shared code snippets and team discussion, all updating live.</p>
      </div>
      <form onSubmit={submit}>
        <h2>{mode === 'login' ? 'Sign in to your workspace' : 'Create your account'}</h2>
        {err && <div className="err" role="alert">{err}</div>}
        {mode === 'register' && <Field label="Name"><input value={f.name} onChange={set('name')} required autoComplete="name" /></Field>}
        <Field label="Email"><input type="email" value={f.email} onChange={set('email')} required autoComplete="email" /></Field>
        <Field label="Password"><input type="password" value={f.password} onChange={set('password')} required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="btn" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(''); }}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>
      </form>
    </div>
  );
}

/* ───────────── Dashboard ───────────── */
function Dashboard({ user, projects, open, onNew }) {
  const [d, setD] = useState(null);
  const [dashboardErr, setDashboardErr] = useState('');
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const loadDashboard = useCallback(() => {
    setDashboardLoading(true);
    setDashboardErr('');
    return api('/dashboard').then(setD).catch((e) => setDashboardErr(e.message)).finally(() => setDashboardLoading(false));
  }, []);
  useEffect(() => { loadDashboard(); }, [projects, loadDashboard]);
  const hour = new Date().getHours();
  return (
    <div className="page col" style={{ gap: 22 }}>
      <div className="row wrap">
        <div className="grow">
          <h1>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, {user.name.split(' ')[0]}</h1>
          <div className="muted">Here is what needs you across {projects.length} project{projects.length === 1 ? '' : 's'}.</div>
        </div>
        <button className="btn primary" onClick={onNew}>New project</button>
      </div>

      {d && !dashboardErr && (
        <div className="grid g4">
          <div className="card stat"><b>{d.stats.todo + d.stats.in_progress + d.stats.review}</b><span className="muted">Open tasks assigned to you</span></div>
          <div className="card stat"><b>{d.stats.in_progress}</b><span className="muted">In progress</span></div>
          <div className="card stat"><b style={{ color: d.overdue ? 'var(--red)' : undefined }}>{d.overdue}</b><span className="muted">Overdue</span></div>
          <div className="card stat"><b>{d.stats.done}</b><span className="muted">Completed by you</span></div>
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', alignItems: 'start' }}>
        <div className="card col">
          <h2>My next tasks</h2>
          {dashboardErr && <div className="err" role="alert">Could not load your task summary: {dashboardErr} <button className="btn sm" onClick={loadDashboard}>Retry</button></div>}
          {!dashboardErr && d?.myTasks.length ? d.myTasks.map((t) => (
            <button key={t._id} className="task" onClick={() => open(t.project._id)}>
              <div className="row"><b className="grow">{t.title}</b><span className={`tag ${t.priority}`}>{t.priority}</span></div>
              <div className="row small muted"><span className="grow">{t.project.name}</span>
                {t.dueDate && <span className={isLate(t) ? 'late' : ''}>Due {fmtDate(t.dueDate)}</span>}</div>
            </button>
          )) : dashboardErr ? null : d ? <div className="muted">Nothing assigned to you. Open a project board and pick a task to get started.</div> : <div className="muted" role="status">{dashboardLoading ? 'Loading your tasks…' : 'No task summary yet.'}</div>}
        </div>

        <div className="col">
          <h2>Projects</h2>
          {projects.length === 0 && <div className="card col">
            <b>Your workspace starts with a project</b>
            <div className="muted">Create a project, invite a teammate from its Team tab, then add tasks, snippets, and a discussion.</div>
            <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={onNew}>Create your first project</button>
          </div>}
          {projects.map((p) => (
            <button key={p._id} className="card proj" onClick={() => open(p._id)}>
              <div className="row"><h3 className="grow">{p.name}</h3><span className="tag">{p.myRole}</span></div>
              {p.description && <div className="muted small">{p.description}</div>}
              <div className="bar"><i style={{ width: `${p.progress.percent}%` }} /></div>
              <div className="row small muted">
                <span className="grow">{p.progress.done} of {p.progress.total} tasks done</span>
                <span className="row" style={{ gap: 0 }}>{p.members.slice(0, 4).map((m) => <Avatar key={m.user._id} u={m.user} size={24} />)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ───────────── Board (tasks) ───────────── */
function TaskModal({ project, task, role, canEdit, isAdmin, userId, defaultStatus, onClose, onSaved }) {
  const [f, setF] = useState({
    title: task?.title || '', description: task?.description || '', priority: task?.priority || 'medium',
    status: task?.status || defaultStatus || 'todo', assignee: task?.assignee?._id || '',
    dueDate: task?.dueDate ? task.dueDate.slice(0, 10) : '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const canDelete = task && (isAdmin || task.createdBy?._id === userId);
  const currentAssignee = project.members.find((m) => m.user._id === f.assignee);
  const allowedAssignees = project.members.filter((m) =>
    role !== 'member' || (m.role !== 'admin' && m.role !== 'owner')
  );

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(task ? `/tasks/${task._id}` : `/projects/${project._id}/tasks`, { method: task ? 'PATCH' : 'POST', body: f });
      onSaved();
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm('Delete this task?')) return;
    setBusy(true);
    try { await api(`/tasks/${task._id}`, { method: 'DELETE' }); onSaved(); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <Modal title={task ? (canEdit ? 'Edit task' : 'Task details') : 'New task'} onClose={onClose}>
      <form className="col" onSubmit={save}>
        {err && <div className="err" role="alert">{err}</div>}
        <fieldset disabled={!canEdit || busy} style={{ border: 0, padding: 0, margin: 0 }} className="col">
          <Field label="Title"><input value={f.title} onChange={set('title')} required autoFocus /></Field>
          <Field label="Description"><textarea value={f.description} onChange={set('description')} /></Field>
          <div className="row">
            <Field label="Status"><select value={f.status} onChange={set('status')}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Priority"><select value={f.priority} onChange={set('priority')}><option>low</option><option>medium</option><option>high</option></select></Field>
          </div>
          <div className="row">
            <Field label="Assignee">
              <select value={f.assignee} onChange={set('assignee')}>
                <option value="">Unassigned</option>
                {role === 'member' && currentAssignee && ['admin', 'owner'].includes(currentAssignee.role) &&
                  <option value={currentAssignee.user._id} disabled>{currentAssignee.user.name} (current)</option>}
                {allowedAssignees.map((m) => <option key={m.user._id} value={m.user._id}>{m.user.name}</option>)}
              </select>
            </Field>
            <Field label="Due date"><input type="date" min="2026-12-22" value={f.dueDate} onChange={set('dueDate')} /></Field>
          </div>
        </fieldset>
        {canEdit && (
          <div className="row">
            <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : task ? 'Save changes' : 'Create task'}</button>
            {canDelete && <button type="button" className="btn danger" disabled={busy} onClick={remove}>Delete task</button>}
          </div>
        )}
      </form>
    </Modal>
  );
}

function Board({ project, user, role, canEdit, isAdmin, socket }) {
  const [tasks, setTasks] = useState([]);
  const [modal, setModal] = useState(null); // { task?, status? }
  const [mineOnly, setMineOnly] = useState(false);
  const [over, setOver] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    return api(`/projects/${project._id}/tasks`).then((data) => { setTasks(data); setErr(''); }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, [project._id]);
  useEffect(() => { load(); }, [load]);
  useSocketEvent(socket, 'task:changed', (e) => e.projectId === project._id && load());

  const move = async (id, status) => {
    setTasks((ts) => ts.map((t) => (t._id === id ? { ...t, status } : t))); // optimistic
    try { await api(`/tasks/${id}`, { method: 'PATCH', body: { status } }); }
    catch (e) { await load(); setErr(`Could not move task: ${e.message}`); }
  };
  const shown = mineOnly ? tasks.filter((t) => t.assignee?._id === user._id) : tasks;

  return (
    <>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <label className="row small"><input type="checkbox" style={{ width: 'auto' }} checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Only my tasks</label>
        <span className="grow" />
        {err && <span className="err" role="alert">{err} <button className="btn sm" onClick={load}>Retry</button></span>}
        {canEdit && <button className="btn primary" onClick={() => setModal({})}>New task</button>}
      </div>
      <div className="board">
        {STATUSES.map(([key, label]) => {
          const col = shown.filter((t) => t.status === key);
          return (
            <div key={key} className={`lane ${over === key ? 'over' : ''}`}
              onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(key); } }}
              onDragLeave={() => setOver('')}
              onDrop={(e) => { setOver(''); const id = e.dataTransfer.getData('text/plain'); if (canEdit && id) move(id, key); }}>
              <header><span>{label}</span><span className="muted">{col.length}</span></header>
              {col.map((t) => (
                <button key={t._id} className="task" draggable={canEdit}
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', t._id)} onClick={() => setModal({ task: t })}>
                  <b>{t.title}</b>
                  <div className="row small">
                    <span className={`tag ${t.priority}`}>{t.priority}</span>
                    {t.dueDate && <span className={isLate(t) ? 'late' : 'muted'}>{fmtDate(t.dueDate)}</span>}
                    <span className="grow" />
                    <Avatar u={t.assignee} size={24} />
                  </div>
                </button>
              ))}
              {!loading && col.length === 0 && <div className="small muted" style={{ padding: '8px 2px' }}>{mineOnly ? 'No matching tasks.' : 'No tasks here yet.'}</div>}
              {canEdit && <button className="btn sm" onClick={() => setModal({ status: key })}>Add task</button>}
            </div>
          );
        })}
      </div>
      {loading && <div className="small muted" role="status" style={{ marginTop: 8 }}>Loading tasks…</div>}
      {modal && <TaskModal project={project} task={modal.task} role={role} defaultStatus={modal.status} canEdit={canEdit} isAdmin={isAdmin} userId={user._id}
        onClose={() => setModal(null)} onSaved={() => { setModal(null); load(); }} />}
    </>
  );
}

/* ───────────── Snippets ───────────── */
function Snippets({ project, user, canEdit, isAdmin, socket }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', language: 'javascript', description: '', code: '' });
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const load = useCallback(() => {
    setLoading(true);
    return api(`/projects/${project._id}/snippets`).then((data) => { setList(data); setErr(''); }).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, [project._id]);
  useEffect(() => { load(); }, [load]);
  useSocketEvent(socket, 'snippet:changed', (e) => e.projectId === project._id && load());

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { await api(`/projects/${project._id}/snippets`, { method: 'POST', body: f }); setOpen(false); setF({ title: '', language: 'javascript', description: '', code: '' }); load(); }
    catch (e2) { setErr(e2.message); } finally { setSaving(false); }
  };
  const copy = async (s) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(s.code);
      setCopied(s._id); setTimeout(() => setCopied(''), 1500);
    } catch (e) { setErr(e.message || 'Could not copy this snippet.'); }
  };
  const remove = async (s) => { if (confirm(`Delete "${s.title}"?`)) { await api(`/snippets/${s._id}`, { method: 'DELETE' }).catch((e) => setErr(e.message)); load(); } };

  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <span className="grow muted">{loading ? 'Loading snippets…' : `${list.length} shared snippet${list.length === 1 ? '' : 's'}`}</span>
        {err && <span className="err" role="alert">{err} <button className="btn sm" onClick={load}>Retry</button></span>}
        {canEdit && <button className="btn primary" onClick={() => setOpen(true)}>Share snippet</button>}
      </div>
      {!loading && !err && list.length === 0 && <div className="card muted">No snippets yet. Share a helper, query or config your team keeps reaching for.</div>}
      <div className="grid g3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(380px,1fr))' }}>
        {list.map((s) => (
          <div key={s._id} className="card col">
            <div className="row"><h3 className="grow">{s.title}</h3><span className="tag">{s.language}</span></div>
            {s.description && <div className="muted small">{s.description}</div>}
            <pre><code>{s.code}</code></pre>
            <div className="row small muted">
              <Avatar u={s.author} size={22} /><span className="grow">{s.author?.name} · {fmtDate(s.createdAt)}</span>
              <button className="btn sm" onClick={() => copy(s)}>{copied === s._id ? 'Copied' : 'Copy'}</button>
              {(isAdmin || s.author?._id === user._id) && <button className="btn sm danger" onClick={() => remove(s)}>Delete</button>}
            </div>
          </div>
        ))}
      </div>
      {open && (
        <Modal title="Share a snippet" onClose={() => setOpen(false)}>
          <form className="col" onSubmit={save}>
            {err && <div className="err" role="alert">{err}</div>}
            <Field label="Title"><input value={f.title} onChange={set('title')} required autoFocus /></Field>
            <div className="row">
              <Field label="Language"><select value={f.language} onChange={set('language')}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></Field>
              <Field label="What is it for? (optional)"><input value={f.description} onChange={set('description')} /></Field>
            </div>
            <Field label="Code"><textarea value={f.code} onChange={set('code')} required style={{ fontFamily: 'var(--mono)', minHeight: 180 }} spellCheck={false} /></Field>
            <button className="btn primary" disabled={saving}>{saving ? 'Sharing…' : 'Share snippet'}</button>
          </form>
        </Modal>
      )}
    </>
  );
}

/* ───────────── Discussion ───────────── */
function Discussion({ project, user, canEdit, socket }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const end = useRef(null);
  const add = (m) => setMsgs((prev) => (prev.some((x) => x._id === m._id) ? prev : [...prev, m]));

  useEffect(() => {
    setLoading(true);
    api(`/projects/${project._id}/messages`).then(setMsgs).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, [project._id]);
  useSocketEvent(socket, 'message:new', (e) => e.projectId === project._id && add(e.message));
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try { const m = await api(`/projects/${project._id}/messages`, { method: 'POST', body: { text: text.trim() } }); add(m); setText(''); setErr(''); }
    catch (e2) { setErr(e2.message); } finally { setSending(false); }
  };

  return (
    <div className="card chat">
      <div className="msgs" aria-live="polite">
        {loading && <div className="muted" role="status">Loading discussion…</div>}
        {!loading && !err && msgs.length === 0 && <div className="muted">Start the conversation. Messages reach everyone on the project instantly.</div>}
        {msgs.map((m) => (
          <div key={m._id} className={`row msg ${m.author._id === user._id ? 'me' : ''}`} style={{ alignItems: 'flex-start' }}>
            <Avatar u={m.author} />
            <div style={{ maxWidth: '75%' }}>
              <div className="small muted">{m.author.name} · {fmtTime(m.createdAt)}</div>
              <div className="bubble">{m.text}</div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {err && <div className="err" role="alert" style={{ marginBottom: 8 }}>{err} <button className="btn sm" onClick={() => {
        setErr(''); setLoading(true);
        api(`/projects/${project._id}/messages`).then(setMsgs).catch((e) => setErr(e.message)).finally(() => setLoading(false));
      }}>Retry</button></div>}
      {canEdit ? (
        <form className="row" onSubmit={send}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the team" maxLength={2000} aria-label="Message" />
          <button className="btn primary" disabled={sending || !text.trim()}>{sending ? 'Sending…' : 'Send'}</button>
        </form>
      ) : <div className="muted small">Viewers can read the discussion but not post.</div>}
    </div>
  );
}

/* ───────────── Team ───────────── */
function Team({ project, user, role, reload, leave }) {
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState('member');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = RANK[role] >= RANK.admin;
  const run = async (fn) => {
    setBusy(true);
    try { setErr(''); await fn(); await reload(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="col" style={{ maxWidth: 720 }}>
      {err && <div className="err" role="alert">{err}</div>}
      {isAdmin && (
        <form className="card row wrap" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/projects/${project._id}/members`, { method: 'POST', body: { email, role: newRole } }); setEmail(''); }); }}>
          <div className="grow" style={{ minWidth: 200 }}><Field label="Invite by email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="teammate@company.com" /></Field></div>
          <Field label="Role"><select value={newRole} onChange={(e) => setNewRole(e.target.value)}><option>viewer</option><option>member</option>{role === 'owner' && <option>admin</option>}</select></Field>
          <button className="btn primary" style={{ alignSelf: 'flex-end' }} disabled={busy}>{busy ? 'Updating…' : 'Add to team'}</button>
        </form>
      )}
      <div className="card col">
        {project.members.map(({ user: u, role: r }) => (
          <div key={u._id} className="row wrap">
            <Avatar u={u} size={34} />
            <div className="grow"><b>{u.name}{u._id === user._id && ' (you)'}</b><div className="small muted">{u.email}</div></div>
            {isAdmin && r !== 'owner' ? (
              <select style={{ width: 120 }} value={r} aria-label={`Role for ${u.name}`} disabled={busy || (r === 'admin' && role !== 'owner')}
                onChange={(e) => run(() => api(`/projects/${project._id}/members/${u._id}`, { method: 'PATCH', body: { role: e.target.value } }))}>
                <option>viewer</option><option>member</option>{role === 'owner' && <option>admin</option>}{r === 'admin' && role !== 'owner' && <option>admin</option>}
              </select>
            ) : <span className="tag">{r}</span>}
            {r !== 'owner' && (isAdmin || u._id === user._id) && (
              <button className="btn sm danger" disabled={busy} onClick={() => confirm(u._id === user._id ? 'Leave this project?' : `Remove ${u.name}?`) &&
                run(async () => { await api(`/projects/${project._id}/members/${u._id}`, { method: 'DELETE' }); if (u._id === user._id) leave(); })}>
                {u._id === user._id ? 'Leave' : 'Remove'}
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="card small muted">
        <b style={{ color: 'var(--ink)' }}>What each role can do</b><br />
        Viewer: read tasks, snippets and discussion. Member: also create and edit tasks, share snippets, post messages. Admin: also manage the team and delete anyone’s work. Owner: also delete the project.
      </div>
    </div>
  );
}

/* ───────────── Project workspace ───────────── */
function ProjectPage({ id, user, socket, onGone, refreshProjects }) {
  const [project, setProject] = useState(null);
  const [tab, setTab] = useState('board');
  const [err, setErr] = useState('');

  const load = useCallback(() => api(`/projects/${id}`).then((p) => { setProject(p); setErr(''); }).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { setProject(null); setTab('board'); load(); }, [load]);
  useEffect(() => {
    if (!socket) return;
    const join = () => socket.emit('project:join', id);
    join(); socket.on('connect', join);
    return () => { socket.off('connect', join); socket.emit('project:leave', id); };
  }, [socket, id]);
  useSocketEvent(socket, 'project:changed', (e) => e.projectId === id && load());
  useSocketEvent(socket, 'task:changed', (e) => e.projectId === id && load());

  if (err) return <div className="page"><div className="err" role="alert">Could not open this project: {err}</div><div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={load}>Try again</button><button className="btn" onClick={onGone}>Back to dashboard</button></div></div>;
  if (!project) return <div className="page muted">Loading project…</div>;

  const role = project.myRole;
  const canEdit = RANK[role] >= RANK.member;
  const isAdmin = RANK[role] >= RANK.admin;
  const tabs = [['board', 'Board'], ['snippets', 'Snippets'], ['chat', 'Discussion'], ['team', `Team (${project.members.length})`]];

  const del = async () => {
    if (!confirm(`Delete "${project.name}" and all its tasks, snippets and messages?`)) return;
    try { await api(`/projects/${id}`, { method: 'DELETE' }); refreshProjects(); onGone(); } catch (e) { setErr(e.message); }
  };

  return (
    <div className="page">
      <div className="row wrap">
        <div className="grow">
          <div className="row"><h1>{project.name}</h1><span className="tag">{role}</span></div>
          {project.description && <div className="muted">{project.description}</div>}
        </div>
        <div style={{ minWidth: 220 }}>
          <div className="row small"><span className="grow">Progress</span><b>{project.progress.percent}%</b></div>
          <div className="bar" style={{ margin: '5px 0' }}><i style={{ width: `${project.progress.percent}%` }} /></div>
          <div className="small muted">{project.progress.done} of {project.progress.total} tasks done</div>
        </div>
        {role === 'owner' && <button className="btn danger" onClick={del}>Delete project</button>}
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'board' && <Board project={project} user={user} role={role} canEdit={canEdit} isAdmin={isAdmin} socket={socket} />}
      {tab === 'snippets' && <Snippets project={project} user={user} canEdit={canEdit} isAdmin={isAdmin} socket={socket} />}
      {tab === 'chat' && <Discussion project={project} user={user} canEdit={canEdit} socket={socket} />}
      {tab === 'team' && <Team project={project} user={user} role={role} reload={() => Promise.all([load(), refreshProjects()])} leave={() => { refreshProjects(); onGone(); }} />}
    </div>
  );
}

/* ───────────── App shell ───────────── */
function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState({ page: 'dashboard' });
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsErr, setProjectsErr] = useState('');
  const [notes, setNotes] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [socket, setSocket] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  const loadProjects = useCallback(() => {
    setProjectsLoading(true);
    setProjectsErr('');
    return api('/projects').then(setProjects).catch((e) => setProjectsErr(e.message)).finally(() => setProjectsLoading(false));
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('dc_token')) return setReady(true);
    api('/auth/me').then((d) => setUser(d.user)).catch(() => localStorage.removeItem('dc_token')).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!user) return;
    loadProjects();
    api('/notifications').then(setNotes).catch(() => {});
    const s = io(API, { auth: { token: localStorage.getItem('dc_token') } });
    s.on('notification', (n) => {
      setNotes((prev) => [n, ...prev]);
      setToasts((t) => [...t, n]);
      setTimeout(() => setToasts((t) => t.filter((x) => x._id !== n._id)), 5000);
      loadProjects();
    });
    setSocket(s);
    return () => { s.disconnect(); setSocket(null); };
  }, [user, loadProjects]);

  const logout = () => { localStorage.removeItem('dc_token'); setUser(null); setProjects([]); setNotes([]); setView({ page: 'dashboard' }); };
  const unread = notes.filter((n) => !n.read).length;
  const toggleNotes = () => {
    setShowNotes((v) => !v);
    if (!showNotes && unread) api('/notifications/read', { method: 'POST' }).then(() => setNotes((n) => n.map((x) => ({ ...x, read: true }))));
  };

  if (!ready) return <div className="auth" role="status"><div className="hero"><div style={{ fontWeight: 700, fontSize: 20 }}>DevCollab</div><p>Loading your workspace…</p></div></div>;
  if (!user) return <AuthPage onAuth={setUser} />;

  return (
    <div className="shell">
      <nav className="side" aria-label="Projects">
        <div className="brand">DevCollab</div>
        <button className={`nav ${view.page === 'dashboard' ? 'on' : ''}`} onClick={() => setView({ page: 'dashboard' })}>Dashboard</button>
        <div className="label">Projects</div>
        {projectsLoading && <div className="nav small muted" role="status">Loading projects…</div>}
        {!projectsLoading && projectsErr && <div className="nav small err" role="alert">Projects unavailable. Use Dashboard to retry.</div>}
        {!projectsLoading && !projectsErr && projects.length === 0 && <div className="nav small muted">No projects yet</div>}
        {projects.map((p) => (
          <button key={p._id} className={`nav ${view.id === p._id ? 'on' : ''}`} onClick={() => setView({ page: 'project', id: p._id })}>
            <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
            <span className="small" style={{ opacity: .7 }}>{p.progress.percent}%</span>
          </button>
        ))}
        <button className="nav" onClick={() => setShowNew(true)}>+ New project</button>
      </nav>

      <div className="main">
        <header className="top">
          <div className="grow muted small">{view.page === 'dashboard' ? 'Overview' : 'Project workspace'}</div>
          <div style={{ position: 'relative' }}>
            <button className="btn sm" onClick={toggleNotes} aria-label={`Notifications, ${unread} unread`}>
              Notifications{unread > 0 && <span className="tag" style={{ background: 'var(--amber)', marginLeft: 6 }}>{unread}</span>}
            </button>
            {showNotes && (
              <div className="pop">
                {notes.length === 0 && <div className="note muted">You’re all caught up.</div>}
                {notes.map((n) => (
                  <div key={n._id} className={`note ${n.read ? '' : 'unread'}`} style={{ cursor: n.project ? 'pointer' : 'default' }}
                    onClick={() => { if (n.project && projects.some((p) => p._id === n.project)) { setView({ page: 'project', id: n.project }); setShowNotes(false); } }}>
                    {n.text}<div className="small muted">{fmtDate(n.createdAt)} {fmtTime(n.createdAt)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <Avatar u={user} />
          <span className="small">{user.name}</span>
          <button className="btn sm" onClick={logout}>Sign out</button>
        </header>

        {projectsErr && <div className="page" style={{ paddingBottom: 0 }}><div className="err" role="alert">Could not load projects: {projectsErr} <button className="btn sm" onClick={loadProjects}>Retry</button></div></div>}

        {view.page === 'dashboard'
          ? <Dashboard user={user} projects={projects} open={(id) => setView({ page: 'project', id })} onNew={() => setShowNew(true)} />
          : <ProjectPage key={view.id} id={view.id} user={user} socket={socket} refreshProjects={loadProjects} onGone={() => { setView({ page: 'dashboard' }); loadProjects(); }} />}
      </div>

      {showNew && <NewProject onClose={() => setShowNew(false)} onCreated={(p) => { setShowNew(false); loadProjects(); setView({ page: 'project', id: p._id }); }} />}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t._id} className="toast">{t.text}</div>)}</div>
    </div>
  );
}

function NewProject({ onClose, onCreated }) {
  const [f, setF] = useState({ name: '', description: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { onCreated(await api('/projects', { method: 'POST', body: f })); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="New project" onClose={onClose}>
      <form className="col" onSubmit={submit}>
        {err && <div className="err" role="alert">{err}</div>}
        <Field label="Project name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required autoFocus /></Field>
        <Field label="Description (optional)"><textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</button>
      </form>
    </Modal>
  );
}

createRoot(document.getElementById('root')).render(<App />);
