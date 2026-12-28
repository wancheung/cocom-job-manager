// NTV Job Manager - Backend API
const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Data store ----------
let db = { users: [], jobs: [], nextJobId: 1, settings: { payoutNote: '' } };

function loadDb() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (!db.users) db.users = [];
      if (!db.jobs) db.jobs = [];
      if (!db.nextJobId) db.nextJobId = db.jobs.length + 1;
      if (!db.settings) db.settings = { payoutNote: '' };
    }
  } catch (e) { console.error('Load db error', e); }
}
function saveDb() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
loadDb();

// Seed admin account (only if no users exist)
if (db.users.length === 0) {
  db.users.push({
    id: 1,
    name: 'Trần Văn Chương',
    phone: 'admin',
    password: 'admin123',
    role: 'admin',
    status: 'approved',
    createdAt: new Date().toISOString()
  });
  saveDb();
  console.log('Seeded default admin: phone=admin / password=admin123');
}

// ---------- Middleware ----------
app.use(express.json({ limit: '10mb' }));

// Simple token auth: token = userId (signed loosely) kept in memory map
const tokens = {}; // token -> userId
function makeToken(userId) {
  const t = 'tk_' + userId + '_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  tokens[t] = userId;
  return t;
}
function auth(req, res, next) {
  const h = req.headers['authorization'] || '';
  const t = h.replace('Bearer ', '');
  if (!t || !tokens[t]) return res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên đã hết hạn' });
  const user = db.users.find(u => u.id === tokens[t]);
  if (!user) return res.status(401).json({ error: 'Tài khoản không tồn tại' });
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Chỉ quản trị mới được làm việc này' });
  next();
}

// ---------- Auth ----------
app.post('/api/register', (req, res) => {
  const { name, phone, password, device, work, gear, lens } = req.body || {};
  if (!name || !phone || !password) return res.status(400).json({ error: 'Vui lòng nhập đủ tên, số điện thoại và mật khẩu' });
  if (db.users.some(u => u.phone === phone)) return res.status(400).json({ error: 'Số điện thoại đã được đăng ký' });
  const user = {
    id: db.users.reduce((m, u) => Math.max(m, u.id), 0) + 1,
    name, phone, password,
    device: device || '',
    work: Array.isArray(work) ? work : [],
    gear: gear || '',
    lens: lens || '',
    role: 'member',
    status: 'pending', // admin must approve
    createdAt: new Date().toISOString()
  };
  db.users.push(user);
  saveDb();
  res.json({ ok: true, message: 'Đăng ký thành công! Vui lòng chờ quản trị duyệt tài khoản.' });
});

app.post('/api/login', (req, res) => {
  const { phone, password } = req.body || {};
  const user = db.users.find(u => u.phone === phone && u.password === password);
  if (!user) return res.status(401).json({ error: 'Sai số điện thoại hoặc mật khẩu' });
  if (user.status === 'pending') return res.status(403).json({ error: 'Tài khoản đang chờ quản trị duyệt' });
  if (user.status === 'rejected') return res.status(403).json({ error: 'Tài khoản đã bị từ chối. Liên hệ quản trị.' });
  const token = makeToken(user.id);
  res.json({ ok: true, token, user: publicUser(user) });
});

function publicUser(u) {
  return { id: u.id, name: u.name, phone: u.phone, role: u.role, status: u.status, device: u.device || '', work: u.work || [], gear: u.gear || '', lens: u.lens || '' };
}

