import { store, NEW_DAYS } from '../data.js';
import { esc, fmt, pct, clanChip, bar, thBadge, dots, tagPath, dateTime, heroRows, ROLE, ROLE_ORDER, BUILD, HERO_KO, debounce } from '../util.js';
import { admin, adminCall, getMemberNotes, saveMemberNote } from '../db.js';

// 운영 메모: 태그 -> { combo, memo, updated_at }. 못 불러왔으면 null
let notes = {};
const SAVE_DELAY = 700; // 입력이 멈추고 이만큼 지나면 저장해요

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
    .filter((m) => !q || m.name.toLowerCase().includes(q) || m.tag.toLowerCase().includes(q) || (notes?.[m.tag]?.combo || '').toLowerCase().includes(q))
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
  const n = notes?.[m.tag];
  return `<div class="mcard" role="button" tabindex="0" data-tag="${esc(m.tag)}" style="--c:${esc(c?.color)}" aria-label="${esc(m.name)} 상세·메모 열기">
    <div class="mcard-top">${thBadge(m.th)}<div class="mcard-name"><b>${esc(m.name)}</b><small class="muted mono">${esc(m.tag)}</small></div>${badges(m)}</div>
    <div class="mcard-meta">${clanChip(c)}<span class="muted">${ROLE[m.role] || ''}</span></div>
    <div class="mcard-hero">${bar(m.heroPct, c?.color)}<span class="mono">${pct(m.heroPct)}</span></div>
    <ul class="heroes">${heroes}</ul>
    ${n ? `<div class="mcard-note">${n.combo ? `<span class="ellipsis"><small>조합</small> ${esc(n.combo)}</span>` : '<span class="muted">조합 미입력</span>'}${n.memo ? '<span class="badge badge-memo" title="메모 있음">메모</span>' : ''}</div>` : ''}
    <div class="mcard-stats">
      <span><small>클랜전</small>${warCell(m)}</span>
      <span><small>습격전</small>${raidCell(m)}</span>
      <span><small>지원</small><b class="mono">${fmt(m.donations)}</b><small class="muted mono">/${fmt(m.received)}</small></span>
    </div>
  </div>`;
}

function table(list) {
  return `<div class="table-wrap"><table class="tbl">
    <thead><tr><th>TH</th><th>닉네임</th><th>클랜</th><th>직책</th><th>공격 조합</th><th>영웅</th><th>상태</th><th>클랜전</th><th>습격전</th><th class="r">지원 보냄</th><th class="r">받음</th><th class="r">트로피</th></tr></thead>
    <tbody>${list
      .map((m) => `<tr>
        <td>${thBadge(m.th)}</td>
        <td><button type="button" class="link-name" data-tag="${esc(m.tag)}"><b>${esc(m.name)}</b></button><br><small class="muted mono">${esc(m.tag)}</small></td>
        <td>${clanChip(store.clanByTag[m.clanTag])}</td>
        <td>${ROLE[m.role] || ''}</td>
        <td class="combo-cell">${esc(notes?.[m.tag]?.combo || '')}${notes?.[m.tag]?.memo ? ' <span class="badge badge-memo" title="메모 있음">메모</span>' : ''}</td>
        <td class="mono">${pct(m.heroPct)}</td>
        <td>${badges(m) || '<span class="muted">-</span>'}</td>
        <td>${warCell(m)}</td>
        <td>${raidCell(m)}</td>
        <td class="r mono">${fmt(m.donations)}</td>
        <td class="r mono">${fmt(m.received)}</td>
        <td class="r mono">${fmt(m.trophies)}</td></tr>`)
      .join('')}</tbody></table></div>`;
}

