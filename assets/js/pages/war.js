import { store } from '../data.js';
import { esc, clanChip, thBadge, dots, tagPath, WAR_STATE, remaining, dateTime, pct } from '../util.js';

const ui = { onlyLeft: false };

function warCard(c) {
  const w = store.wars[c.tag];
  if (!w || !w.members) {
    const last = w?.last;
    const msg = w?.state === 'private'
      ? '클랜 전쟁 기록이 비공개라 볼 수 없어요. 게임에서 클랜 설정 → 전쟁 기록 공개를 켜 주세요.'
      : '지금은 진행 중인 클랜전이 없어요.';
    return `<section class="panel war-card" style="--c:${esc(c.color)}">
      <header class="panel-head"><div>${clanChip(c)}</div><span class="state">${WAR_STATE[w?.state] || '전쟁 없음'}</span></header>
      <p class="muted">${msg}</p>
      ${last ? `<p class="muted">직전 전쟁: vs ${esc(last.opponent?.name)} · <span class="mono">★${last.stars}:${last.opponent?.stars}</span> · 공격 ${last.members.reduce((s, m) => s + m.attacks, 0)}/${last.members.length * (last.attacksPerMember ?? 2)}</p>` : ''}
    </section>`;
  }
  const per = w.attacksPerMember ?? 2;
  const used = w.members.reduce((s, m) => s + m.attacks, 0);
  const max = w.members.length * per;
  const notDone = w.members.filter((m) => m.attacks < per);
  const zero = w.members.filter((m) => m.attacks === 0).length;
  const rows = (ui.onlyLeft ? notDone : w.members)
    .map((m) => {
      const mem = store.memberByTag[m.tag];
      const cls = w.state !== 'preparation' && m.attacks < per ? (m.attacks === 0 ? 'row-zero' : 'row-part') : '';
      return `<li class="${cls}"><span class="mono muted pos">${m.pos}</span>${thBadge(m.th)}
        ${mem ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : esc(m.name)}
        <span class="spacer"></span>${w.state === 'preparation' ? '<span class="muted">준비 중</span>' : dots(m.attacks, per)}</li>`;
    })
    .join('');
  const time = w.state === 'preparation' ? `시작 ${dateTime(w.startTime)}` : w.state === 'inWar' ? remaining(w.endTime) : `종료 ${dateTime(w.endTime)}`;
  return `<section class="panel war-card" style="--c:${esc(c.color)}">
    <header class="panel-head"><div>${clanChip(c)} <span class="muted">vs</span> <b>${esc(w.opponent?.name)}</b></div>
      <span class="state state-${esc(w.state)}">${WAR_STATE[w.state] || esc(w.state)}</span></header>
    <div class="war-score">
      <div><b class="mono">★ ${w.stars}</b><small class="mono muted">${pct(w.destruction, 1)}</small></div>
      <span class="muted">${w.teamSize}:${w.teamSize}</span>
      <div><b class="mono">★ ${w.opponent?.stars ?? 0}</b><small class="mono muted">${pct(w.opponent?.destruction, 1)}</small></div>
    </div>
    <p class="war-sum"><span>공격 <b class="mono">${used}/${max}</b></span>
      ${w.state !== 'preparation' ? `<span>미완료 <b class="mono stat-warn">${notDone.length}명</b></span><span>0회 <b class="mono stat-bad">${zero}명</b></span>` : ''}
      <span class="muted">${time}</span></p>
    <ul class="rows war-list">${rows || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
  </section>`;
}

export default function war(root) {
  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CLAN WAR · 공격 횟수</p><h1>클랜전</h1>
      <p class="muted">진행 중인 일반 클랜전에서 클랜원별로 공격을 몇 번 했는지 보여요. 리그전은 리그전 메뉴에서 볼 수 있어요.</p></div>
    <label class="toggle"><input type="checkbox" id="only" ${ui.onlyLeft ? 'checked' : ''}> 공격 남은 사람만 보기</label>
    <div class="war-grid" id="wars"></div>`;
  const draw = () => {
    root.querySelector('#wars').innerHTML = store.clans.map(warCard).join('');
  };
  root.querySelector('#only').addEventListener('change', (e) => ((ui.onlyLeft = e.target.checked), draw()));
  draw();
}
