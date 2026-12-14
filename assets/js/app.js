import { store, loadAll } from './data.js';
import { esc, timeAgo, dateTime } from './util.js';
import dashboard from './pages/dashboard.js';
import members from './pages/members.js';
import war from './pages/war.js';
import raid from './pages/raid.js';
import league from './pages/league.js';
import me from './pages/me.js';
import apply from './pages/apply.js';
import roster from './pages/roster.js';
import { admin, adminInit, adminLogin, adminLogout, onAdminChange } from './db.js';

const ROUTES = [
  { path: 'dashboard', label: '대시보드', icon: '◆', page: dashboard },
  { path: 'members', label: '전체 인원', icon: '☰', page: members },
  { path: 'war', label: '클랜전', icon: '⚔', page: war },
  { path: 'raid', label: '습격전', icon: '⛏', page: raid },
  { path: 'league', label: '리그전', icon: '♛', page: league },
  { path: 'apply', label: '참여 신청', icon: '✋', page: apply },
  { path: 'roster', label: '리그전 명단', icon: '✎', page: roster },
  { path: 'me', label: '내 정보', icon: '●', page: me },
];

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const syncEl = document.getElementById('sync');
const adminBtn = document.getElementById('admin-btn');
const dlg = document.getElementById('admin-dlg');

function renderAdmin() {
  adminBtn.textContent = admin.ok ? '관리자 모드 ✓' : '관리자';
  adminBtn.classList.toggle('btn-on', admin.ok);
}
onAdminChange(renderAdmin);
adminBtn.addEventListener('click', async () => {
  if (admin.ok) {
    if (confirm('이 기기의 관리자 인증을 해제할까요?')) await adminLogout();
    return;
  }
  dlg.querySelector('#admin-msg').textContent = '';
  dlg.querySelector('#admin-code').value = '';
  dlg.showModal();
});
dlg.querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.submitter?.value === 'cancel') return dlg.close();
  const btn = dlg.querySelector('#admin-ok');
  btn.disabled = true;
  btn.textContent = '확인 중';
  try {
    const r = await adminLogin(dlg.querySelector('#admin-code').value.trim());
    if (r.ok) dlg.close();
    else dlg.querySelector('#admin-msg').textContent = r.message;
  } catch (err) {
    dlg.querySelector('#admin-msg').textContent = `로그인하지 못했어요: ${err.message}`;
  }
  btn.disabled = false;
  btn.textContent = '인증하기';
});

function parseHash() {
  const [, path = 'dashboard', ...rest] = (location.hash || '#/dashboard').split('/');
  return { path, params: rest.map(decodeURIComponent) };
}

function renderNav(active) {
  nav.innerHTML = ROUTES.map(
    (r) => `<a href="#/${r.path}" class="${r.path === active ? 'active' : ''}" ${r.path === active ? 'aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${r.icon}</span><span>${r.label}</span></a>`,
  ).join('');
}

function renderSync() {
  if (store.status === 'loading') {
    syncEl.innerHTML = '<span class="pulse"></span>불러오는 중';
    return;
  }
  if (store.status === 'empty') {
    syncEl.innerHTML = '<span class="pulse warn"></span>첫 동기화 대기 중';
    return;
  }
  const m = store.meta;
  const err = m.errors?.length ? ` · <span class="stat-warn" title="${esc(m.errors.join('\n'))}">오류 ${m.errors.length}건</span>` : '';
  syncEl.innerHTML = `<span class="pulse ok"></span><span title="${esc(dateTime(m.updatedAt))}">${timeAgo(m.updatedAt)} 동기화</span> · 매시간${err}`;
}

let cleanup = null;
async function route() {
  const { path, params } = parseHash();
  const r = ROUTES.find((x) => x.path === path);
  if (!r) {
    location.hash = '#/dashboard';
    return;
  }
  renderNav(path);
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  view.innerHTML = '';
  if (store.status === 'loading') {
    view.innerHTML = '<p class="empty">데이터를 불러오는 중이에요.</p>';
    return;
  }
  try {
    cleanup = await r.page(view, params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<p class="empty">화면을 그리지 못했어요: ${esc(e.message)}</p>`;
  }
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);

renderNav(parseHash().path);
renderSync();
loadAll()
  .catch((e) => {
    console.error(e);
    store.status = 'empty';
  })
  .then(() => {
    renderSync();
    renderAdmin();
    route();
    adminInit().catch(() => {});
  });

// 페이지를 오래 열어 두면 30분마다 새 데이터를 받아요
setInterval(async () => {
  const before = store.meta?.updatedAt;
  await loadAll();
  renderSync();
  // 명단 화면은 저장 안 한 편집이 날아가지 않게 다시 그리지 않아요
  if (store.meta?.updatedAt !== before && parseHash().path !== 'roster') route();
}, 30 * 60 * 1000);
