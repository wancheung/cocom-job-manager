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
/* Ngày luôn dd/mm/yyyy bất kể ngôn ngữ trình duyệt */
function dateVN(d) {
  if (!d) return '';
  const [y, m, day] = String(d).split('-');
  if (!y || !m || !day) return d;
  return `${day}/${m}/${y}`;
}
function toast(msg, err) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
const STATUS_LABEL = { todo: 'Chuẩn bị làm', doing: 'Đang làm', done: 'Đã làm', awaiting_payment: 'Chờ thanh toán' };

/* Render a password input with eye toggle (show/hide) */
function pwField(id, placeholder, autocomplete) {
  return `
  <div class="pw-wrap">
    <input id="${id}" type="password" placeholder="${placeholder}" autocomplete="${autocomplete}">
    <button type="button" class="pw-eye" data-eye="${id}" tabindex="-1">👁</button>
  </div>`;
}
function bindPwEyes(root) {
  root.querySelectorAll('.pw-eye').forEach(btn => {
    btn.onclick = () => {
      const input = document.getElementById(btn.dataset.eye);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? '🙈' : '👁';
    };
  });
}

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
      <input id="f-lens" placeholder="VD: 24-70 f2.8, 35 f1.8, 50 f1.4..." autocomplete="off">
      <label>Tài khoản ngân hàng (để nhận thanh toán cát-xé)</label>
      <input id="f-bank" placeholder="VD: MB Bank - 0901234567 - NGUYEN MINH TUAN" autocomplete="off">` : ''}
      <label>Số điện thoại / Tài khoản</label>
      <input id="f-phone" placeholder="admin hoặc 09xx xxx xxx" inputmode="tel" autocomplete="tel">
      <label>Mật khẩu</label>
      ${pwField('f-pass', '••••••••', 'current-password')}
      <div style="height:16px"></div>
      <button class="btn primary block" id="btn-go">${mode === 'login' ? 'Đăng nhập' : 'Đăng ký chờ duyệt'}</button>
      <p style="color:var(--muted);font-size:12.5px;margin-top:14px;text-align:center">
        ${mode === 'login' ? 'Đăng nhập để xem công việc được giao.' : 'Sau khi đăng ký, quản trị sẽ duyệt tài khoản của bạn.'}
      </p>
    </div>`;
    $('#btn-login').onclick = () => { mode = 'login'; draw(); };
    $('#btn-register').onclick = () => { mode = 'register'; draw(); };
    bindPwEyes(app);
    $('#btn-go').onclick = async () => {
      const name = document.querySelector('#f-name') ? document.querySelector('#f-name').value.trim() : '';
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
          const bank = (document.querySelector('#f-bank')?.value || '').trim();
          const r = await API.req('/register', { method: 'POST', body: { name, phone, password: pass, work, gear, lens, bank } });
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
      <button class="btn" id="btn-notif" title="Thông báo">🔔</button>
      <button class="btn" id="btn-me">${esc(API.user.name)} ${isAdmin ? '👑' : ''}</button>
    </div>
    <div id="stats-bar"></div>
    <div class="pills" id="filter-pills"></div>
    ${isAdmin ? `
    <div class="admin-actions" id="admin-actions">
      <button class="btn" id="btn-csv">📄 CSV</button>
      <button class="btn" id="btn-cal">📅 Google Lịch</button>
      <button class="btn" id="btn-import">📥 Nhập file</button>
      <input type="file" id="file-import" accept=".csv" style="display:none">
    </div>` : ''}
    <div id="view"></div>
    <button class="fab" id="fab">+</button>
    <nav class="bottom-nav">
      <button data-nav="jobs" class="active"><span class="ico">📋</span>Công việc</button>
      ${isAdmin ? '<button data-nav="members"><span class="ico">👥</span>Thành viên</button>' : ''}
      ${isAdmin ? '<button data-nav="report"><span class="ico">📊</span>Thống kê</button>' : ''}
      <button data-nav="mine"><span class="ico">👤</span>Cá nhân</button>
    </nav>`;
  $('#btn-me').onclick = () => { state.tab = 'mine'; renderTab(); };
  $('#btn-notif').onclick = toggleNotifications;
  $('#fab').onclick = () => showJobModal(null);
  if (isAdmin) {
    $('#btn-csv').onclick = async () => {
      const token = API.token;
      const blob1 = await fetch('/api/export/jobs', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.blob());
      const a1 = document.createElement('a'); a1.href = URL.createObjectURL(blob1); a1.download = 'cocom-jobs.csv'; a1.click();
      const blob2 = await fetch('/api/export/members', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.blob());
      const a2 = document.createElement('a'); a2.href = URL.createObjectURL(blob2); a2.download = 'cocom-members.csv'; a2.click();
      toast('Đã tải 2 file CSV: công việc + thành viên');
    };
    $('#btn-cal').onclick = () => window.open('https://calendar.google.com/calendar/r', '_blank');
    $('#btn-import').onclick = () => $('#file-import').click();
    $('#file-import').onchange = importJobsCsv;
  }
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
  if (state.tab === 'jobs') { renderFilters(); renderJobs(); $('#fab').classList.add('show'); }
  else if (state.tab === 'members') { renderFilters(false); $('#view').innerHTML = '<div class="empty">Đang tải...</div>'; renderMembers(); $('#fab').classList.remove('show'); }
  else if (state.tab === 'report') { renderFilters(false); $('#view').innerHTML = '<div class="empty">Đang tải...</div>'; renderReport(); $('#fab').classList.remove('show'); }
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
  el.innerHTML = `
    <div style="display:flex;gap:8px;width:100%;flex-wrap:wrap;align-items:center">
      ${filters.map(([k, l]) => `<button class="pill ${state.filter === k ? 'active' : ''}" data-f="${k}">${l}</button>`).join('')}
      <input id="job-search" placeholder="Tìm mã job, tên, khách hàng..." value="${esc(state.search)}" style="flex:1;min-width:180px;max-width:320px;margin-left:auto">
      <button class="pill" id="btn-install-app">📲 Cài App</button>
    </div>`;
  el.querySelectorAll('[data-f]').forEach(p => p.onclick = () => { state.filter = p.dataset.f; renderTab(); });
  const si = el.querySelector('#job-search');
  si.oninput = () => { state.search = si.value; renderJobs(); };
  el.querySelector('#btn-install-app').onclick = showInstallHelp;
}

function showInstallHelp() {
  const back = document.createElement('div');
  back.className = 'modal-back';
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);
  back.innerHTML = `
    <div class="modal">
      <h3>📲 Cài app lên điện thoại</h3>
      <p style="color:var(--muted);font-size:13.5px;margin:8px 0">Mở link app này bằng trình duyệt trên điện thoại rồi làm theo:</p>
      ${isIOS ? `
      <div class="job-card" style="margin:8px 0">
        <b style="color:var(--green)">iPhone:</b>
        <p style="font-size:13.5px;color:var(--text)">1. Bấm nút Chia sẻ (□ có mũi tên ↑) dưới cùng Safari<br>2. Chọn <b>"Thêm vào Màn hình chính"</b><br>3. Bấm Thêm — icon COCOM hiện trên màn hình</p>
      </div>` : ''}
      ${isAndroid ? `
      <div class="job-card" style="margin:8px 0">
        <b style="color:var(--green)">Android:</b>
        <p style="font-size:13.5px;color:var(--text)">1. Bấm menu ⋮ (3 chấm góc phải Chrome)<br>2. Chọn <b>"Thêm vào Màn hình chính"</b> hoặc "Cài đặt ứng dụng"<br>3. Xác nhận — icon COCOM hiện trên màn hình</p>
      </div>` : ''}
      ${!isIOS && !isAndroid ? `
      <div class="job-card" style="margin:8px 0">
        <p style="font-size:13.5px">Bạn đang dùng máy tính. Gửi link app này cho member qua Zalo/Messenger, họ mở bằng Safari (iPhone) hoặc Chrome (Android) và cài theo hướng dẫn.</p>
      </div>` : ''}
      <div style="height:10px"></div>
      <button class="btn primary block" id="ih-copy">📋 Copy link app</button>
      <div style="height:8px"></div>
      <button class="btn block" id="ih-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#ih-close').onclick = () => back.remove();
  back.querySelector('#ih-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(location.origin); toast('Đã copy link app'); }
    catch (e) { prompt('Copy link này:', location.origin); }
  };
}