app.get('/api/me', auth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ---------- Users (admin) ----------
app.get('/api/users', auth, requireAdmin, (req, res) => {
  res.json(db.users.map(publicUser));
});
app.post('/api/users/:id/approve', auth, requireAdmin, (req, res) => {
  const u = db.users.find(x => x.id === Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Không tìm thấy thành viên' });
  u.status = 'approved';
  saveDb();
  res.json({ ok: true });
});
app.post('/api/users/:id/reject', auth, requireAdmin, (req, res) => {
  const u = db.users.find(x => x.id === Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Không tìm thấy thành viên' });
  u.status = 'rejected';
  saveDb();
  res.json({ ok: true });
});
app.post('/api/users/:id/delete', auth, requireAdmin, (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'Không thể xóa chính mình' });
  db.users = db.users.filter(x => x.id !== Number(req.params.id));
  saveDb();
  res.json({ ok: true });
});

// ---------- Jobs ----------
function jobView(j) {
  const assignee = db.users.find(u => u.id === j.assigneeId);
  return { ...j, assigneeName: assignee ? assignee.name : null };
}

app.get('/api/jobs', auth, (req, res) => {
  let jobs = db.jobs;
  if (req.user.role !== 'admin') jobs = jobs.filter(j => j.assigneeId === req.user.id);
  res.json(jobs.map(jobView));
});

app.post('/api/jobs', auth, requireAdmin, (req, res) => {
  const { title, description, assigneeId, dueDate, budget } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Thiếu tên công việc' });
  const job = {
    id: db.nextJobId++,
    title, description: description || '',
    assigneeId: assigneeId ? Number(assigneeId) : null,
    dueDate: dueDate || null,
    budget: budget ? Number(budget) : 0,
    status: 'todo',          // todo | doing | done | awaiting_payment
    createdAt: new Date().toISOString(),
    history: [{ at: new Date().toISOString(), by: req.user.name, action: 'Tạo công việc' }]
  };
  db.jobs.push(job);
  saveDb();
  res.json({ ok: true, job: jobView(job) });
});

app.post('/api/jobs/:id/status', auth, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { status } = req.body || {};
  const allowed = ['todo', 'doing', 'done', 'awaiting_payment'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Trạng thái không hợp lệ' });
  if (req.user.role !== 'admin' && job.assigneeId !== req.user.id) {
    return res.status(403).json({ error: 'Bạn không có quyền với công việc này' });
  }
  job.status = status;
  job.history.push({ at: new Date().toISOString(), by: req.user.name, action: 'Đổi trạng thái → ' + status });
  saveDb();
  res.json({ ok: true, job: jobView(job) });
});

app.post('/api/jobs/:id/assign', auth, requireAdmin, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { assigneeId } = req.body || {};
  job.assigneeId = assigneeId ? Number(assigneeId) : null;
  const a = db.users.find(u => u.id === job.assigneeId);
  job.history.push({ at: new Date().toISOString(), by: req.user.name, action: 'Giao cho ' + (a ? a.name : '(chưa giao)') });
  saveDb();
  res.json({ ok: true, job: jobView(job) });
});

// Change my own password
app.post('/api/me/password', auth, (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (req.user.password !== oldPassword) return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
  if (!newPassword || String(newPassword).length < 4) return res.status(400).json({ error: 'Mật khẩu mới phải từ 4 ký tự trở lên' });
  req.user.password = newPassword;
  saveDb();
  res.json({ ok: true });
});

// Update my own name
app.post('/api/me/profile', auth, (req, res) => {
  const { name } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Tên không được để trống' });
  req.user.name = String(name).trim();
  saveDb();
  res.json({ ok: true, user: publicUser(req.user) });
});

app.post('/api/jobs/:id/edit', auth, requireAdmin, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { title, description, dueDate, budget } = req.body || {};
  if (title !== undefined) job.title = title;
  if (description !== undefined) job.description = description;
  if (dueDate !== undefined) job.dueDate = dueDate;
  if (budget !== undefined) job.budget = Number(budget) || 0;
  saveDb();
  res.json({ ok: true, job: jobView(job) });
});

app.post('/api/jobs/:id/delete', auth, requireAdmin, (req, res) => {
  const before = db.jobs.length;
  db.jobs = db.jobs.filter(j => j.id !== Number(req.params.id));
  if (db.jobs.length === before) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  saveDb();
  res.json({ ok: true });
});

// Stats for admin dashboard
app.get('/api/stats', auth, (req, res) => {
  const myJobs = req.user.role === 'admin' ? db.jobs : db.jobs.filter(j => j.assigneeId === req.user.id);
  const totalBudget = jobs => jobs.reduce((s, j) => s + (j.budget || 0), 0);
  res.json({
    todo: myJobs.filter(j => j.status === 'todo').length,
    doing: myJobs.filter(j => j.status === 'doing').length,
    done: myJobs.filter(j => j.status === 'done').length,
    awaiting: myJobs.filter(j => j.status === 'awaiting_payment').length,
    pendingUsers: db.users.filter(u => u.status === 'pending' && u.role === 'member').length,
    totalPayout: totalBudget(myJobs.filter(j => j.status === 'done' || j.status === 'awaiting_payment'))
  });
});

// Dev helper: save PWA icons from base64 data URLs (used once during branding setup)
app.post('/api-dev/save-icon', (req, res) => {
  const { name, data } = req.body || {};
  if (!name || !data || !/^[\w.-]+\.png$/.test(name) || !data.startsWith('data:image/png;base64,')) {
    return res.status(400).json({ error: 'Invalid' });
  }
  const b64 = data.slice('data:image/png;base64,'.length);
  fs.writeFileSync(path.join(__dirname, 'public', 'icons', name), Buffer.from(b64, 'base64'));
  res.json({ ok: true });
});

// ---------- Static / PWA ----------
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => console.log(`NTV Job Manager running on http://localhost:${PORT}`));
