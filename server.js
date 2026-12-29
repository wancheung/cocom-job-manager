// COCOM Job Manager - Backend API
const express = require('express');
const path = require('path');
const fs = require('fs');
const webpush = require('web-push');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// Load .env if present (local dev convenience; on Render use dashboard env vars)
(function loadEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
    }
  } catch (e) {}
})();

// ---------- Data store: Supabase (primary) with local file fallback ----------
// Keys come from environment variables only (never hardcoded - repo is public)
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_SECRET = process.env.SUPABASE_SECRET_KEY || '';
const supabaseEnabled = !!(SUPABASE_URL && SUPABASE_SECRET);

let db = { users: [], jobs: [], nextJobId: 1 };
let saveTimer = null;
let supabaseOk = false;

async function loadDb() {
  if (supabaseEnabled) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/app_state?select=data&id=eq.1`, {
        headers: { apikey: SUPABASE_SECRET, Authorization: `Bearer ${SUPABASE_SECRET}` }
      });
      if (res.ok) {
        const rows = await res.json();
        if (rows.length > 0 && rows[0].data) {
          db = rows[0].data;
          supabaseOk = true;
          console.log('Loaded data from Supabase');
        } else {
          // row missing (SQL not run) -> create it
          const put = await fetch(`${SUPABASE_URL}/rest/v1/app_state`, {
            method: 'POST',
            headers: {
              apikey: SUPABASE_SECRET,
              Authorization: `Bearer ${SUPABASE_SECRET}`,
              'Content-Type': 'application/json',
              Prefer: 'resolution=merge-duplicates'
            },
            body: JSON.stringify({ id: 1, data: db })
          });
          if (put.ok) { supabaseOk = true; console.log('Initialized app_state row in Supabase'); }
          else console.error('Supabase init failed:', put.status, await put.text());
        }
      } else {
        console.error('Supabase load failed:', res.status, await res.text());
      }
    } catch (e) {
      console.error('Supabase unreachable:', e.message);
    }
  }
  // Local file: fallback source (Supabase down) or one-time migration up
  try {
    if (fs.existsSync(DATA_FILE)) {
      const local = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      const hasLocalData = local.users && local.users.length;
      if (!supabaseOk && hasLocalData) {
        db = local;
        console.log('Using local file data (Supabase unavailable)');
      } else if (supabaseOk && hasLocalData && (!db.users || db.users.length === 0)) {
        db = local;
        await pushToSupabase();
        console.log('Migrated local data to Supabase');
      }
    }
  } catch (e) { console.error('Local load error', e.message); }
  if (!db.users) db.users = [];
  if (!db.jobs) db.jobs = [];
  if (!db.nextJobId) db.nextJobId = db.jobs.length + 1;
  migrateAndSeed();
}

async function pushToSupabase() {
  if (!supabaseOk) return;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/app_state`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_SECRET,
        Authorization: `Bearer ${SUPABASE_SECRET}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      },
      body: JSON.stringify({ id: 1, data: db, updated_at: new Date().toISOString() })
    });
    if (!res.ok) console.error('Supabase save failed:', res.status);
  } catch (e) { console.error('Supabase save error:', e.message); }
}

// Debounced save: write local file immediately (cheap), Supabase shortly after
function saveDb() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); } catch (e) {}
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(pushToSupabase, 800);
}

function migrateAndSeed() {
  for (const j of db.jobs) {
    if (!Array.isArray(j.crew)) {
      j.crew = j.assigneeId ? [{ userId: j.assigneeId, role: '', fee: j.budget || 0, paid: false, copyDone: false, editDone: false }] : [];
      delete j.assigneeId;
      j.customer = j.customer || '';
    }
  }
  if (db.users.length === 0) {
    db.users.push({
      id: 1, name: 'Trần Văn Chương', phone: 'admin', password: 'admin123',
      role: 'admin', status: 'approved', createdAt: new Date().toISOString(),
      work: [], gear: '', lens: '', pushSubs: []
    });
    saveDb();
  }
}

// ---------- Web Push (VAPID) ----------
let vapid = null;
if (fs.existsSync(VAPID_FILE)) {
  try { vapid = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')); } catch (e) { vapid = null; }
}
if (!vapid) {
  vapid = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_FILE, JSON.stringify(vapid, null, 2));
  console.log('Generated new VAPID keys');
}
webpush.setVapidDetails('mailto:cocom-job-manager@example.com', vapid.publicKey, vapid.privateKey);

function pushToUser(userId, title, body) {
  const u = db.users.find(x => x.id === userId);
  if (!u || !Array.isArray(u.pushSubs) || u.pushSubs.length === 0) return;
  const payload = JSON.stringify({ title, body });
  u.pushSubs = u.pushSubs.filter(sub => {
    webpush.sendNotification(sub, payload).catch(err => {
      if (err.statusCode === 404 || err.statusCode === 410) return false; // dead sub -> drop
      console.error('Push error', err.statusCode, err.message);
      return true;
    });
    return true;
  });
  saveDb();
}

// ---------- Middleware ----------
app.use(express.json({ limit: '2mb' }));

const tokens = {};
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
  const { name, phone, password, device, work, gear, lens, bank } = req.body || {};
  if (!name || !phone || !password) return res.status(400).json({ error: 'Vui lòng nhập đủ tên, số điện thoại và mật khẩu' });
  if (db.users.some(u => u.phone === phone)) return res.status(400).json({ error: 'Số điện thoại đã được đăng ký' });
  const user = {
    id: db.users.reduce((m, u) => Math.max(m, u.id), 0) + 1,
    name, phone, password,
    device: device || '',
    work: Array.isArray(work) ? work : [],
    gear: gear || '',
    lens: lens || '',
    bank: bank || '',
    role: 'member',
    status: 'pending',
    createdAt: new Date().toISOString(),
    pushSubs: []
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
  return { id: u.id, name: u.name, phone: u.phone, role: u.role, status: u.status, work: u.work || [], gear: u.gear || '', lens: u.lens || '', bank: u.bank || '' };
}

app.get('/api/me', auth, (req, res) => {
  res.json({ user: publicUser(req.user) });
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

// Update my own name / bank
app.post('/api/me/profile', auth, (req, res) => {
  const { name, bank } = req.body || {};
  if (name !== undefined) {
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Tên không được để trống' });
    req.user.name = String(name).trim();
  }
  if (bank !== undefined) req.user.bank = String(bank).trim().slice(0, 100);
  saveDb();
  res.json({ ok: true, user: publicUser(req.user) });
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
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'Không thể xóa chính mình' });
  const u = db.users.find(x => x.id === id);
  if (!u) return res.status(404).json({ error: 'Không tìm thấy thành viên' });
  db.users = db.users.filter(x => x.id !== id);
  // Remove them from all job crews
  for (const j of db.jobs) {
    if (Array.isArray(j.crew) && j.crew.some(c => c.userId === id)) {
      j.crew = j.crew.filter(c => c.userId !== id);
    }
  }
  saveDb();
  res.json({ ok: true });
});

// ---------- Push notifications ----------
app.get('/api/push/public-key', (req, res) => {
  res.json({ publicKey: vapid.publicKey });
});
app.post('/api/push/subscribe', auth, (req, res) => {
  const sub = req.body && req.body.subscription;
  if (!sub || !sub.endpoint) return res.status(400).json({ error: 'Invalid subscription' });
  if (!Array.isArray(req.user.pushSubs)) req.user.pushSubs = [];
  if (!req.user.pushSubs.some(s => s.endpoint === sub.endpoint)) {
    req.user.pushSubs.push(sub);
    saveDb();
  }
  res.json({ ok: true });
});
app.post('/api/push/unsubscribe', auth, (req, res) => {
  const sub = req.body && req.body.subscription;
  if (sub && Array.isArray(req.user.pushSubs)) {
    req.user.pushSubs = req.user.pushSubs.filter(s => s.endpoint !== sub.endpoint);
    saveDb();
  }
  res.json({ ok: true });
});

// ---------- Jobs ----------
const STATUSES = ['todo', 'doing', 'done', 'awaiting_payment'];
const STATUS = { todo: 'Chuẩn bị làm', doing: 'Đang làm', done: 'Đã làm', awaiting_payment: 'Chờ thanh toán' };

function crewView(crew) {
  return (crew || []).map(c => {
    const u = db.users.find(x => x.id === c.userId);
    return { ...c, name: u ? u.name : '(đã xóa)', phone: u ? u.phone : '' };
  });
}
function jobView(j) {
  return { ...j, crew: crewView(j.crew), code: j.code || ('JOB-' + String(j.id).padStart(3, '0')) };
}

app.get('/api/jobs', auth, (req, res) => {
  let jobs = db.jobs;
  if (req.user.role !== 'admin') jobs = jobs.filter(j => (j.crew || []).some(c => c.userId === req.user.id));
  res.json(jobs.map(jobView));
});

function parseCrew(crew) {
  if (!Array.isArray(crew)) return [];
  return crew.filter(c => c.userId).map(c => ({
    userId: Number(c.userId),
    role: String(c.role || ''),
    fee: Number(c.fee) || 0,
    paid: false,
    copyDone: false,
    editDone: false
  }));
}

app.post('/api/jobs', auth, (req, res) => {
  const { title, customer, description, dueDate, crew, myRole, shootDate, deadline, copyStatus, driveLink, driveNote, editStatus, version, isFinal, finalLink } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Thiếu tên công việc' });
  const isMember = req.user.role !== 'admin';
  const id = db.nextJobId++;
  const job = {
    id,
    code: 'JOB-' + String(id).padStart(3, '0'),
    title, customer: customer || '', description: description || '',
    dueDate: deadline || dueDate || null,
    // Extended fields (per reference app)
    myRole: myRole || '',                  // vai trò của người tạo
    shootDate: shootDate || null,          // ngày quay / nhận
    copyStatus: copyStatus || 'not_copied', // not_copied | copying | copied
    driveLink: driveLink || '',            // link thư mục gốc Drive/NAS
    driveNote: driveNote || '',            // ghi chú file gốc
    editStatus: editStatus || 'not_edited', // not_edited | editing | edited
    version: Number(version) || 0,         // version hiện tại
    isFinal: !!isFinal,                    // đã Final?
    finalLink: finalLink || '',            // link Final
    status: 'todo',
    createdBy: req.user.id,
    crew: isMember ? [{ userId: req.user.id, role: myRole || '', fee: 0, paid: false, copyDone: false, editDone: false }] : parseCrew(crew),
    createdAt: new Date().toISOString(),
    history: [{ at: new Date().toISOString(), by: req.user.name, action: isMember ? 'Member tạo job (chờ admin duyệt)' : 'Tạo công việc' }]
  };
  db.jobs.push(job);
  saveDb();
  // Notify crew members (admin-created jobs)
  if (!isMember) {
    for (const c of job.crew) {
      if (c.userId !== req.user.id) {
        pushToUser(c.userId, 'Job mới từ COCOM: ' + job.code, job.title + (c.role ? ' • Vai trò: ' + c.role : ''));
      }
    }
  }
  res.json({ ok: true, job: jobView(job) });
});

app.post('/api/jobs/:id/edit', auth, requireAdmin, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { title, customer, description, dueDate, crew, paidMap, myRole, shootDate, deadline, copyStatus, driveLink, driveNote, editStatus, version, isFinal, finalLink } = req.body || {};
  if (title !== undefined) job.title = title;
  if (customer !== undefined) job.customer = customer;
  if (description !== undefined) job.description = description;
  if (dueDate !== undefined) job.dueDate = dueDate;
  if (deadline !== undefined) job.dueDate = deadline;
  if (myRole !== undefined) job.myRole = myRole;
  if (shootDate !== undefined) job.shootDate = shootDate;
  if (copyStatus !== undefined) job.copyStatus = copyStatus;
  if (driveLink !== undefined) job.driveLink = driveLink;
  if (driveNote !== undefined) job.driveNote = driveNote;
  if (editStatus !== undefined) job.editStatus = editStatus;
  if (version !== undefined) job.version = Number(version) || 0;
  if (isFinal !== undefined) job.isFinal = !!isFinal;
  if (finalLink !== undefined) job.finalLink = finalLink;
  let newCrew = null;
  if (crew !== undefined) {
    const prev = job.crew || [];
    newCrew = parseCrew(crew);
    // preserve progress/paid state of members that stay
    job.crew = newCrew.map(c => {
      const old = prev.find(p => p.userId === c.userId);
      return old ? { ...c, paid: old.paid, copyDone: old.copyDone, editDone: old.editDone } : c;
    });
    // notify newly added members
    for (const c of job.crew) {
      if (!prev.some(p => p.userId === c.userId) && c.userId !== req.user.id) {
        pushToUser(c.userId, 'Bạn được thêm vào job ' + (job.code || ''), job.title);
      }
    }
  }
  if (paidMap) {
    for (const c of job.crew) {
      if (paidMap[c.userId] !== undefined) c.paid = !!paidMap[c.userId];
    }
  }
  saveDb();
  res.json({ ok: true, job: jobView(job) });
});

// toggle own or (admin: any) progress flags + edit progress fields
app.post('/api/jobs/:id/progress', auth, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { userId, copyDone, editDone, status, copyStatus, driveLink, driveNote, editStatus, version, isFinal, finalLink, shootDate, myRole } = req.body || {};
  const targetUserId = req.user.role === 'admin' && userId ? Number(userId) : req.user.id;
  const c = (job.crew || []).find(x => x.userId === targetUserId);
  const isCreator = job.createdBy === req.user.id;
  if (!c && !isCreator && req.user.role !== 'admin') return res.status(403).json({ error: 'Bạn không có trong ekip job này' });
  if (c) {
    if (copyDone !== undefined) c.copyDone = !!copyDone;
    if (editDone !== undefined) c.editDone = !!editDone;
  }
  // Extended progress fields: creator or admin only
  if (req.user.role === 'admin' || isCreator) {
    if (copyStatus !== undefined) job.copyStatus = copyStatus;
    if (driveLink !== undefined) job.driveLink = driveLink;
    if (driveNote !== undefined) job.driveNote = driveNote;
    if (editStatus !== undefined) job.editStatus = editStatus;
    if (version !== undefined) job.version = Number(version) || 0;
    if (isFinal !== undefined) job.isFinal = !!isFinal;
    if (finalLink !== undefined) job.finalLink = finalLink;
    if (shootDate !== undefined) job.shootDate = shootDate;
    if (myRole !== undefined) job.myRole = myRole;
  }
  if (status !== undefined) {
    if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Trạng thái không hợp lệ' });
    job.status = status;
  }
  job.history.push({ at: new Date().toISOString(), by: req.user.name, action: 'Cập nhật tiến độ' });
  saveDb();
  if (req.user.role !== 'admin') {
    pushToUser(1, 'Cập nhật tiến độ: ' + job.code, req.user.name + ' vừa cập nhật "' + job.title + '"');
  }
  res.json({ ok: true, job: jobView(job) });
});

// member set own status quickly (kept for compat)
app.post('/api/jobs/:id/status', auth, (req, res) => {
  const job = db.jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  const { status } = req.body || {};
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Trạng thái không hợp lệ' });
  if (req.user.role !== 'admin' && !(job.crew || []).some(c => c.userId === req.user.id)) {
    return res.status(403).json({ error: 'Bạn không có quyền với job này' });
  }
  job.status = status;
  job.history.push({ at: new Date().toISOString(), by: req.user.name, action: 'Đổi trạng thái → ' + status });
  saveDb();
  if (req.user.role !== 'admin') pushToUser(1, 'Job ' + (job.code || '') + ' chuyển trạng thái', req.user.name + ': ' + job.title);
  res.json({ ok: true, job: jobView(job) });
});

app.post('/api/jobs/:id/delete', auth, requireAdmin, (req, res) => {
  const before = db.jobs.length;
  db.jobs = db.jobs.filter(j => j.id !== Number(req.params.id));
  if (db.jobs.length === before) return res.status(404).json({ error: 'Không tìm thấy công việc' });
  saveDb();
  res.json({ ok: true });
});

// ---------- Monthly payout stats (admin) ----------
app.get('/api/stats/monthly', auth, requireAdmin, (req, res) => {
  const months = {}; // 'YYYY-MM' -> {paid, unpaid, jobs, members}
  for (const j of db.jobs) {
    const m = (j.createdAt || '').slice(0, 7);
    if (!m) continue;
    months[m] = months[m] || { month: m, jobs: 0, paid: 0, unpaid: 0, memberCount: new Set() };
    months[m].jobs++;
    for (const c of (j.crew || [])) {
      if (j.status === 'done' || j.status === 'awaiting_payment') {
        if (c.paid) months[m].paid += c.fee || 0;
        else months[m].unpaid += c.fee || 0;
      }
      months[m].memberCount.add(c.userId);
    }
  }
  const list = Object.values(months).sort((a, b) => b.month.localeCompare(a.month))
    .map(m => ({ month: m.month, jobs: m.jobs, paid: m.paid, unpaid: m.unpaid, members: m.memberCount.size }));
  const totalPaid = list.reduce((s, m) => s + m.paid, 0);
  const totalUnpaid = list.reduce((s, m) => s + m.unpaid, 0);
  res.json({ months: list, totalPaid, totalUnpaid });
});

// ---------- Export CSV (admin) ----------
function csvCell(v) {
  const s = String(v ?? '');
  return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function csvRows(rows) {
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(';')).join('\n'); // BOM for Excel UTF-8
}

app.get('/api/export/jobs', auth, requireAdmin, (req, res) => {
  const rows = [['Mã job', 'Tên job', 'Khách hàng', 'Hạn', 'Trạng thái', 'Thành viên', 'Vai trò', 'Cát-xé', 'Đã trả', 'Chép file', 'Dựng phim', 'Ngày tạo']];
  for (const j of db.jobs) {
    const crew = j.crew || [];
    if (crew.length === 0) {
      rows.push([j.code, j.title, j.customer, j.dueDate || '', STATUS[j.status] || j.status, '(chưa giao ekip)', '', '', '', '', '', j.createdAt.slice(0, 10)]);
    } else {
      for (const c of crew) {
        const u = db.users.find(x => x.id === c.userId);
        rows.push([j.code, j.title, j.customer, j.dueDate || '', STATUS[j.status] || j.status,
          u ? u.name : '', c.role || '', c.fee || 0, c.paid ? 'Đã trả' : 'Chưa trả',
          c.copyDone ? 'Xong' : 'Chưa', c.editDone ? 'Xong' : 'Chưa', j.createdAt.slice(0, 10)]);
      }
    }
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="cocom-jobs.csv"');
  res.send(csvRows(rows));
});

app.get('/api/export/members', auth, requireAdmin, (req, res) => {
  const rows = [['Tên', 'SĐT', 'Vai trò', 'Trạng thái', 'Công việc', 'Thiết bị', 'Len', 'Tài khoản ngân hàng', 'Ngày đăng ký']];
  for (const u of db.users.filter(u => u.role === 'member')) {
    rows.push([u.name, u.phone, u.role, u.status, (u.work || []).join(', '), u.gear || '', u.lens || '', u.bank || '', (u.createdAt || '').slice(0, 10)]);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="cocom-members.csv"');
  res.send(csvRows(rows));
});

// ---------- Stats ----------
function feeSum2(jobs, jobPred, crewPred) {
  let s = 0;
  for (const j of jobs) {
    if (!jobPred(j)) continue;
    for (const c of (j.crew || [])) {
      if (crewPred(c)) s += (c.fee || 0);
    }
  }
  return s;
}

app.get('/api/stats', auth, (req, res) => {
  let myJobs = db.jobs;
  if (req.user.role !== 'admin') myJobs = db.jobs.filter(j => (j.crew || []).some(c => c.userId === req.user.id));
  const jobsDone = myJobs.filter(j => j.status === 'done' || j.status === 'awaiting_payment');
  res.json({
    todo: myJobs.filter(j => j.status === 'todo').length,
    doing: myJobs.filter(j => j.status === 'doing').length,
    done: myJobs.filter(j => j.status === 'done').length,
    awaiting: myJobs.filter(j => j.status === 'awaiting_payment').length,
    pendingUsers: db.users.filter(u => u.status === 'pending' && u.role === 'member').length,
    received: feeSum2(jobsDone, () => true, c => c.paid),
    unpaid: feeSum2(jobsDone, () => true, c => !c.paid)
  });
});

// ---------- Static / PWA ----------
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

loadDb().then(() => {
  app.listen(PORT, () => console.log(`COCOM Job Manager running on http://localhost:${PORT}`));
});