/* ================= JOBS ================= */
function myCrewEntry(job) {
  return (job.crew || []).find(c => c.userId === API.user.id);
}

function renderJobs() {
  let list = state.jobs;
  if (state.filter !== 'all') list = list.filter(j => j.status === state.filter);
  if (state.search) {
    const q = state.search.toLowerCase();
    list = list.filter(j => (j.title || '').toLowerCase().includes(q) || (j.customer || '').toLowerCase().includes(q) || (j.code || '').toLowerCase().includes(q));
  }
  list = [...list].sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31') || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const isAdmin = API.user.role === 'admin';
  $('#view').innerHTML = `
    <div class="job-list">
      ${list.length === 0 ? '<div class="empty">Không có công việc nào trong mục này.</div>' : ''}
      ${list.map(j => {
        const mine = myCrewEntry(j);
        const crewCount = (j.crew || []).length;
        const COPY_LABEL = { not_copied: 'Chưa chép', copying: 'Đang chép', copied: 'Đã chép' };
        const EDIT_LABEL = { not_edited: 'Chưa dựng', editing: 'Đang dựng', edited: 'Đã dựng' };
        return `
        <div class="job-card" data-id="${j.id}">
          <div class="row2" style="margin-top:0">
            <span class="badge code">${esc(j.code || '')}</span>
            <span class="badge ${j.status}">${STATUS_LABEL[j.status] || j.status}</span>
            ${j.isFinal ? '<span class="badge done">🏁 Final</span>' : ''}
            ${j.dueDate ? `<span class="badge" style="margin-left:auto;color:var(--gold)">📅 ${dateVN(j.dueDate)}</span>` : ''}
          </div>
          <div class="title" style="margin-top:8px">${esc(j.title)}</div>
          <div class="meta">${j.customer ? 'Khách: <b>' + esc(j.customer) + '</b> • ' : ''}${j.myRole ? 'Vai trò: <b>' + esc(j.myRole) + '</b>' : ''}${j.shootDate ? ' • 🎬 ' + dateVN(j.shootDate) : ''}</div>
          ${mine ? `
          <div class="progress-row">
            <div class="prog"><span class="dot ${mine.copyDone ? 'ok' : ''}"></span>Chép/Tải file: <b>${mine.copyDone ? 'Xong' : 'Chưa'}</b></div>
            <div class="prog"><span class="dot ${mine.editDone ? 'ok' : ''}"></span>Dựng: <b>${mine.editDone ? 'Xong' : 'Chưa'}</b></div>
            ${isAdmin ? `<div class="prog"><span class="dot ${mine.paid ? 'ok' : ''}"></span>Đã trả: <b>${mine.paid ? 'Rồi' : 'Chưa'}</b></div>` : `<div class="prog">💰 Cát-xé: <b>${money(mine.fee)}</b></div>`}
          </div>` : ''}
          ${(j.crew || []).length && (j.copyStatus && j.copyStatus !== 'not_copied' || j.editStatus && j.editStatus !== 'not_edited') ? `
          <div class="meta" style="margin-top:6px">📁 ${COPY_LABEL[j.copyStatus] || ''} ${j.version ? '• v' + j.version : ''} ${EDIT_LABEL[j.editStatus] || ''} ${j.editStatus === 'editing' || j.editStatus === 'edited' ? '' : ''}</div>` : ''}
          ${crewCount ? `<div class="meta" style="margin-top:6px">👥 Ekip: ${(j.crew || []).slice(0, 3).map(c => esc(c.name)).join(', ')}${crewCount > 3 ? ' +' + (crewCount - 3) : ''}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  $('#view').querySelectorAll('.job-card').forEach(c => {
    c.onclick = () => showJobDetail(state.jobs.find(j => j.id === Number(c.dataset.id)));
  });
}

/* Job detail: member sees own progress; admin sees full editor */
function showJobDetail(job) {
  if (!job) return;
  const isAdmin = API.user.role === 'admin';
  const mine = myCrewEntry(job);
  if (!isAdmin && !mine) return toast('Bạn không có trong ekip job này', true);
  if (isAdmin) return showJobModal(job);

  const back = document.createElement('div');
  back.className = 'modal-back';
  const others = (job.crew || []).filter(c => c.userId !== API.user.id);
  back.innerHTML = `
    <div class="modal">
      <div class="row2" style="margin:0 0 6px">
        <span class="badge code">${esc(job.code || '')}</span>
        <span class="badge ${job.status}">${STATUS_LABEL[job.status]}</span>
        ${job.isFinal ? '<span class="badge done">🏁 Final</span>' : ''}
      </div>
      <h3>${esc(job.title)}</h3>
      ${job.customer ? `<p style="color:var(--muted);font-size:13px">Khách: <b style="color:var(--text)">${esc(job.customer)}</b></p>` : ''}
      ${job.description ? `<p style="color:var(--muted);font-size:13.5px;margin:6px 0;white-space:pre-wrap">${esc(job.description)}</p>` : ''}
      <div class="row2" style="display:flex;gap:8px;margin:10px 0;flex-wrap:wrap">
        ${job.shootDate ? `<span class="badge">🎬 Quay: ${dateVN(job.shootDate)}</span>` : ''}
        ${job.dueDate ? `<span class="badge">📅 Hạn: ${dateVN(job.dueDate)}</span>` : ''}
        <span class="badge money">💰 Cát-xé của bạn: ${money(mine.fee)}</span>
        <span class="badge">${mine.paid ? '✅ Đã thanh toán' : '⏳ Chưa thanh toán'}</span>
      </div>

      <label>Đường dẫn & file</label>
      <div class="progress-row" style="flex-direction:column;align-items:stretch;gap:6px">
        <div class="prog">📁 Chép/Tải: <b>${job.copyStatus === 'copied' ? 'Đã xong' : job.copyStatus === 'copying' ? 'Đang chép' : 'Chưa chép'}</b></div>
        ${job.driveLink ? `<div class="prog" style="word-break:break-all">🔗 <a href="${esc(job.driveLink)}" target="_blank" style="color:var(--blue)">${esc(job.driveLink).slice(0, 60)}${job.driveLink.length > 60 ? '…' : ''}</a></div>` : ''}
        ${job.driveNote ? `<div class="prog">📝 ${esc(job.driveNote)}</div>` : ''}
        <div class="prog">🎬 Dựng: <b>${job.editStatus === 'edited' ? 'Đã xong' : job.editStatus === 'editing' ? 'Đang dựng (v' + (job.version || 0) + ')' : 'Chưa dựng'}</b> ${job.isFinal ? '<span style="color:var(--green)">🏁 FINAL</span>' : ''}</div>
        ${job.finalLink ? `<div class="prog" style="word-break:break-all">🏁 <a href="${esc(job.finalLink)}" target="_blank" style="color:var(--green)">Link Final</a></div>` : ''}
      </div>

      <label>Tiến độ của bạn</label>
      <div class="chk-group">
        <label class="chk"><input type="checkbox" id="d-copy" ${mine.copyDone ? 'checked' : ''}> Chép / Tải file</label>
        <label class="chk"><input type="checkbox" id="d-edit" ${mine.editDone ? 'checked' : ''}> Dựng phim</label>
      </div>

      <label>Trạng thái job</label>
      <select id="d-status">
        ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${job.status === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>

      ${others.length ? `<label>Ekip làm chung (${others.length})</label>
      ${others.map(c => `
        <div class="member-row" style="padding:8px 10px;margin-bottom:6px">
          <div class="avatar" style="width:30px;height:30px;font-size:13px">${esc(c.name.charAt(0))}</div>
          <div style="flex:1">
            <div style="font-weight:600;font-size:13.5px">${esc(c.name)}</div>
            <div style="font-size:11.5px;color:var(--muted)">${c.role ? esc(c.role) + ' • ' : ''}${esc(c.phone)}</div>
          </div>
        </div>`).join('')}` : ''}

      <div style="height:14px"></div>
      <button class="btn primary block" id="d-save">Cập nhật tiến độ</button>
      <div style="height:8px"></div>
      <button class="btn green block" id="d-cal">📅 + Thêm vào Lịch</button>
      <div style="height:8px"></div>
      <button class="btn block" id="d-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#d-close').onclick = () => back.remove();
  back.querySelector('#d-save').onclick = async () => {
    try {
      await API.req(`/jobs/${job.id}/progress`, { method: 'POST', body: {
        copyDone: back.querySelector('#d-copy').checked,
        editDone: back.querySelector('#d-edit').checked,
        status: back.querySelector('#d-status').value
      }});
      back.remove();
      await Promise.all([loadJobs(), loadStats()]);
      toast('Đã cập nhật tiến độ');
    } catch (e) { toast(e.message, true); }
  };
  back.querySelector('#d-cal').onclick = () => addToCalendar(job);
}

/* Add to Google Calendar / ICS */
function addToCalendar(job) {
  const d = job.dueDate || new Date().toISOString().slice(0, 10);
  const start = d.replace(/-/g, '');
  const end = d.replace(/-/g, '');
  const gcal = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('[COCOM] ' + job.title)}&dates=${start}/${end}&details=${encodeURIComponent((job.customer ? 'Khách: ' + job.customer + '\n' : '') + (job.description || ''))}`;
  window.open(gcal, '_blank');
}

function showJobModal(job) {
  const isNew = !job;
  // Member có thể tạo job mới (tự đưa mình vào ekip); chỉ admin được sửa job có sẵn
  if (!isNew && API.user.role !== 'admin') return toast('Chỉ quản trị được sửa job', true);
  const users = state.users.filter(u => u.status === 'approved');
  const crew = job ? (job.crew || []) : [];
  let crewRows = crew.map(c => ({ userId: c.userId, role: c.role || '', fee: c.fee || 0 }));
  let crewFilter = '';
  function filteredUsers() {
    if (!crewFilter) return users;
    const q = crewFilter.toLowerCase();
    return users.filter(u =>
      u.name.toLowerCase().includes(q) ||
      (u.work || []).some(w => w.toLowerCase().includes(q)) ||
      (u.gear || '').toLowerCase().includes(q)
    );
  }
  function userOptionHtml(selectedId) {
    return filteredUsers().map(u => {
      const tags = [(u.work || []).join('/'), u.gear].filter(Boolean).join(' • ');
      return `<option value="${u.id}" ${selectedId === u.id ? 'selected' : ''}>${esc(u.name)}${tags ? ' — ' + esc(tags) : ''}</option>`;
    }).join('');
  }
  function crewTableHtml() {
    return crewRows.map((r, i) => `
      <div class="crew-row" data-i="${i}">
        <select class="cr-user">
          <option value="">— Người —</option>
          ${userOptionHtml(r.userId)}
        </select>
        <input class="cr-role" placeholder="Vai trò" value="${esc(r.role)}">
        <input class="cr-fee" type="text" inputmode="numeric" placeholder="Cát-xé" value="${r.fee ? r.fee.toLocaleString('vi-VN') : ''}">
        <button class="cr-del" title="Xóa">✕</button>
      </div>`).join('');
  }
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal">
      <h3>${isNew ? '➕ Tạo Job mới' : 'Sửa job'}</h3>
      ${isNew ? '<p style="color:var(--muted);font-size:12.5px;margin:2px 0 8px">Job mới sẽ gửi thông báo đến quản lý để cập nhật, chỉ phí & theo dõi.</p>' : ''}
      <div class="form-section">1. THÔNG TIN CÔNG VIỆC</div>
      <div class="form-grid">
        <div><label>Tên công việc / Dự án *</label>
          <input id="m-title" value="${esc(job?.title || '')}" placeholder="VD: Dựng Highlight sự kiện công ty X..."></div>
        <div><label>Tên khách hàng</label>
          <input id="m-customer" value="${esc(job?.customer || '')}" placeholder="Tên khách / Nhãn hàng"></div>
      </div>
      <label>Nội dung chi tiết công việc</label>
      <textarea id="m-desc" rows="3" placeholder="Mô tả hạng mục, yêu cầu dựng, thởi lượng...">${esc(job?.description || '')}</textarea>
      <div class="form-grid">
        <div><label>Vai trò của bạn</label>
          <input id="m-myrole" list="role-list" value="${esc(job?.myRole || '')}" placeholder="VD: Flycam, Dựng phim...">
          <datalist id="role-list">
            <option>Quay phim</option><option>Chụp hình</option><option>Dựng video</option><option>Edit hình</option><option>Flycam</option><option>Lighting</option><option>Studio</option>
          </datalist></div>
        <div><label>Trạng thái Job</label>
          <select id="m-status">
            ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${job?.status === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select></div>
        <div><label>Ngày quay / nhận</label>
          <input id="m-shoot" type="date" lang="vi-VN" value="${esc(job?.shootDate || '')}"></div>
        <div><label>Deadline giao phim</label>
          <input id="m-due" type="date" lang="vi-VN" value="${esc(job?.dueDate || '')}"></div>
      </div>
      ${API.user.role === 'admin' ? `
      <label>Ekip làm chung (người + vai trò + cát-xé)</label>
      <input id="m-crew-filter" placeholder="🔍 Lọc: tên, công việc (VD: quay), thiết bị (VD: sony)..." autocomplete="off">
      <div id="m-crew">${crewTableHtml()}</div>
      <button class="btn block" id="m-add-crew" style="margin-top:6px">+ Thêm người vào ekip</button>` : ''}
      ${!isNew && (job.crew || []).some(c => c.fee > 0) ? `
      <label>💰 Thanh toán cát-xé (đã trả: ${(job.crew || []).filter(c => c.paid).length}/${(job.crew || []).length}) — số tiền bên dưới là cát-xé chờ thanh toán, chỉ ghi ✅ sau khi bạn đã chuyển</label>
      <div id="m-pay">
        ${(job.crew || []).map(c => {
          const cu = users.find(u => u.id === c.userId) || { name: '(đã xóa)', bank: '' };
          const parsed = parseBank(cu.bank);
          return `
          <div class="pay-row ${c.paid ? 'paid' : ''}" data-uid="${c.userId}">
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;font-size:13.5px">${esc(cu.name)} ${c.paid ? '✅ Đã chuyển' : '⏳ Chưa trả'}</div>
              <div style="font-size:11.5px;color:var(--muted)">${c.role ? esc(c.role) + ' • ' : ''}<b style="color:var(--gold)">${money(c.fee)}</b></div>
            </div>
            ${parsed ? `<button class="pill mini" data-pay-qr="${c.userId}" data-fee="${c.fee}">📱 QR</button>` : `<span class="badge" style="font-size:10px">Chưa khai bank</span>`}
            ${c.paid
              ? `<button class="pill mini" data-pay-toggle="${c.userId}">↩ Hoàn tác</button>`
              : `<button class="pill mini" data-pay-toggle="${c.userId}" style="color:var(--green)">✅ Xác nhận đã trả</button>`}
          </div>`;
        }).join('')}
      </div>` : ''}
      <div class="form-section">2. TIẾN ĐỘ CHÉP / TẢI FILE & DỰNG PHIM BẢN ĐẦU</div>
      <div class="form-grid">
        <div><label>Tiến độ chép / tải file</label>
          <select id="m-copystatus">
            <option value="not_copied" ${(job?.copyStatus || 'not_copied') === 'not_copied' ? 'selected' : ''}>Chưa chép / tải</option>
            <option value="copying" ${job?.copyStatus === 'copying' ? 'selected' : ''}>Đang chép / tải</option>
            <option value="copied" ${job?.copyStatus === 'copied' ? 'selected' : ''}>Đã chép / tải xong</option>
          </select></div>
        <div><label>Link thư mục gốc (Drive / NAS)</label>
          <input id="m-drive" value="${esc(job?.driveLink || '')}" placeholder="https://drive.google.com/..."></div>
        <div style="grid-column:1/-1"><label>Ghi chú file gốc</label>
          <input id="m-drivenote" value="${esc(job?.driveNote || '')}" placeholder="Dung lượng, vị trí ổ cứng..."></div>
      </div>
      <div class="form-grid">
        <div><label>Trạng thái dựng</label>
          <select id="m-editstatus">
            <option value="not_edited" ${(job?.editStatus || 'not_edited') === 'not_edited' ? 'selected' : ''}>Chưa dựng</option>
            <option value="editing" ${job?.editStatus === 'editing' ? 'selected' : ''}>Đang dựng</option>
            <option value="edited" ${job?.editStatus === 'edited' ? 'selected' : ''}>Đã dựng xong</option>
          </select></div>
        <div><label>Version hiện tại</label>
          <input id="m-version" type="number" min="0" value="${job?.version || 0}"></div>
        <div><label>Đã Final?</label>
          <label class="chk" style="margin:0"><input type="checkbox" id="m-final" ${job?.isFinal ? 'checked' : ''}> Đã Final ✔</label></div>
        <div><label>Link Final (nếu có)</label>
          <input id="m-finallink" value="${esc(job?.finalLink || '')}" placeholder="https://..."></div>
      </div>
      <div style="height:14px"></div>
      <button class="btn primary block" id="m-save">${isNew ? 'Tạo job (gửi thông báo cho ekip)' : 'Lưu thay đổi'}</button>
      <div style="height:8px"></div>
      ${!isNew ? '<button class="btn danger block" id="m-del">Xóa job</button><div style="height:8px"></div>' : ''}
      <button class="btn block" id="m-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  const crewBox = back.querySelector('#m-crew');

  // Payment: QR per member with their exact fee; toggle paid
  back.querySelectorAll('[data-pay-qr]').forEach(btn => {
    btn.onclick = () => {
      const uid = Number(btn.dataset.payQr);
      const fee = Number(btn.dataset.fee) || 0;
      const cu = users.find(u => u.id === uid);
      const parsed = cu && parseBank(cu.bank);
      if (!parsed) return toast('Thành viên chưa khai tài khoản ngân hàng', true);
      showPayQr(cu, parsed, fee, job);
    };
  });
  back.querySelectorAll('[data-pay-toggle]').forEach(btn => {
    btn.onclick = async () => {
      const uid = Number(btn.dataset.payToggle);
      const entry = (job.crew || []).find(c => c.userId === uid);
      if (!entry) return;
      const next = !entry.paid;
      if (next) {
        const cu = users.find(u => u.id === uid) || { name: 'thành viên này' };
        if (!confirm(`Xác nhận ĐÃ CHUYỂN ${money(entry.fee)} cho ${cu.name}?\n\n(Nếu chưa chuyển, hãy bấm 📱 QR để thanh toán trước)`)) return;
      }
      try {
        const r = await API.req(`/jobs/${job.id}/edit`, { method: 'POST', body: { paidMap: { [uid]: next } } });
        entry.paid = next;
        job = r.job; // refresh local copy
        // update UI state
        state.jobs = state.jobs.map(j => j.id === r.job.id ? r.job : j);
        btn.textContent = next ? '↩ Hoàn tác' : '✅ Xác nhận đã trả';
        btn.style.color = next ? '' : 'var(--green)';
        btn.closest('.pay-row').classList.toggle('paid', next);
        btn.closest('.pay-row').querySelector('div div').textContent = `${cu_name(uid)} ${next ? '✅ Đã chuyển' : '⏳ Chưa trả'}`;
        toast(next ? '✅ Đã ghi nhận thanh toán ' + money(entry.fee) : 'Đã hoàn tác về "Chưa trả"');
        loadStats();
      } catch (e) { toast(e.message, true); }
    };
  });
  function cu_name(uid) {
    const u = users.find(x => x.id === uid);
    return u ? u.name : 'thành viên';
  }
  function bindCrewRow(row) {
    row.querySelector('.cr-del').onclick = () => { row.remove(); };
    const feeInput = row.querySelector('.cr-fee');
    // Cho gõ tự do; khi rời ô mới format có dấu chấm (không làm trôi chữ khi gõ)
    feeInput.oninput = () => { feeInput.dataset.dirty = '1'; };
    feeInput.onblur = () => {
      const digits = feeInput.value.replace(/\D/g, '').slice(0, 15);
      feeInput.value = digits ? Number(digits).toLocaleString('vi-VN') : '';
      feeInput.dataset.dirty = '';
    };
    feeInput.onfocus = () => {
      if (feeInput.dataset.dirty === '' ) {
        const digits = feeInput.value.replace(/\D/g, '');
        feeInput.value = digits; // bấm vào lại: hiện số thô để sửa tiếp
      }
    };
  }
  crewBox.querySelectorAll('.crew-row').forEach(bindCrewRow);
  back.querySelector('#m-crew-filter').oninput = e => {
    crewFilter = e.target.value.trim();
    // Rebuild only the <select> options of existing rows, keep values/roles/fees
    crewBox.querySelectorAll('.crew-row').forEach(row => {
      const sel = row.querySelector('.cr-user');
      const cur = sel.value;
      sel.innerHTML = `<option value="">— Người —</option>` + userOptionHtml(Number(cur) || null);
      sel.value = cur; // keep selection even if filtered out
    });
  };
  back.querySelector('#m-add-crew').onclick = () => {
    crewRows.push({ userId: '', role: '', fee: 0 });
    const div = document.createElement('div');
    div.className = 'crew-row';
    div.innerHTML = `
      <select class="cr-user"><option value="">— Người —</option>${userOptionHtml(null)}</select>
      <input class="cr-role" placeholder="Vai trò">
      <input class="cr-fee" type="text" inputmode="numeric" placeholder="Cát-xé">
      <button class="cr-del">✕</button>`;
    crewBox.appendChild(div);
    bindCrewRow(div);
  };
  back.querySelector('#m-close').onclick = () => back.remove();
  back.querySelector('#m-save').onclick = async () => {
    const rows = Array.from(crewBox.querySelectorAll('.crew-row'));
    const crewOut = rows.map(r => ({
      userId: Number(r.querySelector('.cr-user').value) || null,
      role: r.querySelector('.cr-role').value.trim(),
      fee: Number(r.querySelector('.cr-fee').value.replace(/\D/g, '')) || 0
    })).filter(r => r.userId);
    const body = {
      title: back.querySelector('#m-title').value.trim(),
      customer: back.querySelector('#m-customer').value.trim(),
      description: back.querySelector('#m-desc').value.trim(),
      dueDate: back.querySelector('#m-due').value || null,
      myRole: back.querySelector('#m-myrole').value.trim(),
      shootDate: back.querySelector('#m-shoot').value || null,
      copyStatus: back.querySelector('#m-copystatus').value,
      driveLink: back.querySelector('#m-drive').value.trim(),
      driveNote: back.querySelector('#m-drivenote').value.trim(),
      editStatus: back.querySelector('#m-editstatus').value,
      version: Number(back.querySelector('#m-version').value) || 0,
      isFinal: back.querySelector('#m-final').checked,
      finalLink: back.querySelector('#m-finallink').value.trim(),
      crew: crewOut,
      status: back.querySelector('#m-status').value
    };
    if (!body.title) return toast('Nhập tên công việc', true);
    try {
      if (isNew) await API.req('/jobs', { method: 'POST', body });
      else {
        await API.req(`/jobs/${job.id}/edit`, { method: 'POST', body });
        await API.req(`/jobs/${job.id}/status`, { method: 'POST', body: { status: body.status } });
      }
      back.remove();
      await Promise.all([loadJobs(), loadStats()]);
      toast(isNew ? 'Đã tạo job — quản trị sẽ theo dõi' : 'Đã lưu');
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
    <div class="member-row" data-profile="${u.id}" style="cursor:pointer">
      <div class="avatar">${initial}</div>
      <div style="flex:1">
        <div style="font-weight:600">${esc(u.name)}</div>
        <div style="font-size:12px;color:var(--muted)">${esc(u.phone)} • ${u.status === 'pending' ? 'Chờ duyệt' : u.status === 'rejected' ? 'Bị từ chối' : u.role === 'admin' ? 'Quản trị' : 'Thành viên'}</div>
        ${tags.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">${tags.map(t => `<span class="badge" style="font-size:10px">${t}</span>`).join('')}</div>` : ''}
      </div>
      <button class="pill mini" data-act="approve" data-id="${u.id}" style="display:${isPending ? '' : 'none'}">✓ Duyệt</button>
      <button class="pill mini" data-act="reject" data-id="${u.id}" style="display:${isPending ? '' : 'none'}">✕ Từ chối</button>
      <button class="pill mini" data-act="delete" data-id="${u.id}" data-name="${esc(u.name)}" style="color:var(--red)">🗑 Xóa</button>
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
  if (b.dataset.act === 'delete') {
    if (!confirm(`Xóa thành viên "${b.dataset.name}"?\n\nNgười này sẽ bị gỡ khỏi mọi job ekip. Không thể hoàn tác.`)) return;
    try {
      await API.req(`/users/${b.dataset.id}/delete`, { method: 'POST' });
      toast('Đã xóa thành viên');
      await loadUsers();
    } catch (err) { toast(err.message, true); }
  }
});

