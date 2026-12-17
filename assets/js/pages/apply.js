import { store } from '../data.js';
import { getVotes, castVote, getRosterConfig, targetSeason, manualTag, isManualTag } from '../db.js';
import { esc, clanChip, thBadge, normTag, debounce, timeAgo } from '../util.js';

const MY_KEY = 'my-tag';
const loose = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const monthLabel = (season) => `${season.slice(0, 4)}년 ${Number(season.slice(5, 7))}월`;

export default async function apply(root) {
  const season = targetSeason();
  root.innerHTML = '<p class="empty">참여 현황을 불러오는 중이에요.</p>';
  let votes, cfg;
  try {
    [votes, cfg] = await Promise.all([getVotes(season), getRosterConfig(season)]);
  } catch (e) {
    root.innerHTML = `<p class="empty">참여 현황을 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  const ui = { q: '', manualOpen: false };
  const rosterClans = cfg.clans.map((r) => store.clanByTag[r.tag]).filter(Boolean);

  const badge = (v) =>
    v?.vote === 'in' ? '<span class="badge badge-full">참여</span>' : v?.vote === 'out' ? '<span class="badge badge-out">불참</span>' : '<span class="badge">미응답</span>';

  const row = (m) => {
    const v = votes[m.tag];
    return `<li class="apply-row" data-tag="${esc(m.tag)}">
      ${thBadge(m.th)}<div class="apply-name"><b>${esc(m.name)}</b><small class="muted mono">${esc(m.tag)}</small></div>
      ${clanChip(store.clanByTag[m.clanTag])}${badge(v)}<span class="spacer"></span>
      <button class="btn btn-in ${v?.vote === 'in' ? 'btn-on' : ''}" data-vote="in">참여</button>
      <button class="btn btn-out ${v?.vote === 'out' ? 'btn-off' : ''}" data-vote="out">불참</button>
      ${v ? `<small class="muted vote-time">${v.source === 'admin' ? '관리자 입력 · ' : ''}${timeAgo(v.updated_at)}</small>` : ''}
    </li>`;
  };

  // 클랜별 명단: 누르면 참여, 이미 참여면 한 번 더 확인 후 불참
  const clanBoard = () =>
    rosterClans
      .map((c) => {
        const ms = store.members.filter((m) => m.clanTag === c.tag).sort((a, b) => (b.th || 0) - (a.th || 0) || a.name.localeCompare(b.name, 'ko'));
        const inN = ms.filter((m) => votes[m.tag]?.vote === 'in').length;
        return `<section class="panel clan-board" style="--c:${esc(c.color)}">
          <header class="panel-head"><div>${clanChip(c)}</div><span class="mono muted">참여 ${inN}/${ms.length}</span></header>
          <div class="pick-list">${ms
            .map((m) => {
              const v = votes[m.tag]?.vote;
              return `<button type="button" class="pick ${v === 'in' ? 'is-in' : v === 'out' ? 'is-out' : ''}" data-pick="${esc(m.tag)}" title="${esc(m.name)} ${v === 'in' ? '참여 중 (누르면 불참)' : '누르면 참여'}">
                <span class="mono th-mini">${m.th}</span><span class="pick-name">${esc(m.name)}</span><span class="pick-mark" aria-hidden="true">${v === 'in' ? '✓' : v === 'out' ? '✕' : '+'}</span></button>`;
            })
            .join('')}</div>
        </section>`;
      })
      .join('');

  const manualList = () => {
    const list = Object.values(votes).filter((v) => isManualTag(v.player_tag));
    if (!list.length) return '';
    return `<section class="panel"><header class="panel-head"><div><h2>수동으로 추가된 참여자</h2><p class="muted">닉네임 검색이 안 돼서 직접 추가한 사람이에요.</p></div></header>
      <ul class="rows">${list
        .map((v) => `<li data-tag="${esc(v.player_tag)}" data-name="${esc(v.player_name)}"><b>${esc(v.player_name)}</b>${badge(v)}<span class="spacer"></span>
          <button class="btn btn-sm btn-in ${v.vote === 'in' ? 'btn-on' : ''}" data-vote="in">참여</button><button class="btn btn-sm btn-out ${v.vote === 'out' ? 'btn-off' : ''}" data-vote="out">불참</button>
          <small class="muted">${timeAgo(v.updated_at)}</small></li>`)
        .join('')}</ul></section>`;
  };

  const draw = () => {
    const all = Object.values(votes);
    const inN = all.filter((v) => v.vote === 'in').length;
    const outN = all.filter((v) => v.vote === 'out').length;
    const mine = store.memberByTag[localStorage.getItem(MY_KEY)];
    const raw = ui.q.trim();
    let hits = [];
    if (raw) {
      const q = loose(raw);
      const tag = normTag(raw);
      hits = store.members.filter((m) => loose(m.name).includes(q) || m.tag === tag || (tag.length > 4 && m.tag.includes(tag.slice(1)))).slice(0, 20);
    }
    root.querySelector('#summary').innerHTML = `참여 <b class="mono stat-good">${inN}</b>명 · 불참 <b class="mono">${outN}</b>명`;
    root.querySelector('#mine').innerHTML = mine ? `<p class="muted">내 계정</p><ul class="rows">${row(mine)}</ul>` : '';
    root.querySelector('#hits').innerHTML = raw
      ? hits.length
        ? hits.map(row).join('')
        : `<li class="muted">"${esc(raw)}"와 맞는 클랜원이 없어요. 아래 명단에서 찾거나 수동으로 추가해 주세요.</li>`
      : '';
    root.querySelector('#manual-form').hidden = !ui.manualOpen;
    root.querySelector('#boards').innerHTML = clanBoard();
    root.querySelector('#manual-list').innerHTML = manualList();
  };

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CWL · 참여 신청</p><h1>${monthLabel(season)} 리그전 참여 신청</h1>
      <p class="muted">내 닉네임이나 태그를 검색하거나, 아래 클랜 명단에서 내 이름을 눌러 주세요. 언제든 바꿀 수 있어요.</p>
      <p id="summary" class="apply-summary"></p></div>
    <section class="panel search-panel">
      <div id="mine"></div>
      <label for="who"><b>닉네임 또는 태그</b></label>
      <input id="who" type="search" placeholder="닉네임 일부 또는 #태그" autocomplete="off">
      <p class="muted">특수문자와 띄어쓰기는 빼고 입력해도 돼요. 다른 사람 것은 누르지 말아 주세요. 바꾼 기록이 남아요.</p>
      <ul class="rows" id="hits"></ul>
      <div class="manual-line"><span class="muted">닉네임 검색이 안되요.</span><button type="button" class="btn btn-sm" id="manual-toggle">수동 추가</button></div>
      <form id="manual-form" class="manual-form" hidden>
        <input id="manual-name" type="text" maxlength="30" placeholder="게임 닉네임 그대로 입력" aria-label="수동 추가할 닉네임" required>
        <button class="btn btn-primary" type="submit">참여로 추가</button>
      </form>
      <p class="toast" id="toast" role="status"></p>
    </section>
    <h2 class="section-title">클랜별 명단에서 누르기</h2>
    <p class="muted section-sub">이름을 누르면 참여로 저장돼요. 이미 참여(✓)인 이름을 누르면 불참으로 바꿀지 물어봐요.</p>
    <div class="board-grid" id="boards"></div>
    <div id="manual-list"></div>`;

  const toast = root.querySelector('#toast');
  const say = (t) => {
    toast.textContent = t;
  };

  async function vote(tag, name, v, btn) {
    if (btn) btn.disabled = true;
    try {
      await castVote(season, tag, name, v);
      votes[tag] = { player_tag: tag, player_name: name, vote: v, source: 'self', updated_at: new Date().toISOString() };
      if (!isManualTag(tag) && !localStorage.getItem(MY_KEY)) localStorage.setItem(MY_KEY, tag);
      say(`${name}: ${v === 'in' ? '참여' : '불참'}으로 저장했어요.`);
    } catch (err) {
      say(`저장하지 못했어요: ${err.message}`);
    }
    draw();
  }

  root.querySelector('#who').addEventListener('input', debounce((e) => ((ui.q = e.target.value), draw())));
  root.querySelector('#manual-toggle').addEventListener('click', () => {
    ui.manualOpen = !ui.manualOpen;
    draw();
    if (ui.manualOpen) root.querySelector('#manual-name').focus();
  });
  root.querySelector('#manual-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#manual-name');
    const name = input.value.trim();
    if (!name) return;
    // 이미 있는 이름이면 그걸 써요
    const existing = Object.values(votes).find((v) => isManualTag(v.player_tag) && loose(v.player_name) === loose(name));
    const member = store.members.find((m) => loose(m.name) === loose(name));
    if (member) {
      say(`"${member.name}"은 클랜원 명단에 있어요. 검색 결과나 아래 명단에서 눌러 주세요.`);
      ui.q = member.name;
      root.querySelector('#who').value = member.name;
      draw();
      return;
    }
    await vote(existing?.player_tag || manualTag(), name, 'in');
    input.value = '';
    ui.manualOpen = false;
    draw();
  });
  root.onclick = async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const m = store.memberByTag[pick.dataset.pick];
      if (votes[m.tag]?.vote === 'in') {
        if (confirm(`${m.name}님은 참여로 되어 있어요. 불참으로 바꿀까요?`)) await vote(m.tag, m.name, 'out', pick);
      } else await vote(m.tag, m.name, 'in', pick);
      return;
    }
    const btn = e.target.closest('[data-vote]');
    if (!btn) return;
    const li = btn.closest('[data-tag]');
    const tag = li.dataset.tag;
    const name = store.memberByTag[tag]?.name || li.dataset.name || votes[tag]?.player_name || '';
    await vote(tag, name, btn.dataset.vote, btn);
  };
  draw();
}
