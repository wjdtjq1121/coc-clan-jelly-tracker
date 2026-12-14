import { store } from '../data.js';
import { getVotes, castVote, targetSeason } from '../db.js';
import { esc, clanChip, thBadge, normTag, debounce, timeAgo } from '../util.js';

const MY_KEY = 'my-tag';
const loose = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const monthLabel = (season) => `${season.slice(0, 4)}년 ${Number(season.slice(5, 7))}월`;

export default async function apply(root) {
  const season = targetSeason();
  root.innerHTML = '<p class="empty">참여 현황을 불러오는 중이에요.</p>';
  let votes;
  try {
    votes = await getVotes(season);
  } catch (e) {
    root.innerHTML = `<p class="empty">참여 현황을 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  const ui = { q: '' };

  const row = (m) => {
    const v = votes[m.tag];
    const state = v?.vote === 'in' ? '<span class="badge badge-full">참여</span>' : v?.vote === 'out' ? '<span class="badge badge-out">불참</span>' : '<span class="badge">미응답</span>';
    return `<li class="apply-row" data-tag="${esc(m.tag)}">
      ${thBadge(m.th)}<div class="apply-name"><b>${esc(m.name)}</b><small class="muted mono">${esc(m.tag)}</small></div>
      ${clanChip(store.clanByTag[m.clanTag])}${state}<span class="spacer"></span>
      <button class="btn btn-in ${v?.vote === 'in' ? 'btn-on' : ''}" data-vote="in">참여</button>
      <button class="btn btn-out ${v?.vote === 'out' ? 'btn-off' : ''}" data-vote="out">불참</button>
      ${v ? `<small class="muted vote-time">${v.source === 'admin' ? '관리자 입력 · ' : ''}${timeAgo(v.updated_at)}</small>` : ''}
    </li>`;
  };

  const draw = () => {
    const inN = Object.values(votes).filter((v) => v.vote === 'in').length;
    const outN = Object.values(votes).filter((v) => v.vote === 'out').length;
    const mine = store.memberByTag[localStorage.getItem(MY_KEY)];
    const raw = ui.q.trim();
    let hits = [];
    if (raw) {
      const q = loose(raw);
      const tag = normTag(raw);
      hits = store.members.filter((m) => loose(m.name).includes(q) || m.tag === tag || (tag.length > 4 && m.tag.includes(tag.slice(1)))).slice(0, 20);
    }
    root.querySelector('#summary').innerHTML = `참여 <b class="mono stat-good">${inN}</b>명 · 불참 <b class="mono">${outN}</b>명 · 미응답 <b class="mono">${store.members.length - inN - outN}</b>명`;
    root.querySelector('#mine').innerHTML = mine ? `<p class="muted">내 계정</p><ul class="rows">${row(mine)}</ul>` : '';
    root.querySelector('#hits').innerHTML = raw
      ? hits.length
        ? hits.map(row).join('')
        : `<li class="muted">"${esc(raw)}"와 맞는 클랜원이 없어요. 연합 ${store.clans.length}개 클랜 안에서만 찾아요.</li>`
      : '';
  };

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CWL · 참여 신청</p><h1>${monthLabel(season)} 리그전 참여 신청</h1>
      <p class="muted">내 닉네임이나 태그를 검색해서 참여 또는 불참을 눌러 주세요. 언제든 바꿀 수 있어요.</p>
      <p id="summary" class="apply-summary"></p></div>
    <section class="panel search-panel">
      <div id="mine"></div>
      <label for="who"><b>닉네임 또는 태그</b></label>
      <input id="who" type="search" placeholder="닉네임 일부 또는 #태그" autocomplete="off">
      <p class="muted">특수문자와 띄어쓰기는 빼고 입력해도 돼요. 다른 사람 것은 누르지 말아 주세요. 바꾼 기록이 남아요.</p>
      <ul class="rows" id="hits"></ul>
      <p class="toast" id="toast" role="status"></p>
    </section>`;

  const toast = root.querySelector('#toast');
  root.querySelector('#who').addEventListener('input', debounce((e) => ((ui.q = e.target.value), draw())));
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-vote]');
    if (!btn) return;
    const tag = btn.closest('[data-tag]').dataset.tag;
    const m = store.memberByTag[tag];
    btn.disabled = true;
    try {
      await castVote(season, tag, m.name, btn.dataset.vote);
      votes[tag] = { player_tag: tag, player_name: m.name, vote: btn.dataset.vote, source: 'self', updated_at: new Date().toISOString() };
      if (!localStorage.getItem(MY_KEY)) localStorage.setItem(MY_KEY, tag);
      toast.textContent = `${m.name}: ${btn.dataset.vote === 'in' ? '참여' : '불참'}으로 저장했어요.`;
    } catch (err) {
      toast.textContent = `저장하지 못했어요: ${err.message}`;
    }
    draw();
  });
  draw();
}