// Tap a member row -> open profile (unless a button inside was tapped)
document.addEventListener('click', e => {
  const row = e.target.closest('[data-profile]');
  if (!row) return;
  if (e.target.closest('[data-act]')) return; // a Duyệt/Xóa button
  showMemberProfile(Number(row.dataset.profile));
});

/* ================= MEMBER PROFILE (admin view) ================= */
const BANK_CODES = {
  'vietcombank': 'VCB', 'vcb': 'VCB', 'ngan hang ngoai thuong': 'VCB',
  'mb': 'MB', 'mb bank': 'MB', 'mbbank': 'MB', 'ngan hang quan doi': 'MB',
  'techcombank': 'TCB', 'tcb': 'TCB',
  'bidv': 'BIDV', 'ngan hang dau tu': 'BIDV',
  'vietinbank': 'CTG', 'ctg': 'CTG',
  'agribank': 'AGB', 'agb': 'AGB',
  'acb': 'ACB',
  'vpbank': 'VPB', 'vp': 'VPB',
  'tpbank': 'TPB', 'tp': 'TPB',
  'sacombank': 'SCB', 'scb': 'SCB',
  'vietabank': 'VAB',
  'shb': 'SHB',
  'hdbank': 'HDB', 'hdb': 'HDB',
  'ocb': 'OCB',
  'seabank': 'SEAB', 'sea': 'SEAB',
  'msb': 'MSB', 'ngan hang hang hai': 'MSB',
  'bacabank': 'BABA', 'baca': 'BABA',
  'lpbank': 'LPB', 'lp': 'LPB',
  'cake': 'CAKE', 'cake by vpbank': 'CAKE',
  'timo': 'TIMO',
  'timmex': 'TIMEX',
  'vietbank': 'VIETBANK',
  'pvcombank': 'PVCB',
  'abbank': 'ABB',
  'navibank': 'NVB',
  'saigonbank': 'SGB',
  'dongabank': 'DONGA', 'dong a': 'DONGA',
  'eximbank': 'EIB', 'exim': 'EIB',
  'hsbc': 'HSBC',
  'shinhan': 'SHB',
  'woori': 'WNR', 'woori bank': 'WNR'
};

