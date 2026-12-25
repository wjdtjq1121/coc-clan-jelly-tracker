import { store, loadAll } from './data.js';
import { esc, timeAgo, dateFullKST, dateTimeKST } from './util.js';
import dashboard from './pages/dashboard.js';
import members from './pages/members.js';
import war from './pages/war.js';
import raid from './pages/raid.js';
import league from './pages/league.js';
import me from './pages/me.js';
import apply from './pages/apply.js';
import roster from './pages/roster.js';
import timer from './pages/timer.js';
import { admin, adminInit, adminLogin, adminLogout, onAdminChange, triggerSync, getRosterConfig, targetSeason } from './db.js';
import { WEIGHTS } from './recommend.js';

const ROUTES = [
  { path: 'dashboard', label: '대시보드', icon: '◆', page: dashboard },
  { path: 'members', label: '전체 인원', icon: '☰', page: members, admin: true },
  { path: 'war', label: '클랜전', icon: '⚔', page: war },
  { path: 'raid', label: '습격전', icon: '⛏', page: raid },
  { path: 'league', label: '리그전', icon: '♛', page: league },
  { path: 'apply', label: '참여 신청', icon: '✋', page: apply },
  { path: 'roster', label: '리그전 명단', icon: '✎', page: roster, admin: true },
  { path: 'me', label: '내 정보', icon: '●', page: me },
];

// 메뉴에 없고 링크로만 들어오는 독립 페이지 (사이트 상단·메뉴·데이터 없이 그려요)
const HIDDEN = { 'london-private': timer };
const BASE_TITLE = document.title;
// 저장 안 한 편집이나 열어 둔 메모 창이 날아가지 않게, 이럴 때는 새 데이터가 와도 다시 그리지 않아요
const keepView = () => parseHash().path === 'roster' || !!document.querySelector('dialog.drawer[open]');

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const syncEl = document.getElementById('sync');
const adminBtn = document.getElementById('admin-btn');
const dlg = document.getElementById('admin-dlg');

const rulesDlg = document.getElementById('rules-dlg');

function renderAdmin() {
  adminBtn.textContent = admin.ok ? '관리자 모드 ✓' : '관리자';
  adminBtn.classList.toggle('btn-on', admin.ok);
  renderSync();
  if (store.status !== 'loading') {
    const { path } = parseHash();
    renderNav(path);
    // 관리자 전용 화면에 있으면 권한이 바뀔 때 다시 그려요
    if (ROUTES.find((r) => r.path === path)?.admin) route();
  }
}
onAdminChange(renderAdmin);
const openLogin = () => {
  dlg.querySelector('#admin-msg').textContent = '';
  dlg.querySelector('#admin-code').value = '';
  dlg.showModal();
};
adminBtn.addEventListener('click', async () => {
  if (admin.ok) {
    if (confirm('이 기기의 관리자 인증을 해제할까요?')) await adminLogout();
    return;
  }
  openLogin();
});

// ---------- 자동 추천 방식 안내 ----------
async function openRules() {
  const { clans } = await getRosterConfig(targetSeason());
  const order = clans.map((r) => `${esc(store.clanByTag[r.tag]?.name || r.tag)} ${r.size}명`).join(' → ');
  rulesDlg.querySelector('#rules-body').innerHTML = `<ol>
    <li><b>타운홀이 높은 순서</b>대로 채워요.</li>
    <li>타운홀이 같으면 지난달 리그전에서 <b>7전 21★</b>을 기록한 사람이 먼저예요.</li>
    <li>그다음은 점수 순이에요. 리그전 별 ${WEIGHTS.cwl}점, 타운홀 ${WEIGHTS.th}점, 클랜전 3성률 ${WEIGHTS.rate}점이고, 동점이면 영웅 진행률을 봐요.</li>
    <li>위에서부터 ${order}을 채우고, 남는 참여자는 후보로 둬요. 클랜과 인원수는 관리자가 리그전 구성에서 정해요.</li>
    <li>사람마다 추천 이유가 붙어요. 예: <code>21★ 퍼펙트 (지난달 리그전) · TH19 · 3성률 100% (7/7, 리그전)</code></li>
  </ol>
  <p class="muted">추천은 참고용이고, 최종 명단은 관리자가 확인하고 정해요.</p>`;
  rulesDlg.showModal();
}
nav.addEventListener('click', (e) => {
  if (e.target.closest('#rules-open')) openRules();
});

