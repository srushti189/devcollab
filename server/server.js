/**
 * DevCollab API — Express + MongoDB (Mongoose) + Socket.io
 * Single-file backend: config, models, auth, role-based access, REST routes, realtime.
 */
require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/devcollab';
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';
const MIN_DUE_DATE = '2026-12-22';
if (!process.env.JWT_SECRET) console.warn('Warning: JWT_SECRET is not set in server/.env, using an insecure default.');

function validateDueDate(dueDate) {
  if (!dueDate) return null;
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    throw fail(400, 'Due date must use YYYY-MM-DD format');
  }
  const parsed = new Date(`${dueDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dueDate) {
    throw fail(400, 'Due date is invalid');
  }
  if (dueDate < MIN_DUE_DATE) throw fail(400, `Due date cannot be before ${MIN_DUE_DATE}`);
  return dueDate;
}

/* ───────────── Models ───────────── */
const { Schema, model } = mongoose;
const ROLES = ['viewer', 'member', 'admin', 'owner'];
const RANK = { viewer: 0, member: 1, admin: 2, owner: 3 };
const COLORS = ['#2D6CDF', '#E4572E', '#1B998B', '#8E5CD9', '#D98E04', '#C2366B'];

const User = model('User', new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  color: { type: String, default: () => COLORS[Math.floor(Math.random() * COLORS.length)] },
}, { timestamps: true }));

const Project = model('Project', new Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  members: [{
    _id: false,
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ROLES, default: 'member' },
  }],
}, { timestamps: true }));

const Task = model('Task', new Schema({
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  status: { type: String, enum: ['todo', 'in_progress', 'review', 'done'], default: 'todo' },
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  dueDate: { type: Date, default: null },
}, { timestamps: true }));

const Snippet = model('Snippet', new Schema({
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  title: { type: String, required: true, trim: true },
  language: { type: String, default: 'javascript' },
  description: { type: String, default: '' },
  code: { type: String, required: true },
  author: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true }));

const Message = model('Message', new Schema({
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
}, { timestamps: true }));

const Notification = model('Notification', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project' },
  text: { type: String, required: true },
  read: { type: Boolean, default: false },
}, { timestamps: true }));

/* ───────────── App + Socket.io ───────────── */
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CLIENT_URL.split(','), credentials: true } });
app.use(cors({ origin: CLIENT_URL.split(',') }));
app.use(express.json({ limit: '1mb' }));

const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, error) => Object.assign(new Error(error), { status });
const sign = (u) => jwt.sign({ id: u._id }, JWT_SECRET, { expiresIn: '7d' });
const publicUser = (u) => ({ _id: u._id, name: u.name, email: u.email, color: u.color });

io.use((socket, next) => {
  try { socket.userId = jwt.verify(socket.handshake.auth.token, JWT_SECRET).id; next(); }
  catch { next(new Error('unauthorized')); }
});
io.on('connection', (socket) => {
  socket.join(`user:${socket.userId}`);
  socket.on('project:join', async (projectId) => {
    try { await access(projectId, socket.userId, 'viewer'); socket.join(`project:${projectId}`); } catch { /* ignore */ }
  });
  socket.on('project:leave', (projectId) => socket.leave(`project:${projectId}`));
});

/** Persist + push a notification to each recipient (except the actor). */
async function notify(userIds, text, project, actorId) {
  const targets = [...new Set(userIds.filter(Boolean).map(String))].filter((id) => id !== String(actorId));
  if (!targets.length) return;
  const docs = await Notification.insertMany(targets.map((user) => ({ user, text, project })));
  docs.forEach((d) => io.to(`user:${d.user}`).emit('notification', d));
}
const emitProject = (projectId, event, payload = {}) => io.to(`project:${projectId}`).emit(event, { projectId: String(projectId), ...payload });

/* ───────────── Auth + role-based access ───────────── */
const auth = h(async (req, res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try { req.user = { id: jwt.verify(token, JWT_SECRET).id }; } catch { throw fail(401, 'Please sign in again'); }
  next();
});

/** Loads a project and verifies the user holds at least `min` role in it. */
async function access(projectId, userId, min = 'viewer') {
  if (!mongoose.isValidObjectId(projectId)) throw fail(404, 'Project not found');
  const project = await Project.findById(projectId).populate('members.user', 'name email color');
  if (!project) throw fail(404, 'Project not found');
  const me = project.members.find((m) => String(m.user._id) === String(userId));
  if (!me) throw fail(403, 'You are not a member of this project');
  if (RANK[me.role] < RANK[min]) throw fail(403, `This needs the ${min} role or higher`);
  return { project, role: me.role };
}
const needRole = (min) => h(async (req, res, next) => {
  Object.assign(req, await access(req.params.id, req.user.id, min));
  next();
});

/* ───────────── Health check ───────────── */
app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
});

/* ───────────── Auth routes ───────────── */
app.post('/api/auth/register', h(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) throw fail(400, 'Name, email and password are required');
  if (password.length < 6) throw fail(400, 'Password must be at least 6 characters');
  if (await User.findOne({ email })) throw fail(409, 'That email is already registered');
  const user = await User.create({ name, email, password: await bcrypt.hash(password, 10) });
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

app.post('/api/auth/login', h(async (req, res) => {
  const user = await User.findOne({ email: (req.body.email || '').toLowerCase() });
  if (!user || !(await bcrypt.compare(req.body.password || '', user.password))) throw fail(401, 'Wrong email or password');
  res.json({ token: sign(user), user: publicUser(user) });
}));

app.get('/api/auth/me', auth, h(async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) throw fail(401, 'Please sign in again');
  res.json({ user: publicUser(user) });
}));

/* ───────────── Projects & team ───────────── */
async function withProgress(projects, userId) {
  const ids = projects.map((p) => p._id);
  const rows = await Task.aggregate([{ $match: { project: { $in: ids } } }, { $group: { _id: { p: '$project', s: '$status' }, n: { $sum: 1 } } }]);
  return projects.map((p) => {
    const mine = rows.filter((r) => String(r._id.p) === String(p._id));
    const total = mine.reduce((a, r) => a + r.n, 0);
    const done = mine.find((r) => r._id.s === 'done')?.n || 0;
    const me = p.members.find((m) => String(m.user._id || m.user) === String(userId));
    return { ...p.toObject(), progress: { total, done, percent: total ? Math.round((done / total) * 100) : 0 }, myRole: me?.role };
  });
}

app.get('/api/projects', auth, h(async (req, res) => {
  const projects = await Project.find({ 'members.user': req.user.id }).populate('members.user', 'name email color').sort('-updatedAt');
  res.json(await withProgress(projects, req.user.id));
}));

app.post('/api/projects', auth, h(async (req, res) => {
  if (!req.body.name?.trim()) throw fail(400, 'Project name is required');
  const p = await Project.create({ name: req.body.name, description: req.body.description, members: [{ user: req.user.id, role: 'owner' }] });
  await p.populate('members.user', 'name email color');
  res.status(201).json((await withProgress([p], req.user.id))[0]);
}));

app.get('/api/projects/:id', auth, needRole('viewer'), h(async (req, res) => {
  res.json((await withProgress([req.project], req.user.id))[0]);
}));

app.delete('/api/projects/:id', auth, needRole('owner'), h(async (req, res) => {
  await Promise.all([Task.deleteMany({ project: req.project._id }), Snippet.deleteMany({ project: req.project._id }),
    Message.deleteMany({ project: req.project._id }), req.project.deleteOne()]);
  await notify(req.project.members.map((m) => m.user._id), `Project "${req.project.name}" was deleted`, null, req.user.id);
  res.json({ ok: true });
}));

app.post('/api/projects/:id/members', auth, needRole('admin'), h(async (req, res) => {
  const { email, role = 'member' } = req.body;
  if (!['viewer', 'member', 'admin'].includes(role)) throw fail(400, 'Choose viewer, member or admin');
  if (role === 'admin' && req.role !== 'owner') throw fail(403, 'Only the owner can add admins');
  const user = await User.findOne({ email: (email || '').toLowerCase() });
  if (!user) throw fail(404, 'No user with that email. Ask them to sign up first.');
  if (req.project.members.some((m) => String(m.user._id) === String(user._id))) throw fail(409, 'Already on the team');
  req.project.members.push({ user: user._id, role });
  await req.project.save();
  await notify([user._id], `You were added to "${req.project.name}" as ${role}`, req.project._id, req.user.id);
  emitProject(req.project._id, 'project:changed');
  res.status(201).json({ ok: true });
}));

app.patch('/api/projects/:id/members/:userId', auth, needRole('admin'), h(async (req, res) => {
  const m = req.project.members.find((x) => String(x.user._id) === req.params.userId);
  if (!m) throw fail(404, 'Member not found');
  if (m.role === 'owner') throw fail(400, "The owner's role can't be changed");
  if (!['viewer', 'member', 'admin'].includes(req.body.role)) throw fail(400, 'Invalid role');
  if (req.body.role === 'admin' && req.role !== 'owner') throw fail(403, 'Only the owner can promote admins');
  m.role = req.body.role;
  await req.project.save();
  await notify([req.params.userId], `Your role in "${req.project.name}" is now ${m.role}`, req.project._id, req.user.id);
  emitProject(req.project._id, 'project:changed');
  res.json({ ok: true });
}));

app.delete('/api/projects/:id/members/:userId', auth, h(async (req, res) => {
  const { project, role } = await access(req.params.id, req.user.id, 'viewer');
  const leaving = req.params.userId === req.user.id;
  if (!leaving && RANK[role] < RANK.admin) throw fail(403, 'Only admins can remove members');
  const m = project.members.find((x) => String(x.user._id) === req.params.userId);
  if (!m) throw fail(404, 'Member not found');
  if (m.role === 'owner') throw fail(400, 'The owner cannot be removed');
  project.members = project.members.filter((x) => x !== m);
  await project.save();
  await Task.updateMany({ project: project._id, assignee: req.params.userId }, { assignee: null });
  if (!leaving) await notify([req.params.userId], `You were removed from "${project.name}"`, null, req.user.id);
  emitProject(project._id, 'project:changed');
  res.json({ ok: true });
}));

/* ───────────── Tasks ───────────── */
const taskPop = (q) => q.populate('assignee', 'name color').populate('createdBy', 'name');

function validateTaskAssignee(project, assignee, actorRole, existingAssignee) {
  if (!assignee) return;
  const member = project.members.find((m) => String(m.user._id) === assignee);
  if (!member) throw fail(400, 'Assignee must be on the team');
  if (String(existingAssignee || '') === String(assignee)) return;
  if (actorRole === 'member' && ['admin', 'owner'].includes(member.role)) {
    throw fail(403, 'Members cannot assign tasks to admins or the owner');
  }
}

app.get('/api/projects/:id/tasks', auth, needRole('viewer'), h(async (req, res) => {
  res.json(await taskPop(Task.find({ project: req.project._id }).sort('-createdAt')));
}));

app.post('/api/projects/:id/tasks', auth, needRole('member'), h(async (req, res) => {
  const { title, description, priority, assignee, dueDate, status } = req.body;
  if (!title?.trim()) throw fail(400, 'Task title is required');
  validateTaskAssignee(req.project, assignee, req.role);
  const t = await Task.create({ project: req.project._id, title, description, priority, status, assignee: assignee || null, dueDate: validateDueDate(dueDate), createdBy: req.user.id });
  if (assignee) await notify([assignee], `New task assigned: "${t.title}" in ${req.project.name}`, req.project._id, req.user.id);
  emitProject(req.project._id, 'task:changed');
  res.status(201).json(await taskPop(Task.findById(t._id)));
}));

app.patch('/api/tasks/:taskId', auth, h(async (req, res) => {
  const task = await Task.findById(req.params.taskId);
  if (!task) throw fail(404, 'Task not found');
  const { project, role } = await access(task.project, req.user.id, 'member');
  const before = { assignee: String(task.assignee || ''), status: task.status };
  if ('dueDate' in req.body) task.dueDate = validateDueDate(req.body.dueDate);
  for (const k of ['title', 'description', 'priority', 'status']) if (k in req.body) task[k] = req.body[k] || task[k];
  if ('assignee' in req.body) {
    validateTaskAssignee(project, req.body.assignee, role, task.assignee);
    task.assignee = req.body.assignee || null;
  }
  await task.save();
  if (String(task.assignee || '') !== before.assignee) await notify([task.assignee], `You were assigned "${task.title}" in ${project.name}`, project._id, req.user.id);
  if (task.status !== before.status) await notify([task.createdBy, task.assignee], `"${task.title}" moved to ${task.status.replace('_', ' ')}`, project._id, req.user.id);
  emitProject(project._id, 'task:changed');
  res.json(await taskPop(Task.findById(task._id)));
}));

app.delete('/api/tasks/:taskId', auth, h(async (req, res) => {
  const task = await Task.findById(req.params.taskId);
  if (!task) throw fail(404, 'Task not found');
  const { role } = await access(task.project, req.user.id, 'member');
  if (RANK[role] < RANK.admin && String(task.createdBy) !== req.user.id) throw fail(403, 'Only admins or the task creator can delete it');
  await task.deleteOne();
  emitProject(task.project, 'task:changed');
  res.json({ ok: true });
}));

/* ───────────── Snippets ───────────── */
app.get('/api/projects/:id/snippets', auth, needRole('viewer'), h(async (req, res) => {
  res.json(await Snippet.find({ project: req.project._id }).populate('author', 'name color').sort('-createdAt'));
}));

app.post('/api/projects/:id/snippets', auth, needRole('member'), h(async (req, res) => {
  const { title, code, language, description } = req.body;
  if (!title?.trim() || !code?.trim()) throw fail(400, 'Title and code are required');
  const s = await Snippet.create({ project: req.project._id, title, code, language, description, author: req.user.id });
  await notify(req.project.members.map((m) => m.user._id), `New snippet "${s.title}" shared in ${req.project.name}`, req.project._id, req.user.id);
  emitProject(req.project._id, 'snippet:changed');
  res.status(201).json(await s.populate('author', 'name color'));
}));

app.delete('/api/snippets/:snippetId', auth, h(async (req, res) => {
  const s = await Snippet.findById(req.params.snippetId);
  if (!s) throw fail(404, 'Snippet not found');
  const { role } = await access(s.project, req.user.id, 'member');
  if (RANK[role] < RANK.admin && String(s.author) !== req.user.id) throw fail(403, 'Only admins or the author can delete this');
  await s.deleteOne();
  emitProject(s.project, 'snippet:changed');
  res.json({ ok: true });
}));

/* ───────────── Discussions ───────────── */
app.get('/api/projects/:id/messages', auth, needRole('viewer'), h(async (req, res) => {
  const msgs = await Message.find({ project: req.project._id }).populate('author', 'name color').sort('-createdAt').limit(100);
  res.json(msgs.reverse());
}));

app.post('/api/projects/:id/messages', auth, needRole('member'), h(async (req, res) => {
  if (!req.body.text?.trim()) throw fail(400, 'Write a message first');
  const m = await (await Message.create({ project: req.project._id, author: req.user.id, text: req.body.text })).populate('author', 'name color');
  emitProject(req.project._id, 'message:new', { message: m });
  res.status(201).json(m);
}));

/* ───────────── Notifications & dashboard ───────────── */
app.get('/api/notifications', auth, h(async (req, res) => {
  res.json(await Notification.find({ user: req.user.id }).sort('-createdAt').limit(30));
}));
app.post('/api/notifications/read', auth, h(async (req, res) => {
  await Notification.updateMany({ user: req.user.id, read: false }, { read: true });
  res.json({ ok: true });
}));

app.get('/api/dashboard', auth, h(async (req, res) => {
  const projects = await Project.find({ 'members.user': req.user.id }).select('_id name');
  const mine = await Task.find({ project: { $in: projects.map((p) => p._id) }, assignee: req.user.id })
    .populate('project', 'name').sort('dueDate').lean();
  const stats = { todo: 0, in_progress: 0, review: 0, done: 0 };
  mine.forEach((t) => stats[t.status]++);
  const now = Date.now();
  res.json({
    stats,
    projectCount: projects.length,
    overdue: mine.filter((t) => t.status !== 'done' && t.dueDate && new Date(t.dueDate) < now).length,
    myTasks: mine.filter((t) => t.status !== 'done').slice(0, 8),
  });
}));

app.use((err, req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong on the server' });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use. Stop the other app or set PORT in server/.env.`);
  else console.error('Server error:', e.message);
  process.exit(1);
});

mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 })
  .then(() => {
    console.log('MongoDB connected');
    server.listen(PORT, () => console.log(`DevCollab API on http://localhost:${PORT}`));
  })
  .catch((e) => {
    console.error('MongoDB connection failed:', e.message);
    console.error(`Check that MongoDB is running and MONGO_URI in server/.env is correct (now: ${MONGO_URI}).`);
    process.exit(1);
  });