/* Parse "MB Bank - 0901234567 - NGUYEN MINH TUAN" -> {code, acc, name} */
function parseBank(str) {
  if (!str) return null;
  const parts = str.split(/[-–]/).map(p => p.trim()).filter(Boolean);
  let bankPart = '', acc = '', holder = '';
  const all = str;
  const accMatch = all.match(/(\d[\d\s-]{7,20}\d)/);
  if (accMatch) acc = accMatch[1].replace(/[\s-]/g, '');
  if (parts.length >= 2) {
    bankPart = parts[0];
    holder = parts.length >= 3 ? parts[parts.length - 1] : '';
  } else if (parts.length === 1) {
    // Only one segment: maybe "MB Bank 0901234567"
    const withoutAcc = acc ? bankPart.replace(acc, '').trim() : bankPart;
    bankPart = parts[0].replace(/[\d\s-]+$/, '').trim();
    holder = acc ? (parts[0].includes(holder) ? holder : '') : '';
  }
  if (!acc) return null;
  const bankLower = bankPart.toLowerCase();
  let code = null;
  for (const key of Object.keys(BANK_CODES)) {
    if (bankLower.includes(key)) { code = BANK_CODES[key]; break; }
  }
  return { code, acc, holder, raw: str };
}

/* VietQR image: free, no account needed. Quick link via img.vietqr.io */
function vietQrUrl(parsed, holder) {
  const bank = parsed.code || 'MB'; // fallback
  const name = encodeURIComponent(parsed.holder || holder || '');
  return `https://img.vietqr.io/image/${bank}-${parsed.acc}-compact2.png?amount=0&addInfo=${encodeURIComponent('Thanh toan cat-xe COCOM')}&accountName=${name}`;
}

