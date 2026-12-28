/* NTV Job Manager - frontend app */
const API = {
  token: localStorage.getItem('token') || null,
  user: null,
  async req(path, opts = {}) {
    const res = await fetch('/api' + path, {
      method: opts.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: 'Bearer ' + this.token } : {})
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/login') { logout(); throw new Error(data.error || 'Phiên hết hạn'); }
    if (!res.ok) throw new Error(data.error || 'Lỗi máy chủ');
    return data;
  }
};

const state = { tab: 'jobs', filter: 'all', jobs: [], users: [], stats: null, search: '' };
const $ = sel => document.querySelector(sel);
const app = $('#app');

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function money(n) { return (n || 0).toLocaleString('vi-VN') + 'đ'; }
function toast(msg, err) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
const STATUS_LABEL = { todo: 'Chuẩn bị làm', doing: 'Đang làm', done: 'Đã làm', awaiting_payment: 'Chờ thanh toán' };

/* ================= AUTH ================= */
function renderAuth() {
  let mode = 'login';
  function draw() {
    app.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-logo">
        <div class="big">COCOM Job Manager</div>
        <div class="sm">COCOM • Giao và theo dõi công việc</div>
      </div>
      <div class="auth-toggle">
        <button class="pill ${mode === 'login' ? 'active' : ''}" id="btn-login">Đăng nhập</button>
        <button class="pill ${mode === 'register' ? 'active' : ''}" id="btn-register">Đăng ký</button>
      </div>
      ${mode === 'register' ? `
      <label>Họ và tên</label>
      <input id="f-name" placeholder="Nguyễn Văn A" autocomplete="name">
      <label>Công việc (chọn nhiều)</label>
      <div class="chk-group" id="f-work">
        ${['Quay phim','Chụp hình','Dựng video','Edit hình','Flycam'].map(w => `
          <label class="chk"><input type="checkbox" value="${w}"> ${w}</label>`).join('')}
      </div>
      <label>Thiết bị (chọn nhiều)</label>
      <div class="chk-group" id="f-gear">
        ${['Sony a74','Sony a75','Sony fx3','Flycam (DJI/…)','Gimbal','Đèn / Led'].map(g => `
          <label class="chk"><input type="checkbox" value="${g}"> ${g}</label>`).join('')}
      </div>
      <label>Thiết bị khác (nếu có)</label>
      <input id="f-gear-other" placeholder="VD: Sony a7c, Zcam e2...  " autocomplete="off">
      <label>Len đang có</label>
      <input id="f-lens" placeholder="VD: 24-70 f2.8, 35 f1.8, 50 f1.4..." autocomplete="off">` : ''}
      <label>Số điện thoại / Tài khoản</label>
      <input id="f-phone" placeholder="admin hoặc 09xx xxx xxx" inputmode="tel" autocomplete="tel">
      <label>Mật khẩu</label>
      <input id="f-pass" type="password" placeholder="••••••••" autocomplete="current-password">
      <div style="height:16px"></div>
      <button class="btn primary block" id="btn-go">${mode === 'login' ? 'Đăng nhập' : 'Đăng ký chờ duyệt'}</button>
      <p style="color:var(--muted);font-size:12.5px;margin-top:14px;text-align:center">
        ${mode === 'login' ? 'Đăng nhập để xem công việc được giao.' : 'Sau khi đăng ký, quản trị sẽ duyệt tài khoản của bạn.'}
      </p>
    </div>`;
    $('#btn-login').onclick = () => { mode = 'login'; draw(); };
    $('#btn-register').onclick = () => { mode = 'register'; draw(); };
    $('#btn-go').onclick = async () => {
      const name = $('#f-name').value.trim();
      const phone = $('#f-phone').value.trim();
      const pass = $('#f-pass').value;
      try {
        if (mode === 'login') {
          const r = await API.req('/login', { method: 'POST', body: { phone, password: pass } });
          API.token = r.token; localStorage.setItem('token', r.token); API.user = r.user;
          await boot();
        } else {
          if (!name || !phone || !pass) { toast('Nhập đủ thông tin', true); return; }
          const work = Array.from(document.querySelectorAll('#f-work input:checked')).map(i => i.value);
          const gearChecked = Array.from(document.querySelectorAll('#f-gear input:checked')).map(i => i.value);
          const gearOther = (document.querySelector('#f-gear-other')?.value || '').trim();
          const gear = [...gearChecked, gearOther].filter(Boolean).join(', ');
          const lens = (document.querySelector('#f-lens')?.value || '').trim();
          const r = await API.req('/register', { method: 'POST', body: { name, phone, password: pass, work, gear, lens } });
          toast(r.message);
          mode = 'login'; draw();
        }
      } catch (e) { toast(e.message, true); }
    };
  }
  draw();
}

function logout() {
  API.token = null; API.user = null;
  localStorage.removeItem('token');
  renderAuth();
}

/* ================= MAIN SHELL ================= */
async function boot() {
  try {
    const [me, stats] = await Promise.all([API.req('/me'), API.req('/stats')]);
    API.user = me.user;
    state.stats = stats;
    renderMain();
    await Promise.all([loadJobs(), loadUsers()]);
  } catch (e) { if (API.token) { toast(e.message, true); } }
}

async function loadJobs() {
  const r = await API.req('/jobs');
  state.jobs = Array.isArray(r) ? r : (r.jobs || []);
  renderJobs();
}
async function loadUsers() {
  if (API.user.role !== 'admin') return;
  const r = await API.req('/users');
  state.users = Array.isArray(r) ? r : (r.users || []);
  renderMembers();
}

function renderMain() {
  const isAdmin = API.user.role === 'admin';
  app.innerHTML = `
    <div class="topbar">
      <div>
        <h1>COCOM Job Manager</h1>
        <div class="sub">COCOM</div>
      </div>
      <div class="spacer"></div>
      <button class="btn" id="btn-me">${esc(API.user.name)} ${isAdmin ? '👑' : ''}</button>
    </div>
    <div id="stats-bar"></div>
    <div class="pills" id="filter-pills"></div>
    <div id="view"></div>
    <button class="fab ${isAdmin ? 'show' : ''}" id="fab">+</button>
    <nav class="bottom-nav">
      <button data-nav="jobs" class="active"><span class="ico">📋</span>Công việc</button>
      ${isAdmin ? '<button data-nav="members"><span class="ico">👥</span>Thành viên</button>' : ''}
      <button data-nav="mine"><span class="ico">👤</span>Cá nhân</button>
    </nav>`;
  $('#btn-me').onclick = () => { state.tab = 'mine'; renderTab(); };
  $('#fab').onclick = () => showJobModal(null);
  document.querySelectorAll('.bottom-nav button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('.bottom-nav button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      state.tab = b.dataset.nav;
      renderTab();
    };
  });
  renderStats();
  renderTab();
}

function renderStats() {
  const s = state.stats; if (!s) return;
  const isAdmin = API.user.role === 'admin';
  $('#stats-bar').innerHTML = `
    <div class="stats-row">
      <div class="stat"><div class="num">${s.todo}</div><div class="lbl">Chuẩn bị làm</div><div class="hint">Job sắp triển khai</div></div>
      <div class="stat c-orange"><div class="num">${s.doing}</div><div class="lbl">Đang thực hiện</div><div class="hint">Job đang chép file / dựng</div></div>
      <div class="stat c-green"><div class="num">${s.done}</div><div class="lbl">Đã final</div><div class="hint">Tổng job được giao</div></div>
      <div class="stat c-blue"><div class="num">${money(s.totalPayout)}</div><div class="lbl">Chờ thanh toán</div><div class="hint">Số tiền còn lại</div></div>
    </div>`;
}

function renderTab() {
  if (state.tab === 'jobs') { renderFilters(); renderJobs(); $('#fab').classList.toggle('show', API.user.role === 'admin'); }
  else if (state.tab === 'members') { renderFilters(false); $('#view').innerHTML = '<div class="empty">Đang tải...</div>'; renderMembers(); $('#fab').classList.remove('show'); }
  else { renderFilters(false); $('#view').innerHTML = '<div class="empty">Đang tải...</div>'; renderMeTab(); $('#fab').classList.remove('show'); }
}

function renderFilters(show = true) {
  const el = $('#filter-pills');
  if (!show) { el.innerHTML = ''; return; }
  const filters = [
    ['all', 'Tất cả'],
    ['todo', '🔔 Chuẩn bị làm'],
    ['doing', '⚡ Đang làm'],
    ['done', '✅ Đã làm'],
    ['awaiting_payment', '💰 Chờ thanh toán']
  ];
  el.innerHTML = filters.map(([k, l]) => `<button class="pill ${state.filter === k ? 'active' : ''}" data-f="${k}">${l}</button>`).join('');
  el.querySelectorAll('.pill').forEach(p => p.onclick = () => { state.filter = p.dataset.f; renderTab(); });
}

/* ================= JOBS ================= */
function renderJobs() {
  let list = state.jobs;
  if (state.filter !== 'all') list = list.filter(j => j.status === state.filter);
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter(j => (j.title || '').toLowerCase().includes(q) || (j.assigneeName || '').toLowerCase().includes(q));
  }
  const isAdmin = API.user.role === 'admin';
  $('#view').innerHTML = `
    <div class="job-list">
      ${list.length === 0 ? '<div class="empty">Không có công việc nào trong mục này.</div>' : ''}
      ${list.map(j => `
        <div class="job-card" data-id="${j.id}">
          <div class="title">${esc(j.title)}</div>
          <div class="meta">${j.description ? esc(j.description) + '<br>' : ''}👤 ${j.assigneeName ? esc(j.assigneeName) : 'Chưa giao'} ${j.dueDate ? '• 📅 ' + esc(j.dueDate) : ''}</div>
          <div class="row2">
            <span class="badge ${j.status}">${STATUS_LABEL[j.status] || j.status}</span>
            ${j.budget ? `<span class="badge money">${money(j.budget)}</span>` : ''}
          </div>
        </div>`).join('')}
    </div>`;
  $('#view').querySelectorAll('.job-card').forEach(c => {
    c.onclick = () => showJobDetail(state.jobs.find(j => j.id === Number(c.dataset.id)));
  });
}

/* Member (and admin) tap a job: quick status update */
function showJobDetail(job) {
  if (!job) return;
  const isMine = API.user.role === 'admin' || job.assigneeId === API.user.id;
  if (!isMine) return toast('Bạn không được giao job này', true);
  if (API.user.role === 'admin') return showJobModal(job); // admin sửa toàn bộ

  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal">
      <h3>${esc(job.title)}</h3>
      ${job.description ? `<p style="color:var(--muted);font-size:13.5px;margin:6px 0;white-space:pre-wrap">${esc(job.description)}</p>` : ''}
      <div class="row2" style="display:flex;gap:8px;margin:10px 0;flex-wrap:wrap">
        <span class="badge ${job.status}">${STATUS_LABEL[job.status]}</span>
        ${job.budget ? `<span class="badge money">${money(job.budget)}</span>` : ''}
        ${job.dueDate ? `<span class="badge">📅 ${esc(job.dueDate)}</span>` : ''}
      </div>
      <label>Cập nhật trạng thái</label>
      <select id="d-status">
        ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${job.status === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
      <div style="height:14px"></div>
      <button class="btn primary block" id="d-save">Lưu trạng thái</button>
      <div style="height:8px"></div>
      <button class="btn block" id="d-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#d-close').onclick = () => back.remove();
  back.querySelector('#d-save').onclick = async () => {
    try {
      await API.req(`/jobs/${job.id}/status`, { method: 'POST', body: { status: back.querySelector('#d-status').value } });
      back.remove();
      await Promise.all([loadJobs(), loadStats()]);
      toast('Đã cập nhật');
    } catch (e) { toast(e.message, true); }
  };
}

function showJobModal(job) {
  if (API.user.role !== 'admin') return toast('Chỉ quản trị được tạo/sửa job', true);
  const users = state.users.filter(u => u.status === 'approved');
  const isNew = !job;
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal">
      <h3>${isNew ? 'Tạo job mới' : 'Sửa job'}</h3>
      <label>Tên công việc</label>
      <input id="m-title" value="${esc(job?.title || '')}" placeholder="VD: Dựng video recap dự án X">
      <label>Mô tả / link file</label>
      <textarea id="m-desc" rows="3" placeholder="Link footage, yêu cầu...">${esc(job?.description || '')}</textarea>
      <label>Giao cho</label>
      <select id="m-assignee">
        <option value="">— Chưa giao —</option>
        ${users.map(u => `<option value="${u.id}" ${job?.assigneeId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
      </select>
      <label>Hạn chót</label>
      <input id="m-due" type="date" value="${esc(job?.dueDate || '')}">
      <label>Ngân sách (đ)</label>
      <input id="m-budget" type="number" inputmode="numeric" value="${job?.budget || ''}" placeholder="0">
      <label>Trạng thái</label>
      <select id="m-status">
        ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${job?.status === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
      <div style="height:14px"></div>
      <button class="btn primary block" id="m-save">${isNew ? 'Tạo job' : 'Lưu thay đổi'}</button>
      <div style="height:8px"></div>
      ${!isNew ? '<button class="btn danger block" id="m-del">Xóa job</button><div style="height:8px"></div>' : ''}
      <button class="btn block" id="m-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#m-close').onclick = () => back.remove();
  back.querySelector('#m-save').onclick = async () => {
    const body = {
      title: back.querySelector('#m-title').value.trim(),
      description: back.querySelector('#m-desc').value.trim(),
      assigneeId: back.querySelector('#m-assignee').value || null,
      dueDate: back.querySelector('#m-due').value || null,
      budget: Number(back.querySelector('#m-budget').value) || 0,
      status: back.querySelector('#m-status').value
    };
    if (!body.title) return toast('Nhập tên công việc', true);
    try {
      if (isNew) await API.req('/jobs', { method: 'POST', body });
      else {
        await API.req(`/jobs/${job.id}/assign`, { method: 'POST', body: { assigneeId: body.assigneeId } });
        await API.req(`/jobs/${job.id}/status`, { method: 'POST', body: { status: body.status } });
        // NOTE: title/desc/due/budget updates handled below via /jobs/:id/edit
        await API.req(`/jobs/${job.id}/edit`, { method: 'POST', body: { title: body.title, description: body.description, dueDate: body.dueDate, budget: body.budget } });
      }
      back.remove();
      await Promise.all([loadJobs(), loadStats()]);
      toast(isNew ? 'Đã tạo job' : 'Đã lưu');
    } catch (e) { toast(e.message, true); }
  };
  if (!isNew) back.querySelector('#m-del').onclick = async () => {
    try { await API.req(`/jobs/${job.id}/delete`, { method: 'POST' }); back.remove(); await Promise.all([loadJobs(), loadStats()]); toast('Đã xóa job'); }
    catch (e) { toast(e.message, true); }
  };
}

async function loadStats() {
  state.stats = await API.req('/stats');
  renderStats();
}

/* ================= MEMBERS (admin) ================= */
function renderMembers() {
  if (state.tab !== 'members') return;
  if (API.user.role !== 'admin') return;
  const u = state.users || [];
  const pending = u.filter(x => x.status === 'pending');
  const rest = u.filter(x => x.status !== 'pending');
  $('#view').innerHTML = `
    ${pending.length ? `<div class="section-title">Chờ duyệt (${pending.length})</div>${pending.map(x => memberRow(x, true)).join('')}` : ''}
    <div class="section-title">Thành viên (${rest.length})</div>
    ${rest.map(x => memberRow(x, false)).join('')}`;
}
function memberRow(u, isPending) {
  const initial = u.name.charAt(0).toUpperCase();
  const tags = [
    (u.work || []).map(w => `💼 ${esc(w)}`),
    u.gear ? u.gear.split(',').map(g => `📷 ${esc(g.trim())}`) : [],
    u.lens ? [`🔭 ${esc(u.lens)}`] : []
  ].flat().filter(Boolean);
  return `
  <div style="padding:0 16px">
    <div class="member-row">
      <div class="avatar">${initial}</div>
      <div style="flex:1">
        <div style="font-weight:600">${esc(u.name)}</div>
        <div style="font-size:12px;color:var(--muted)">${esc(u.phone)} • ${u.status === 'pending' ? 'Chờ duyệt' : u.status === 'rejected' ? 'Bị từ chối' : u.role === 'admin' ? 'Quản trị' : 'Thành viên'}</div>
        ${tags.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">${tags.map(t => `<span class="badge" style="font-size:10px">${t}</span>`).join('')}</div>` : ''}
      </div>
      <button class="pill mini" data-act="approve" data-id="${u.id}" style="display:${isPending ? '' : 'none'}">✓ Duyệt</button>
      <button class="pill mini" data-act="reject" data-id="${u.id}" style="display:${isPending ? '' : 'none'}">✕ Từ chối</button>
    </div>
  </div>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'approve' || b.dataset.act === 'reject') {
    try {
      await API.req(`/users/${b.dataset.id}/${b.dataset.act}`, { method: 'POST' });
      toast(b.dataset.act === 'approve' ? 'Đã duyệt' : 'Đã từ chối');
      await loadUsers();
    } catch (err) { toast(err.message, true); }
  }
});

