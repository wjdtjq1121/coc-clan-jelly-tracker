import { store } from '../data.js';
import { esc, clanChip, thBadge, dots, tagPath, remaining, dateTime } from '../util.js';

const ui = { onlyLeft: false };

function raidCard(c) {
  const r = store.raids[c.tag];
  const head = (state) => `<header class="panel-head"><div>${clanChip(c)}</div>${state}</header>`;
  if (!r) return `<section class="panel war-card" style="--c:${esc(c.color)}">${head('')}<p class="muted">습격전 기록이 없어요.</p></section>`;

  const ongoing = r.state === 'ongoing';
  const byTag = new Map((r.members || []).map((m) => [m.tag, m]));
  // 현재 클랜원 + 참여했지만 지금은 클랜에 없는 사람
  const rows = store.members
    .filter((m) => m.clanTag === c.tag)
    .map((m) => ({ tag: m.tag, name: m.name, th: m.th, used: byTag.get(m.tag)?.attacks ?? 0, max: byTag.get(m.tag)?.limit ?? 6, inClan: true }));
  for (const m of r.members || []) if (!rows.some((x) => x.tag === m.tag)) rows.push({ tag: m.tag, name: m.name, th: null, used: m.attacks, max: m.limit, inClan: false });
  rows.sort((a, b) => a.used - b.used || (b.th || 0) - (a.th || 0));

  const used = rows.reduce((s, m) => s + m.used, 0);
  const joined = rows.filter((m) => m.used > 0).length;
  const zero = rows.filter((m) => m.inClan && m.used === 0).length;
  const shown = ui.onlyLeft ? rows.filter((m) => m.used < m.max) : rows;

  const list = shown
    .map((m) => `<li class="${m.used === 0 ? 'row-zero' : m.used < m.max ? 'row-part' : ''}">
      ${m.th ? thBadge(m.th) : '<span class="th mono muted">-</span>'}
      ${m.inClan ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : `${esc(m.name)} <small class="muted">(탈퇴)</small>`}
      <span class="spacer"></span>${dots(m.used, m.max)}</li>`)
    .join('');

  return `<section class="panel war-card" style="--c:${esc(c.color)}">
    ${head(`<span class="state state-${ongoing ? 'inWar' : 'warEnded'}">${ongoing ? '진행 중' : '종료'}</span>`)}
    <p class="war-sum"><span>참여 <b class="mono">${joined}명</b></span><span>공격 <b class="mono">${used}회</b></span>
      <span>0회 <b class="mono stat-bad">${zero}명</b></span>
      <span class="muted">${ongoing ? remaining(r.endTime) : `${dateTime(r.startTime)} ~ ${dateTime(r.endTime)}`}</span></p>
    <ul class="rows war-list">${list || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
  </section>`;
}

export default function raid(root) {
  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CAPITAL RAID · 공격 횟수</p><h1>습격전</h1>
      <p class="muted">이번 주(또는 가장 최근) 습격전에서 클랜원별로 공격을 몇 번 했는지 보여요. 기본 5회, 보너스 포함 최대 6회예요.</p></div>
    <label class="toggle"><input type="checkbox" id="only" ${ui.onlyLeft ? 'checked' : ''}> 공격 남은 사람만 보기</label>
    <div class="war-grid" id="raids"></div>`;
  const draw = () => {
    root.querySelector('#raids').innerHTML = store.clans.map(raidCard).join('');
  };
  root.querySelector('#only').addEventListener('change', (e) => ((ui.onlyLeft = e.target.checked), draw()));
  draw();
}