function showMemberProfile(userId) {
  const u = state.users.find(x => x.id === userId);
  if (!u) return;
  const parsed = parseBank(u.bank);
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
        <div class="avatar">${esc(u.name.charAt(0).toUpperCase())}</div>
        <div>
          <div style="font-weight:700;font-size:16px">${esc(u.name)}</div>
          <div style="font-size:12.5px;color:var(--muted)">${esc(u.phone)} • ${u.status === 'pending' ? 'Chờ duyệt' : u.status === 'rejected' ? 'Bị từ chối' : 'Đã duyệt'}</div>
        </div>
      </div>
      ${(u.work || []).length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:6px 0">${u.work.map(w => `<span class="badge" style="font-size:11px">💼 ${esc(w)}</span>`).join('')}</div>` : ''}
      ${u.gear ? `<div style="font-size:12.5px;color:var(--muted)">📷 Thiết bị: ${esc(u.gear)}</div>` : ''}
      ${u.lens ? `<div style="font-size:12.5px;color:var(--muted)">🔭 Len: ${esc(u.lens)}</div>` : ''}

      <label>Tài khoản ngân hàng</label>
      ${u.bank ? `
        <div class="job-card" style="padding:10px 12px">
          <div style="font-size:14px;font-weight:600">${esc(u.bank)}</div>
          ${parsed ? `
          <div style="font-size:12px;color:var(--muted);margin-top:4px">Số TK: <b style="color:var(--text)">${esc(parsed.acc)}</b>${parsed.code ? ` • ${esc(parsed.code)}` : ''}</div>
          ` : `<div style="font-size:11.5px;color:var(--gold);margin-top:4px">Không tự nhận dạng được — copy thủ công bên dưới</div>`}
        </div>` : '<div class="empty" style="padding:12px">Member chưa khai tài khoản ngân hàng</div>'}

      ${parsed ? `
        <label>QR chuyển tiền (quét bằng app ngân hàng)</label>
        <div style="text-align:center;background:#fff;border-radius:12px;padding:10px;margin-bottom:8px">
          <img src="${vietQrUrl(parsed, u.name)}" alt="QR thanh toán" style="max-width:100%;border-radius:8px" onerror="this.parentElement.innerHTML='<p style=color:#888;font-size:12px>Không tải được QR — copy số TK bên dưới</p>'">
        </div>` : ''}

      ${u.bank ? `<button class="btn green block" id="mp-copy">📋 Copy thông tin chuyển tiền</button><div style="height:8px"></div>` : ''}
      <button class="btn block" id="mp-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#mp-close').onclick = () => back.remove();
  const copyBtn = back.querySelector('#mp-copy');
  if (copyBtn) copyBtn.onclick = async () => {
    try { await navigator.clipboard.writeText(u.bank); toast('Đã copy thông tin tài khoản'); }
    catch (e) { prompt('Copy thủ công:', u.bank); }
  };
}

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
      <label style="margin-top:14px">Tài khoản ngân hàng (để nhận thanh toán cát-xé)</label>
      <div style="display:flex;gap:6px">
        <input id="me-bank" placeholder="VD: MB Bank - 0901234567 - NGUYEN MINH TUAN" value="${esc(u.bank || '')}">
        <button class="btn" id="me-bank-save" style="padding:0 14px;white-space:nowrap">Lưu</button>
      </div>
      <button class="btn block" id="btn-logout" style="margin-top:16px;border-color:var(--red);color:var(--red)">Đăng xuất</button>
      <div style="height:10px"></div>
      <button class="btn block" id="btn-changepw">Đổi mật khẩu</button>
      <p style="color:var(--muted);font-size:12px;margin-top:16px;text-align:center">COCOM Job Manager • v1.0<br>Cài app: mở link trên Safari/Chrome → Chia sẻ → Thêm vào Màn hình chính</p>
    </div>`;
  $('#btn-logout').onclick = logout;
  $('#me-bank-save').onclick = async () => {
    try {
      const r = await API.req('/me/profile', { method: 'POST', body: { bank: $('#me-bank').value.trim() } });
      API.user = r.user;
      toast('Đã lưu tài khoản ngân hàng');
    } catch (e) { toast(e.message, true); }
  };
  $('#btn-changepw').onclick = () => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `
      <div class="modal">
        <h3>Đổi thông tin</h3>
        <label>Tên hiển thị</label>
        <input id="p-name" value="${esc(u.name)}">
        <label>Mật khẩu hiện tại</label>
        ${pwField('p-old', 'Nhập mật khẩu hiện tại', 'current-password')}
        <label>Mật khẩu mới (để trống nếu không đổi)</label>
        ${pwField('p-new', 'Tối thiểu 4 ký tự', 'new-password')}
        <label>Xác nhận mật khẩu mới</label>
        ${pwField('p-new2', 'Nhập lại mật khẩu mới', 'new-password')}
        <div style="height:14px"></div>
        <button class="btn primary block" id="p-save">Lưu</button>
        <div style="height:8px"></div>
        <button class="btn block" id="p-close">Đóng</button>
      </div>`;
    document.body.appendChild(back);
    bindPwEyes(back);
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
          if (newPw !== back.querySelector('#p-new2').value) { toast('Mật khẩu mới nhập lại không khớp', true); return; }
          await API.req('/me/password', { method: 'POST', body: { oldPassword: oldPw, newPassword: newPw } });
        }
        back.remove();
        renderMain();
        toast('Đã lưu');
      } catch (e) { toast(e.message, true); }
    };
  };
}

/* ================= IMPORT CSV (admin) ================= */
async function importJobsCsv(e) {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) { toast('File trống hoặc không đúng định dạng', true); return; }
  const delim = lines[0].includes(';') ? ';' : ',';
  const header = lines[0].split(delim).map(h => h.trim().toLowerCase());
  const col = name => header.findIndex(h => h.includes(name));
  const cTitle = col('tên job') >= 0 ? col('tên job') : col('title');
  const cCustomer = col('khách');
  const cDue = col('hạn');
  let n = 0;
  for (const line of lines.slice(1)) {
    const cells = line.split(delim).map(c => c.replace(/^"|"$/g, '').trim());
    const title = cells[cTitle];
    if (!title) continue;
    try {
      await API.req('/jobs', { method: 'POST', body: {
        title,
        customer: cCustomer >= 0 ? (cells[cCustomer] || '') : '',
        dueDate: cDue >= 0 ? (cells[cDue] || null) : null,
        crew: []
      }});
      n++;
    } catch (err) {}
  }
  e.target.value = '';
  if (n) { await Promise.all([loadJobs(), loadStats()]); toast('Đã nhập ' + n + ' job từ file'); }
  else toast('Không nhập được job nào (cần cột "Tên job")', true);
}

/* ================= REPORT (admin) ================= */
async function renderReport() {
  try {
    const r = await API.req('/stats/monthly');
    const fmt = m => {
      const [y, mo] = m.month.split('-');
      return `Tháng ${Number(mo)}/${y}`;
    };
    $('#view').innerHTML = `
      <div style="padding:16px">
        <div class="stats-row" style="padding:0 0 12px;grid-template-columns:1fr 1fr">
          <div class="stat c-green"><div class="num">${money(r.totalPaid)}</div><div class="lbl">Đã thanh toán (tổng)</div></div>
          <div class="stat c-orange"><div class="num">${money(r.totalUnpaid)}</div><div class="lbl">Chưa thanh toán (tổng)</div></div>
        </div>
        ${r.months.length === 0 ? '<div class="empty">Chưa có dữ liệu thống kê.</div>' : `
        <div class="job-list" style="padding:0">
          ${r.months.map(m => `
            <div class="job-card">
              <div class="title">${fmt(m)}</div>
              <div class="progress-row">
                <div class="prog">📋 Jobs: <b>${m.jobs}</b></div>
                <div class="prog">👥 Member: <b>${m.members}</b></div>
                <div class="prog" style="color:var(--green)">✅ Đã trả: <b>${money(m.paid)}</b></div>
                <div class="prog" style="color:var(--gold)">⏳ Chưa trả: <b>${money(m.unpaid)}</b></div>
              </div>
            </div>`).join('')}
        </div>`}
      </div>`;
  } catch (e) { toast(e.message, true); }
}

/* QR thanh toán 1 người với đúng số tiền (dán vào modal job) */
function showPayQr(member, parsed, fee, job) {
  const name = encodeURIComponent(parsed.holder || member.name || '');
  const info = encodeURIComponent('COCOM ' + (job.code || '') + ' ' + member.name);
  const url = `https://img.vietqr.io/image/${parsed.code || 'MB'}-${parsed.acc}-compact2.png?amount=${fee}&addInfo=${info}&accountName=${name}`;
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `
    <div class="modal">
      <h3>📱 Thanh toán cho ${esc(member.name)}</h3>
      <div class="row2" style="display:flex;gap:8px;margin:8px 0;flex-wrap:wrap">
        <span class="badge money">💰 ${money(fee)}</span>
        ${job?.dueDate ? `<span class="badge">📅 ${dateVN(job.dueDate)}</span>` : ''}
      </div>
      <div style="font-size:13px;color:var(--muted);margin-bottom:8px">
        ${esc(parsed.code || '')} • Số TK: <b style="color:var(--text)">${esc(parsed.acc)}</b>
      </div>
      <div style="text-align:center;background:#fff;border-radius:12px;padding:10px">
        <img src="${url}" alt="QR thanh toán" style="max-width:100%;border-radius:8px"
          onerror="this.parentElement.innerHTML='<p style=color:#888;font-size:12px>Không tải được QR</p>'">
        <div style="color:#333;font-size:13px;font-weight:600;margin-top:6px">${esc(parsed.holder || member.name)} • ${money(fee)}</div>
        <div style="color:#555;font-size:11px">Quét bằng app ngân hàng — số tiền điền sẵn</div>
      </div>
      <div style="height:12px"></div>
      <button class="btn green block" id="pq-paid">✅ Tôi đã chuyển — Xác nhận đã trả</button>
      <div style="height:8px"></div>
      <button class="btn block" id="pq-close">Đóng</button>
    </div>`;
  document.body.appendChild(back);
  back.querySelector('#pq-close').onclick = () => back.remove();
  back.querySelector('#pq-paid').onclick = () => {
    // Tìm và bấm nút toggle tương ứng trong modal job (nó tự hỏi xác nhận)
    const btn = document.querySelector(`[data-pay-toggle="${member.id}"]`);
    if (btn) btn.click();
    back.remove();
  };
}