// ---------- 수동 동기화 (관리자) ----------
const syncState = { busy: false, note: '', ok: false };
syncEl.addEventListener('click', async (e) => {
  if (!e.target.closest('#sync-now') || syncState.busy) return;
  syncState.busy = true;
  syncState.note = '';
  syncState.ok = false;
  renderSync();
  const before = store.meta?.updatedAt;
  try {
    const r = await triggerSync();
    if (r.running) {
      syncState.note = '이미 동기화가 돌고 있어요';
      renderSync();
    }
    // 새 데이터가 배포될 때까지 15초마다 확인 (최대 8분)
    const until = Date.now() + 8 * 60 * 1000;
    let done = false;
    while (Date.now() < until) {
      await new Promise((res) => setTimeout(res, 15000));
      const res = await fetch(`./data/meta.json?v=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
      const meta = res?.ok ? await res.json() : null;
      if (meta?.updatedAt && meta.updatedAt !== before) {
        await loadAll();
        // updatedAt 은 sync.mjs 가 데이터를 다 쓴 뒤 기록한 실제 완료 시각이에요
        syncState.note = `동기화 완료 · ${dateFullKST(store.meta?.updatedAt)} KST`;
        syncState.ok = true;
        done = true;
        if (!keepView()) route();
        // 모바일에서는 완료 문구가 아래 메뉴를 덮으므로 잠시 뒤 지우고, 상단의 동기화 시각만 남겨요
        setTimeout(() => {
          if (syncState.ok) {
            syncState.note = '';
            syncState.ok = false;
            renderSync();
          }
        }, 20 * 1000);
        break;
      }
    }
    if (!done) syncState.note = '아직 반영되지 않았어요. 잠시 뒤 새로고침해 주세요';
  } catch (err) {
    syncState.note = `동기화 실패: ${err.message}`;
  }
  syncState.busy = false;
  renderSync();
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
  nav.innerHTML = ROUTES.filter((r) => !r.admin || admin.ok)
    .map(
      (r) => `${r.path === 'apply' ? '<button type="button" class="nav-btn" id="rules-open"><span class="nav-icon" aria-hidden="true">?</span><span>자동 추천 방식</span></button>' : ''}<a href="#/${r.path}" class="${r.path === active ? 'active' : ''}" ${r.path === active ? 'aria-current="page"' : ''}>
      <span class="nav-icon" aria-hidden="true">${r.icon}</span><span>${r.label}</span></a>`,
    )
    .join('');
}

function renderSync() {
  if (store.status === 'loading') {
    syncEl.innerHTML = '<span class="sync-status"><span class="pulse"></span>불러오는 중</span>';
    return;
  }
  if (store.status === 'empty') {
    syncEl.innerHTML = '<span class="sync-status"><span class="pulse warn"></span>첫 동기화 대기 중</span>';
    return;
  }
  const m = store.meta;
  const err = m.errors?.length ? ` · <span class="stat-warn" title="${esc(m.errors.join('\n'))}">오류 ${m.errors.length}건</span>` : '';
  const btn = admin.ok
    ? `<button type="button" class="btn btn-sm" id="sync-now" ${syncState.busy ? 'disabled' : ''}>${syncState.busy ? '동기화 중…<span class="sync-eta"> (1~3분)</span>' : '수동 동기화'}</button>`
    : '';
  const note = syncState.note ? `<span class="${syncState.ok ? 'stat-good' : 'stat-warn'} sync-note">${esc(syncState.note)}</span>` : '';
  // 마지막 동기화 날짜·시간은 데이터의 updatedAt(meta.json) 기준, 한국 시간으로 표시해요
  const when = dateFullKST(m.updatedAt);
  const whenShort = dateTimeKST(m.updatedAt);
  syncEl.innerHTML = `${btn}${note}<span class="sync-status" title="최근 동기화 ${esc(when)} KST · ${esc(timeAgo(m.updatedAt))}"><span class="pulse ok"></span><span class="sync-when"><span class="sync-full">${esc(when)} KST 동기화</span><span class="sync-short">${esc(whenShort)}</span></span><span class="sync-every"> · 매시간${err}</span></span>`;
}

let cleanup = null;
async function route() {
  const { path, params } = parseHash();
  const hidden = HIDDEN[path];
  // 독립 페이지는 데이터 갱신 때 다시 그리지 않아요 (입력 중인 칸 유지)
  if (hidden && view.dataset.page === path) return;
  view.dataset.page = hidden ? path : '';
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  view.innerHTML = '';
  view.onclick = view.onchange = view.oninput = view.onkeydown = null; // 이전 화면의 처리기 제거
  document.body.classList.toggle('standalone', !!hidden);
  if (hidden) {
    cleanup = hidden(view, params);
    return;
  }
  document.title = BASE_TITLE;
  const r = ROUTES.find((x) => x.path === path);
  if (!r) {
    location.hash = '#/dashboard';
    return;
  }
  renderNav(path);
  if (store.status === 'loading') {
    view.innerHTML = '<p class="empty">데이터를 불러오는 중이에요.</p>';
    return;
  }
  if (r.admin && !admin.ok) {
    view.innerHTML = `<div class="empty"><p>${r.label}은 관리자 모드에서만 볼 수 있어요.</p><button class="btn btn-primary" id="guard-login">관리자 모드로 들어가기</button></div>`;
    view.querySelector('#guard-login').onclick = openLogin;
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
if (HIDDEN[parseHash().path]) route();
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
  if (store.meta?.updatedAt !== before && !keepView()) route();
}, 30 * 60 * 1000);