/* ================= ME TAB ================= */
function renderMeTab() {
  const u = API.user;
  $('#view').innerHTML = `
    <div style="padding:16px">
      <div class="member-row">
        <div class="avatar">${esc(u.name.charAt(0).toUpperCase())}</div>
        <div style="flex:1">
          <div style="font-weight:600">${esc(u.name)}</div>
          <div style="font-size:12px;color:var(--muted)">${esc(u.phone)} • ${u.role === 'admin' ? 'Quản trị' : 'Thành viên'}</div>
        </div>
      </div>
      <button class="btn block" id="btn-logout" style="margin-top:16px;border-color:var(--red);color:var(--red)">Đăng xuất</button>
      <div style="height:10px"></div>
      <button class="btn block" id="btn-changepw">Đổi mật khẩu</button>
      <p style="color:var(--muted);font-size:12px;margin-top:16px;text-align:center">COCOM Job Manager • v1.0<br>Cài app: mở link trên Safari/Chrome → Chia sẻ → Thêm vào Màn hình chính</p>
    </div>`;
  $('#btn-logout').onclick = logout;
  $('#btn-changepw').onclick = () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <div class="modal">
        <h3>Đổi thông tin</h3>
        <label>Tên hiển thị</label>
        <input id="p-name" value="${esc(u.name)}">
        <label>Mật khẩu hiện tại</label>
        <input id="p-old" type="password" placeholder="Nhập mật khẩu hiện tại">
        <label>Mật khẩu mới (để trống nếu không đổi)</label>
        <input id="p-new" type="password" placeholder="Tối thiểu 4 ký tự">
        <div style="height:14px"></div>
        <button class="btn primary block" id="p-save">Lưu</button>
        <div style="height:8px"></div>
        <button class="btn block" id="p-close">Đóng</button>
      </div>`;
    document.body.appendChild(back);
    back.querySelector('#p-close').onclick = () => back.remove();
    back.querySelector('#p-save').onclick = async () => {
      const newName = back.querySelector('#p-name').value.trim();
      const oldPw = back.querySelector('#p-old').value;
      const newPw = back.querySelector('#p-new').value;
      try {
        if (newName && newName !== u.name) {
          const r = await API.req('/me/profile', { method: 'POST', body: { name: newName } });
          API.user = r.user;
        }
        if (newPw) {
          if (!oldPw) { toast('Nhập mật khẩu hiện tại để đổi', true); return; }
          await API.req('/me/password', { method: 'POST', body: { oldPassword: oldPw, newPassword: newPw } });
        }
        back.remove();
        renderMain();
        toast('Đã lưu');
      } catch (e) { toast(e.message, true); }
    };
  };
}

/* ================= STARTUP ================= */
(async () => {
  if (API.token) {
    try {
      API.user = (await API.req('/me')).user;
      await boot();
    } catch (e) { renderAuth(); }
  } else renderAuth();
})();