/* ================= NOTIFICATIONS (Web Push) ================= */
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

async function toggleNotifications() {
  const btn = $('#btn-notif');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return toast('Thiết bị này không hỗ trợ thông báo đẩy', true);
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // already on -> turn off
    await sub.unsubscribe();
    try { await API.req('/push/unsubscribe', { method: 'POST', body: { subscription: sub.toJSON() } }); } catch (e) {}
    btn.textContent = '🔔';
    btn.style.color = '';
    toast('Đã TẮT thông báo');
  } else {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Bạn chưa cho phép thông báo', true);
    const { publicKey } = await API.req('/push/public-key');
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
    await API.req('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
    btn.textContent = '🔔';
    btn.style.color = 'var(--green)';
    toast('Đã BẬT thông báo — job mới sẽ báo ngay');
  }
}

async function refreshNotifBtn() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const btn = $('#btn-notif');
    if (!btn) return;
    if (sub) { btn.textContent = '🔔'; btn.style.color = 'var(--green)'; }
    else { btn.textContent = '🔕'; btn.style.color = 'var(--muted)'; }
  } catch (e) {}
}

/* ================= STARTUP ================= */
(async () => {
  if (API.token) {
    try {
      API.user = (await API.req('/me')).user;
      await boot();
      refreshNotifBtn();
    } catch (e) { renderAuth(); }
  } else renderAuth();
})();