// ---------- 상세·메모 창 ----------
function drawerHtml(m) {
  const c = store.clanByTag[m.clanTag];
  const n = notes?.[m.tag];
  const deficit = m.heroDeficit > 0 ? ` · <span class="stat-warn">이전 TH 최대보다 <b>${m.heroDeficit.toFixed(0)}%</b> 부족</span>` : '';
  const noteHtml = notes
    ? `<label class="field-label" for="md-combo">공격 조합</label>
      <input id="md-combo" type="text" maxlength="200" autocomplete="off" placeholder="예: 슈붐, 드드라" value="${esc(n?.combo || '')}">
      <label class="field-label" for="md-memo">메모 <small class="muted">관리자에게만 보여요</small></label>
      <textarea id="md-memo" rows="5" maxlength="2000" placeholder="리그전 배정 참고사항 등">${esc(n?.memo || '')}</textarea>
      <p class="drawer-status muted" id="md-status" aria-live="polite">${n?.updated_at ? `마지막 저장 ${esc(dateTime(n.updated_at))} · ` : ''}입력하면 자동으로 저장돼요.</p>`
    : `<p class="notice">메모를 불러오지 못했어요. <button type="button" class="link" id="md-reload">다시 불러오기</button></p>`;
  return `
    <header class="drawer-head">${thBadge(m.th)}
      <div class="drawer-title"><h2 id="md-name">${esc(m.name)}</h2><small class="muted mono">${esc(m.tag)}</small></div>
      <button type="button" class="btn drawer-close" id="md-close" aria-label="닫기">✕</button>
    </header>
    <div class="drawer-chips"><span class="pill">${clanChip(c)}</span>${ROLE[m.role] ? `<span class="badge badge-role">${ROLE[m.role]}</span>` : ''}<span class="badge ${m.warPreference === 'in' ? 'badge-new' : 'badge-out'}">전쟁 ${m.warPreference === 'in' ? '참여' : '불참'}</span>${m.build ? `<span class="badge badge-${m.build}">${BUILD[m.build]}</span>` : ''}${m.isNew ? '<span class="badge badge-new">신규</span>' : ''}</div>
    <h3 class="drawer-sec">// 게임 데이터 <small class="muted">매시간 자동</small></h3>
    <div class="tiles tiles-sm drawer-tiles">
      <div class="tile"><span class="tile-label">경험치 레벨</span><b class="tile-value mono">${fmt(m.exp)}</b></div>
      <div class="tile"><span class="tile-label">트로피</span><b class="tile-value mono">${fmt(m.trophies)}</b></div>
      <div class="tile"><span class="tile-label">지원 보냄</span><b class="tile-value mono">${fmt(m.donations)}</b></div>
      <div class="tile"><span class="tile-label">지원 받음</span><b class="tile-value mono">${fmt(m.received)}</b></div>
    </div>
    <p class="drawer-line">영웅 <b>${pct(m.heroPct)}</b> <span class="muted">(TH${esc(m.th)} 최대 대비)</span>${deficit}</p>
    <ul class="hero-list">${heroRows(m)}</ul>
    <p class="panel-note">막대의 흰 눈금은 이전 TH 최대 레벨이에요. 노란 막대는 그 눈금에 못 미친 영웅이에요.</p>
    <p class="drawer-more"><a class="panel-link" href="#/me/${esc(tagPath(m.tag))}">클랜전 · 습격전 · 리그전 기록 보기 →</a></p>
    <h3 class="drawer-sec">// 운영 메모 <small class="muted">관리자 입력</small></h3>
    ${noteHtml}`;
}

