import { store, loadSeason, seasonPlayers } from '../data.js';
import { esc, fmt, pct, clanChip, thBadge, dots, tagPath, normTag, ROLE, BUILD, HERO_KO, WAR_STATE, RESULT, remaining, debounce } from '../util.js';

const MY_KEY = 'my-tag';

const loose = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

function searchBox(root, hint = '') {
  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// MY PAGE · 스펙 · 클랜전 · 습격전 · 리그전</p><h1>내 정보</h1></div>
    ${hint}
    <section class="panel search-panel">
      <label for="who"><b>닉네임 또는 태그</b></label>
      <input id="who" type="search" placeholder="닉네임 일부 또는 #태그" autocomplete="off" autofocus>
      <p class="muted">특수문자와 띄어쓰기는 빼고 입력해도 돼요. 연합 ${store.clans.length}개 클랜 안에서만 찾아요.</p>
      <ul class="rows" id="hits"></ul>
    </section>`;
  const hits = root.querySelector('#hits');
  root.querySelector('#who').addEventListener(
    'input',
    debounce((e) => {
      const raw = e.target.value.trim();
      if (!raw) return (hits.innerHTML = '');
      const q = loose(raw);
      const tag = normTag(raw);
      const found = store.members.filter((m) => loose(m.name).includes(q) || m.tag === tag || (tag.length > 4 && m.tag.includes(tag.slice(1)))).slice(0, 20);
      hits.innerHTML = found.length
        ? found.map((m) => `<li><a href="#/me/${esc(tagPath(m.tag))}">${thBadge(m.th)} <b>${esc(m.name)}</b></a><small class="muted mono">${esc(m.tag)}</small><span class="spacer"></span>${clanChip(store.clanByTag[m.clanTag])}</li>`).join('')
        : `<li class="muted">"${esc(raw)}"와 맞는 클랜원이 없어요.</li>`;
    }),
  );
}

export default async function me(root, params) {
  const saved = localStorage.getItem(MY_KEY);
  if (!params[0]) {
    if (saved && store.memberByTag[saved]) {
      location.replace(`#/me/${tagPath(saved)}`);
      return;
    }
    searchBox(root);
    return;
  }
  const tag = normTag(params[0]);
  const m = store.memberByTag[tag];
  if (!m) {
    searchBox(root, `<p class="notice"><b class="mono">${esc(tag)}</b>는 지금 연합 클랜에 없는 태그예요. 탈퇴했거나 태그가 바뀌었을 수 있어요. 아래에서 다시 찾아 주세요.</p>`);
    return;
  }
  const c = store.clanByTag[m.clanTag];
  const isMine = saved === m.tag;

  const heroes = m.heroDetail
    .map((h) => {
      const pctV = h.cap ? (h.level / h.cap) * 100 : null;
      const tick = h.cap && h.prevCap ? `<i class="tick" style="left:${(h.prevCap / h.cap) * 100}%"></i>` : '';
      const cls = h.cap && h.level >= h.cap ? 'is-max' : h.prevCap && h.level < h.prevCap ? 'is-behind' : '';
      return `<li class="hero-row ${cls}"><span>${esc(HERO_KO[h.name] || h.name)}</span>
        <span class="bar-track">${pctV != null ? `<i style="width:${Math.min(100, pctV)}%"></i>` : ''}${tick}</span>
        <span class="mono">${h.level}${h.cap ? `<small class="muted">/${h.cap}</small>` : ''}</span></li>`;
    })
    .join('');

  // 클랜전
  const w = store.wars[m.clanTag];
  let warHtml;
  if (!w || !w.members) warHtml = `<p class="muted">${w?.state === 'private' ? WAR_STATE.private : '지금은 진행 중인 클랜전이 없어요.'}</p>`;
  else if (m.war?.out) warHtml = `<p class="muted">이번 클랜전(vs ${esc(w.opponent?.name)})에는 출전하지 않았어요.</p>`;
  else
    warHtml = `<div class="big-stat">${w.state === 'preparation' ? '<span class="muted">준비 중</span>' : dots(m.war.used, m.war.max)}</div>
      <p class="muted">vs ${esc(w.opponent?.name)} · ${WAR_STATE[w.state]}${w.state === 'inWar' ? ` · ${remaining(w.endTime)}` : ''}${m.war.stars ? ` · 획득 ★${m.war.stars}` : ''}</p>`;

  // 습격전
  const r = store.raids[m.clanTag];
  const raidHtml = r
    ? `<div class="big-stat">${dots(m.raid.used, m.raid.max)}</div><p class="muted">${r.state === 'ongoing' ? `진행 중 · ${remaining(r.endTime)}` : '최근 습격전 (종료)'}</p>`
    : '<p class="muted">습격전 기록이 없어요.</p>';

  // 리그전
  const seasonName = store.cwlSeasons[0];
  const season = await loadSeason(seasonName);
  let cwlHtml = '<p class="muted">저장된 리그전 기록이 없어요.</p>';
  if (season) {
    const players = seasonPlayers(season);
    const p = players.find((x) => x.tag === m.tag);
    const rounds = [];
    for (const [ct, e] of Object.entries(season.clans))
      for (const war of e.wars) {
        const mm = war.members.find((x) => x.tag === m.tag);
        if (mm) rounds.push({ ct, war, mm });
      }
    rounds.sort((a, b) => a.war.round - b.war.round);
    cwlHtml = p
      ? `<div class="tiles tiles-sm">
          <div class="tile"><span class="tile-label">연합 시즌 순위</span><b class="tile-value mono">${p.rank}<small>위 / ${players.length}</small></b></div>
          <div class="tile"><span class="tile-label">별</span><b class="tile-value mono">${p.stars}</b><span class="tile-sub">3성 ${p.three}회</span></div>
          <div class="tile"><span class="tile-label">공격</span><b class="tile-value mono">${p.attacks}/${p.rounds}</b><span class="tile-sub ${p.missed ? 'stat-bad' : ''}">미공격 ${p.missed}회</span></div>
          <div class="tile"><span class="tile-label">평균 파괴율</span><b class="tile-value mono">${pct(p.avgDestr)}</b><span class="tile-sub">방어로 내준 별 ${p.defStars}</span></div>
        </div>
        <div class="table-wrap"><table class="tbl tbl-sm"><thead><tr><th>라운드</th><th>클랜 · 상대</th><th class="r">내 순번</th><th>공격</th><th class="r">파괴율</th><th class="r">방어</th><th>결과</th></tr></thead><tbody>
        ${rounds
          .map(({ ct, war, mm }) => `<tr><td class="mono">${war.round}R</td><td>${clanChip(store.clanByTag[ct])} vs ${esc(war.opponent?.name)}</td>
            <td class="r mono">${mm.pos}</td>
            <td>${mm.attack ? `<span class="mono">${'★'.repeat(mm.attack.stars) || '☆'}</span> <small class="muted">→ ${mm.attack.targetPos ?? '?'}번</small>` : `<span class="${war.state === 'warEnded' ? 'stat-bad' : 'muted'}">${war.state === 'warEnded' ? '미공격' : '대기'}</span>`}</td>
            <td class="r mono">${mm.attack ? pct(mm.attack.destruction) : '-'}</td><td class="r mono">★${mm.defenseStars}</td>
            <td>${war.result ? RESULT[war.result] : WAR_STATE[war.state]}</td></tr>`)
          .join('')}</tbody></table></div>`
      : `<p class="muted">${esc(seasonName)} 시즌 출전 기록이 없어요.</p>`;
  }

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// MY PAGE</p>
      <div class="me-head">${thBadge(m.th)}<div><h1>${esc(m.name)}</h1><p class="muted"><span class="mono">${esc(m.tag)}</span> · ${clanChip(c)} · ${ROLE[m.role] || ''}</p></div></div>
      <div class="actions">
        <button id="save" class="btn ${isMine ? 'btn-on' : ''}">${isMine ? '✓ 내 계정으로 저장됨' : '이 기기에 내 계정으로 저장'}</button>
        <button id="copy" class="btn">내 페이지 링크 복사</button>
        <button id="other" class="btn btn-ghost">다른 사람 찾기</button>
      </div></div>
    <div class="dash-grid">
      <section class="panel"><header class="panel-head"><div><h2>내 스펙</h2><p class="muted">매시간 자동 갱신</p></div>
        ${m.build ? `<span class="badge badge-${m.build}">${BUILD[m.build]}</span>` : ''}</header>
        <div class="tiles tiles-sm">
          <div class="tile"><span class="tile-label">타운홀</span><b class="tile-value mono">${m.th}</b></div>
          <div class="tile"><span class="tile-label">영웅 진행률</span><b class="tile-value mono">${pct(m.heroPct)}</b>${m.heroDeficit > 0 ? `<span class="tile-sub stat-warn">이전 TH 최대보다 ${m.heroDeficit.toFixed(0)}% 부족</span>` : ''}</div>
          <div class="tile"><span class="tile-label">지원 보냄 / 받음</span><b class="tile-value mono">${fmt(m.donations)}<small>/${fmt(m.received)}</small></b></div>
          <div class="tile"><span class="tile-label">트로피 · 레벨</span><b class="tile-value mono">${fmt(m.trophies)}<small> · Lv${m.exp}</small></b><span class="tile-sub">전쟁 ${m.warPreference === 'in' ? '참여' : '불참'}</span></div>
        </div>
        <ul class="hero-list">${heroes}</ul>
        <p class="panel-note">막대의 흰 눈금은 이전 TH 최대 레벨이에요. 노란 막대는 그 눈금에 못 미친 영웅이에요.</p>
      </section>
      <section class="panel"><header class="panel-head"><div><h2>클랜전</h2><p class="muted">이번 전쟁 공격 횟수</p></div></header>${warHtml}</section>
      <section class="panel"><header class="panel-head"><div><h2>습격전</h2><p class="muted">이번 주 공격 횟수</p></div></header>${raidHtml}</section>
    </div>
    <section class="panel"><header class="panel-head"><div><h2>리그전 성적</h2><p class="muted">${esc(seasonName || '')} 시즌 · 별 → 3성 → 파괴율 → 방어 순</p></div></header>${cwlHtml}</section>`;

  root.querySelector('#save').addEventListener('click', () => {
    if (isMine) localStorage.removeItem(MY_KEY);
    else localStorage.setItem(MY_KEY, m.tag);
    me(root, params);
  });
  root.querySelector('#copy').addEventListener('click', async (e) => {
    try {
      await navigator.clipboard.writeText(location.href);
      e.target.textContent = '링크 복사됨';
    } catch {
      e.target.textContent = '복사하지 못했어요';
    }
  });
  root.querySelector('#other').addEventListener('click', () => {
    history.replaceState(null, '', '#/me');
    searchBox(root);
  });
}
