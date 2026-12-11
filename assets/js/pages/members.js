import { store, NEW_DAYS } from '../data.js';
import { esc, fmt, pct, clanChip, bar, thBadge, dots, tagPath, ROLE, ROLE_ORDER, BUILD, HERO_KO, debounce } from '../util.js';

const SORTS = {
  th: ['TH 높은순', (a, b) => (b.th || 0) - (a.th || 0) || (b.heroPct || 0) - (a.heroPct || 0)],
  role: ['직책순', (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || (b.th || 0) - (a.th || 0)],
  name: ['이름순', (a, b) => a.name.localeCompare(b.name, 'ko')],
  donations: ['지원 많은순', (a, b) => b.donations - a.donations],
  trophies: ['트로피순', (a, b) => b.trophies - a.trophies],
  heroLow: ['영웅 진행률 낮은순', (a, b) => (a.heroPct ?? 999) - (b.heroPct ?? 999)],
  heroHigh: ['영웅 진행률 높은순', (a, b) => (b.heroPct ?? -1) - (a.heroPct ?? -1)],
  warLeft: ['클랜전 미공격 우선', (a, b) => warLeft(b) - warLeft(a) || (b.th || 0) - (a.th || 0)],
  raidLow: ['습격전 공격 적은순', (a, b) => (a.raid?.used ?? 99) - (b.raid?.used ?? 99)],
};
const warLeft = (m) => (m.war && !m.war.out ? m.war.max - m.war.used : -1);

const state = {
  clan: 'all',
  q: '',
  th: 'all',
  war: 'all',
  build: 'all',
  sort: 'th',
  view: localStorage.getItem('members-view') || 'card',
};

const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;

function filtered() {
  const q = state.q.trim().toLowerCase().replace(/^#/, '');
  return store.members
    .filter((m) => state.clan === 'all' || m.clanTag === state.clan)
    .filter((m) => state.th === 'all' || (state.th === 'low' ? m.th <= 16 : m.th === Number(state.th)))
    .filter((m) => state.war === 'all' || m.warPreference === state.war)
    .filter((m) => state.build === 'all' || (state.build === 'none' ? !m.build : m.build === state.build))
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.tag.toLowerCase().includes(q))
    .sort(SORTS[state.sort][1]);
}

const warCell = (m) => {
  if (!m.war) return '<span class="muted">전쟁 없음</span>';
  if (m.war.out) return '<span class="muted">미출전</span>';
  if (m.war.state === 'preparation') return '<span class="muted">준비 중</span>';
  return dots(m.war.used, m.war.max);
};
const raidCell = (m) => (m.raid ? dots(m.raid.used, m.raid.max) : '<span class="muted">-</span>');

const badges = (m) =>
  `${m.build ? `<span class="badge badge-${m.build}">${BUILD[m.build]}</span>` : ''}${m.isNew ? '<span class="badge badge-new">신규</span>' : ''}${m.warPreference === 'out' ? '<span class="badge badge-out">불참</span>' : ''}`;

function card(m) {
  const c = store.clanByTag[m.clanTag];
  const heroes = m.heroDetail
    .filter((h) => h.cap)
    .map((h) => `<li class="${h.level >= h.cap ? 'is-max' : h.prevCap && h.level < h.prevCap ? 'is-behind' : ''}" title="${esc(HERO_KO[h.name] || h.name)} ${h.level}/${h.cap}"><span>${esc((HERO_KO[h.name] || h.name).slice(0, 2))}</span><b class="mono">${h.level}</b></li>`)
    .join('');
  return `<a class="mcard" href="#/me/${esc(tagPath(m.tag))}" style="--c:${esc(c?.color)}" aria-label="${esc(m.name)} 상세 보기">
    <div class="mcard-top">${thBadge(m.th)}<div class="mcard-name"><b>${esc(m.name)}</b><small class="muted mono">${esc(m.tag)}</small></div>${badges(m)}</div>
    <div class="mcard-meta">${clanChip(c)}<span class="muted">${ROLE[m.role] || ''}</span></div>
    <div class="mcard-hero">${bar(m.heroPct, c?.color)}<span class="mono">${pct(m.heroPct)}</span></div>
    <ul class="heroes">${heroes}</ul>
    <div class="mcard-stats">
      <span><small>클랜전</small>${warCell(m)}</span>
      <span><small>습격전</small>${raidCell(m)}</span>
      <span><small>지원</small><b class="mono">${fmt(m.donations)}</b><small class="muted mono">/${fmt(m.received)}</small></span>
    </div>
  </a>`;
}

function table(list) {
  return `<div class="table-wrap"><table class="tbl">
    <thead><tr><th>TH</th><th>닉네임</th><th>클랜</th><th>직책</th><th>영웅</th><th>상태</th><th>클랜전</th><th>습격전</th><th class="r">지원 보냄</th><th class="r">받음</th><th class="r">트로피</th></tr></thead>
    <tbody>${list
      .map((m) => `<tr>
        <td>${thBadge(m.th)}</td>
        <td><a href="#/me/${esc(tagPath(m.tag))}"><b>${esc(m.name)}</b></a><br><small class="muted mono">${esc(m.tag)}</small></td>
        <td>${clanChip(store.clanByTag[m.clanTag])}</td>
        <td>${ROLE[m.role] || ''}</td>
        <td class="mono">${pct(m.heroPct)}</td>
        <td>${badges(m) || '<span class="muted">-</span>'}</td>
        <td>${warCell(m)}</td>
        <td>${raidCell(m)}</td>
        <td class="r mono">${fmt(m.donations)}</td>
        <td class="r mono">${fmt(m.received)}</td>
        <td class="r mono">${fmt(m.trophies)}</td></tr>`)
      .join('')}</tbody></table></div>`;
}

export default function members(root) {
  const ths = [...new Set(store.members.map((m) => m.th).filter((t) => t > 16))].sort((a, b) => b - a);
  const week = Date.now() - NEW_DAYS * 864e5;
  const leavers = store.events.filter((e) => e.type === 'leave' && new Date(e.at).getTime() >= week);

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// ROSTER · 연합 ${store.clans.length}개 클랜</p><h1>전체 인원</h1></div>
    <div class="clan-tabs" role="tablist" aria-label="클랜 선택">
      <button data-clan="all">전체 <span class="mono">${store.members.length}</span></button>
      ${store.clans.map((c) => `<button data-clan="${esc(c.tag)}" style="--c:${esc(c.color)}"><i></i>${esc(c.name)} <span class="mono">${store.members.filter((m) => m.clanTag === c.tag).length}</span></button>`).join('')}
    </div>
    <div class="filters">
      <input type="search" id="q" placeholder="닉네임, 태그 검색" aria-label="검색" value="${esc(state.q)}">
      <select id="th" aria-label="타운홀 필터">${opt('all', '모든 TH', state.th)}${ths.map((t) => opt(t, `TH${t}`, state.th)).join('')}${opt('low', 'TH16 이하', state.th)}</select>
      <select id="war" aria-label="전쟁 참여 필터">${opt('all', '전쟁 전체', state.war)}${opt('in', '참여만', state.war)}${opt('out', '불참만', state.war)}</select>
      <select id="build" aria-label="풀방·오버홀 판정">${opt('all', '판정 전체', state.build)}${opt('full', '풀방', state.build)}${opt('over', '오버홀', state.build)}${opt('none', '판정 없음', state.build)}</select>
      <select id="sort" aria-label="정렬">${Object.entries(SORTS).map(([k, [l]]) => opt(k, l, state.sort)).join('')}</select>
      <div class="seg" role="group" aria-label="보기 방식">
        <button data-view="card" title="카드로 보기">▦</button><button data-view="table" title="표로 보기">☰</button>
      </div>
    </div>
    <p class="muted result-count" id="count"></p>
    <div id="list"></div>
    ${leavers.length ? `<details class="panel leavers"><summary>최근 ${NEW_DAYS}일 탈퇴 ${leavers.length}명</summary><ul class="rows">${leavers.map((e) => `<li>${esc(e.name)} <span class="muted mono">TH${e.th ?? '?'}</span><span class="spacer"></span>${clanChip(store.clanByTag[e.clanTag])}</li>`).join('')}</ul></details>` : ''}`;

  const list = root.querySelector('#list');
  const count = root.querySelector('#count');

  const draw = () => {
    root.querySelectorAll('[data-clan]').forEach((b) => b.classList.toggle('active', b.dataset.clan === state.clan));
    root.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
    const l = filtered();
    const newCount = l.filter((m) => m.isNew).length;
    count.textContent = `${l.length}명 표시 중${newCount ? ` · 최근 ${NEW_DAYS}일 신규 ${newCount}명` : ''}`;
    if (!store.members.length) list.innerHTML = '<p class="empty">아직 저장된 클랜원이 없어요.</p>';
    else if (!l.length) list.innerHTML = '<p class="empty">조건에 맞는 클랜원이 없어요. <button class="link" id="reset">필터 초기화</button></p>';
    else list.innerHTML = state.view === 'table' ? table(l) : `<div class="cards">${l.map(card).join('')}</div>`;
    root.querySelector('#reset')?.addEventListener('click', () => {
      Object.assign(state, { clan: 'all', q: '', th: 'all', war: 'all', build: 'all' });
      members(root);
    });
  };

  root.querySelectorAll('[data-clan]').forEach((b) => b.addEventListener('click', () => ((state.clan = b.dataset.clan), draw())));
  root.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      state.view = b.dataset.view;
      localStorage.setItem('members-view', state.view);
      draw();
    }),
  );
  root.querySelector('#q').addEventListener('input', debounce((e) => ((state.q = e.target.value), draw())));
  for (const id of ['th', 'war', 'build', 'sort']) root.querySelector(`#${id}`).addEventListener('change', (e) => ((state[id] = e.target.value), draw()));
  draw();
}