export default async function members(root) {
  try {
    notes = await adminCall(getMemberNotes);
  } catch (e) {
    console.error(e);
    notes = null;
  }
  if (!admin.ok) return; // 불러오는 사이 인증이 풀렸으면 안내 화면이 대신 그려져 있어요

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
      <input type="search" id="q" placeholder="닉네임, 태그, 조합 검색" aria-label="검색" value="${esc(state.q)}">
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
    <dialog class="drawer" id="member-dlg" aria-labelledby="md-name"><div class="drawer-body" id="md-body"></div></dialog>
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
      for (const id of ['q', 'th', 'war', 'build']) root.querySelector(`#${id}`).value = state[id];
      draw();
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

  // ---------- 상세·메모 창: 카드를 누르면 열리고, 입력하면 자동 저장 ----------
  const dlg = root.querySelector('#member-dlg');
  const dlgBody = root.querySelector('#md-body');
  let cur = null; // 열려 있는 사람의 편집 상태
  let listStale = false; // 저장된 내용이 목록에 아직 안 그려졌는지

  const setStatus = (ctx, html, cls = 'muted') => {
    if (cur !== ctx) return;
    const el = dlgBody.querySelector('#md-status');
    if (el) {
      el.className = `drawer-status ${cls}`;
      el.innerHTML = html;
    }
  };

  // 저장 중에 또 바뀌면 끝난 뒤 한 번 더 저장해요
  function save(ctx) {
    clearTimeout(ctx.timer);
    ctx.timer = null;
    if (ctx.saving) {
      ctx.again = true;
      return ctx.saving;
    }
    const v = { combo: ctx.val.combo.trim(), memo: ctx.val.memo.trim() };
    if (v.combo === ctx.saved.combo && v.memo === ctx.saved.memo) return Promise.resolve();
    setStatus(ctx, '저장 중…');
    ctx.saving = (async () => {
      try {
        const at = await adminCall(() => saveMemberNote(ctx.tag, ctx.name, v.combo, v.memo));
        ctx.saved = v;
        if (notes) {
          if (v.combo || v.memo) notes[ctx.tag] = { player_tag: ctx.tag, ...v, updated_at: at };
          else delete notes[ctx.tag];
        }
        listStale = true;
        setStatus(ctx, `✓ 저장됨 · ${esc(dateTime(at))}`, 'stat-good');
      } catch (e) {
        console.error(e);
        setStatus(ctx, `저장하지 못했어요: ${esc(e.message)} <button type="button" class="link" id="md-retry">다시 저장</button>`, 'stat-bad');
      }
      ctx.saving = null;
      if (ctx.again) {
        ctx.again = false;
        return save(ctx);
      }
    })();
    return ctx.saving;
  }
  const flush = () => (cur ? save(cur) : Promise.resolve());

  function openDrawer(tag) {
    const m = store.memberByTag[tag];
    if (!m) return;
    flush();
    const n = notes?.[m.tag];
    cur = { tag: m.tag, name: m.name, saved: { combo: n?.combo || '', memo: n?.memo || '' }, val: { combo: n?.combo || '', memo: n?.memo || '' }, timer: null, saving: null, again: false };
    dlgBody.innerHTML = drawerHtml(m);
    if (!dlg.open) dlg.showModal();
    dlgBody.scrollTop = 0;
  }

  list.addEventListener('click', (e) => {
    const el = e.target.closest('[data-tag]');
    if (el) openDrawer(el.dataset.tag);
  });
  list.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('.mcard')) return;
    e.preventDefault();
    openDrawer(e.target.dataset.tag);
  });

  dlg.addEventListener('input', (e) => {
    if (!cur || !e.target.matches('#md-combo, #md-memo')) return;
    cur.val[e.target.id === 'md-combo' ? 'combo' : 'memo'] = e.target.value;
    const ctx = cur;
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(() => save(ctx), SAVE_DELAY);
    if (!ctx.saving) setStatus(ctx, '입력 중…');
  });
  // 칸을 벗어나면 기다리지 않고 바로 저장
  dlg.addEventListener('focusout', (e) => e.target.matches('#md-combo, #md-memo') && flush());
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg || e.target.closest('#md-close')) return dlg.close(); // 바깥(어두운 부분)을 눌러도 닫혀요
    if (e.target.closest('#md-retry')) return flush();
    if (e.target.closest('#md-reload') && cur) {
      const { tag } = cur;
      try {
        notes = await adminCall(getMemberNotes);
        listStale = true;
      } catch (err) {
        console.error(err);
      }
      if (cur?.tag === tag && dlg.open) openDrawer(tag);
    }
  });
  dlg.addEventListener('close', () => {
    flush().then(() => {
      if (listStale && !dlg.open && root.contains(list)) {
        listStale = false;
        draw();
      }
    });
  });
  // 탭을 닫거나 다른 앱으로 넘어갈 때도 남은 입력을 저장해요
  const onHide = () => document.visibilityState === 'hidden' && flush();
  document.addEventListener('visibilitychange', onHide);

  return () => {
    document.removeEventListener('visibilitychange', onHide);
    flush();
    cur = null;
    if (dlg.open) dlg.close();
  };
}
