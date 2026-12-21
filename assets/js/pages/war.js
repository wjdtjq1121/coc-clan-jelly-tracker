import { store } from '../data.js';
import { esc, clanChip, thBadge, dots, tagPath, WAR_STATE, remaining, dateTime, dateFull, timeAgo, pct, copyText, nagMessage } from '../util.js';

// 진행 중인 클랜전에서 공격권이 남은 사람 재촉 문구
function warNag(c) {
  const w = store.wars[c.tag];
  if (!w?.members || w.state !== 'inWar') return null;
  const per = w.attacksPerMember ?? 2;
  const left = w.members.filter((m) => m.attacks < per);
  return nagMessage(
    `⚔️ [${c.name}] 클랜전 공격 부탁드려요!`,
    `vs ${w.opponent?.name ?? ''} · ${remaining(w.endTime)}`,
    left.map((m) => `${m.name} (${m.attacks}/${per})`),
  );
}

const nagButton = (c, text, live) =>
  live
    ? text
      ? `<button type="button" class="btn btn-sm nag-btn" data-nag="${esc(c.tag)}">미공격 클랜원 재촉 복사</button>`
      : '<span class="badge badge-full">모두 공격 완료</span>'
    : '';

const ui = { onlyLeft: false };

// 직전(끝난) 전쟁: 동기화가 남겨 둔 기록만 써요.
// (전쟁 기록 보관함은 종료 화면이 잡힌 전쟁만 있어서, 더 예전 전쟁이 직전 전쟁처럼 보일 수 있어요)
const lastWar = (c, w) => (w?.last?.members || w?.last?.missing ? w.last : null);

const memberRow = (w, per) => (m) => {
  const mem = store.memberByTag[m.tag];
  const cls = w.state !== 'preparation' && m.attacks < per ? (m.attacks === 0 ? 'row-zero' : 'row-part') : '';
  return `<li class="${cls}"><span class="mono muted pos">${m.pos ?? ''}</span>${thBadge(m.th)}
    ${mem ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : esc(m.name)}
    <span class="spacer"></span>${w.state === 'preparation' ? '<span class="muted">준비 중</span>' : dots(m.attacks, per)}</li>`;
};

// 끝난 직전 전쟁의 미공격자. 진행 중인 전쟁이 없으면 펼쳐서 보여요
function lastBlock(c, w) {
  if (w?.state === 'warEnded') return ''; // 지금 카드가 이미 끝난 전쟁이에요
  const l = lastWar(c, w);
  if (!l) return '';
  // 언제 끝난 전쟁인지 접혀 있어도 보이게 둘째 줄에 날짜를 적어요
  const head = `<b>직전 전쟁</b><span class="ellipsis muted">vs ${esc(l.opponent?.name)}</span>${l.stars != null ? `<span class="mono">★${l.stars}:${l.opponent?.stars ?? 0}</span>` : ''}`;
  const when = `<small class="last-when"><b>${dateFull(l.endTime)}</b> 종료 · ${timeAgo(l.endTime)}</small>`;
  // 개인별 기록을 못 받은 전쟁: 예전 전쟁을 대신 보여 주지 않고 결과만 알려요
  // 아주 오래전 전쟁의 '기록 없음' 은 굳이 띄우지 않아요
  if (l.missing && Date.now() - new Date(l.endTime).getTime() > 14 * 864e5) return '';
  if (l.missing)
    return `<details class="round last-war" ${w?.state === 'inWar' ? '' : 'open'}><summary>${head}<span class="muted">기록 없음</span>${when}</summary>
      <p class="panel-note">이 전쟁은 끝나는 순간의 개인별 공격 기록을 받지 못해서 미공격자를 알 수 없어요.${l.attacksUsed != null && l.teamSize ? ` 전체 공격은 ${l.attacksUsed}/${l.teamSize * (l.attacksPerMember ?? 2)}회였어요.` : ''}</p></details>`;
  const per = l.attacksPerMember ?? 2;
  const notDone = l.members.filter((m) => m.attacks < per);
  const used = l.members.reduce((s, m) => s + m.attacks, 0);
  return `<details class="round last-war" ${w?.state === 'inWar' ? '' : 'open'}>
    <summary>${head}
      <span class="mono ${notDone.length ? 'stat-bad' : 'stat-good'}">미공격 ${notDone.length}명</span>${when}</summary>
    <p class="war-sum"><span>공격 <b class="mono">${used}/${l.members.length * per}</b></span>
      <span>0회 <b class="mono stat-bad">${l.members.filter((m) => m.attacks === 0).length}명</b></span></p>
    <ul class="rows war-list">${notDone.map(memberRow(l, per)).join('') || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
    <p class="panel-note">${l.partial ? `종료 전 마지막으로 받은 기록${l.snapshotAt ? `(${dateTime(l.snapshotAt)})` : ''} 기준이라, 그 뒤에 한 막판 공격은 빠졌을 수 있어요.` : '전쟁이 끝난 뒤의 확정 기록이에요.'}</p>
  </details>`;
}

function warCard(c) {
  const w = store.wars[c.tag];
  if (!w || !w.members) {
    const msg = w?.state === 'private'
      ? '클랜 전쟁 기록이 비공개라 볼 수 없어요. 게임에서 클랜 설정 → 전쟁 기록 공개를 켜 주세요.'
      : '지금은 진행 중인 클랜전이 없어요.';
    return `<section class="panel war-card" style="--c:${esc(c.color)}">
      <header class="panel-head"><div>${clanChip(c)}</div><span class="state">${WAR_STATE[w?.state] || '전쟁 없음'}</span></header>
      <p class="muted">${msg}</p>
      ${lastBlock(c, w)}
    </section>`;
  }
  const per = w.attacksPerMember ?? 2;
  const used = w.members.reduce((s, m) => s + m.attacks, 0);
  const max = w.members.length * per;
  const notDone = w.members.filter((m) => m.attacks < per);
  const zero = w.members.filter((m) => m.attacks === 0).length;
  const rows = (ui.onlyLeft ? notDone : w.members).map(memberRow(w, per)).join('');
  const time = w.state === 'preparation' ? `시작 ${dateFull(w.startTime)}` : w.state === 'inWar' ? remaining(w.endTime) : `${dateFull(w.endTime)} 종료 · ${timeAgo(w.endTime)}`;
  // 저장된 기록은 아직 예전 상태인데 시각으로는 이미 넘어간 전쟁
  const stale = !w.stale ? '' : `<p class="panel-note stale-note">${w.state === 'warEnded'
    ? `전쟁 시간이 끝났어요. 아래는 마지막 동기화(${timeAgo(store.meta?.updatedAt)}) 때 기록이라, 그 뒤의 막판 공격과 새로 시작한 전쟁은 다음 동기화 때 반영돼요.`
    : `전쟁이 시작됐어요. 공격 기록은 다음 동기화 때부터 보여요 (마지막 동기화 ${timeAgo(store.meta?.updatedAt)}).`}</p>`;
  return `<section class="panel war-card" style="--c:${esc(c.color)}">
    <header class="panel-head"><div>${clanChip(c)} <span class="muted">vs</span> <b>${esc(w.opponent?.name)}</b></div>
      <span class="state state-${esc(w.state)}">${WAR_STATE[w.state] || esc(w.state)}${w.stale && w.state === 'warEnded' ? ' · 갱신 대기' : ''}</span></header>
    ${stale}
    <div class="war-score">
      <div><b class="mono">★ ${w.stars}</b><small class="mono muted">${pct(w.destruction, 1)}</small></div>
      <span class="muted">${w.teamSize}:${w.teamSize}</span>
      <div><b class="mono">★ ${w.opponent?.stars ?? 0}</b><small class="mono muted">${pct(w.opponent?.destruction, 1)}</small></div>
    </div>
    <div class="nag-line">${nagButton(c, warNag(c), w.state === 'inWar' && !w.stale)}</div>
    <p class="war-sum"><span>공격 <b class="mono">${used}/${max}</b></span>
      ${w.state !== 'preparation' ? `<span>미완료 <b class="mono stat-warn">${notDone.length}명</b></span><span>0회 <b class="mono stat-bad">${zero}명</b></span>` : ''}
      <span class="muted">${time}</span></p>
    <ul class="rows war-list">${rows || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
    ${lastBlock(c, w)}
  </section>`;
}

export default function war(root) {
  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CLAN WAR · 공격 횟수</p><h1>클랜전</h1>
      <p class="muted">진행 중인 일반 클랜전에서 클랜원별로 공격을 몇 번 했는지 보여요. 전쟁이 끝나는 시각에 맞춰 확정 기록을 받아 두고, 다음 전쟁이 끝날 때까지 직전 전쟁의 미공격자를 보여요. 리그전은 리그전 메뉴에서 볼 수 있어요.</p></div>
    <div class="toolbar"><label class="toggle"><input type="checkbox" id="only" ${ui.onlyLeft ? 'checked' : ''}> 공격 남은 사람만 보기</label>
      <span class="spacer"></span><button type="button" class="btn nag-btn" data-nag="all">전체 클랜 미공격 재촉 복사</button></div>
    <div class="war-grid" id="wars"></div>`;
  root.onclick = (e) => {
    const b = e.target.closest('[data-nag]');
    if (!b) return;
    const list = b.dataset.nag === 'all' ? store.clans : store.clans.filter((c) => c.tag === b.dataset.nag);
    const text = list.map(warNag).filter(Boolean).join('\n\n────────\n\n');
    if (!text) return alert('지금 공격이 남은 진행 중인 클랜전이 없어요.');
    copyText(text, b);
  };
  const draw = () => {
    root.querySelector('#wars').innerHTML = store.clans.map(warCard).join('');
  };
  root.querySelector('#only').addEventListener('change', (e) => ((ui.onlyLeft = e.target.checked), draw()));
  draw();
}
