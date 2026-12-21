import { store } from '../data.js';
import { esc, clanChip, thBadge, dots, tagPath, remaining, dateTime, copyText, nagMessage } from '../util.js';

// 현재 클랜원 + 참여했지만 지금은 클랜에 없는 사람
function raidRows(c, r) {
  const byTag = new Map((r.members || []).map((m) => [m.tag, m]));
  // 끝난 습격전은 끝난 뒤에 들어온 사람을 미공격자로 세지 않아요
  const end = r.state === 'ongoing' ? Infinity : new Date(r.endTime).getTime();
  const rows = store.members
    .filter((m) => m.clanTag === c.tag && !(m.firstSeen && new Date(m.firstSeen).getTime() > end))
    .map((m) => ({ tag: m.tag, name: m.name, th: m.th, used: byTag.get(m.tag)?.attacks ?? 0, max: byTag.get(m.tag)?.limit ?? 6, inClan: true }));
  for (const m of r.members || []) if (!rows.some((x) => x.tag === m.tag)) rows.push({ tag: m.tag, name: m.name, th: null, used: m.attacks, max: m.limit, inClan: false });
  return rows.sort((a, b) => a.used - b.used || (b.th || 0) - (a.th || 0));
}

// 진행 중인 습격전에서 공격권이 남은 현재 클랜원 재촉 문구
function raidNag(c) {
  const r = store.raids[c.tag];
  if (!r || r.state !== 'ongoing') return null;
  const left = raidRows(c, r).filter((m) => m.inClan && m.used < m.max);
  return nagMessage(`🏰 [${c.name}] 습격전 공격 부탁드려요!`, remaining(r.endTime), left.map((m) => `${m.name} (${m.used}/${m.max})`));
}

const ui = { onlyLeft: false };

const rowHtml = (m) => `<li class="${m.used === 0 ? 'row-zero' : m.used < m.max ? 'row-part' : ''}">
  ${m.th ? thBadge(m.th) : '<span class="th mono muted">-</span>'}
  ${m.inClan ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : `${esc(m.name)} <small class="muted">(탈퇴)</small>`}
  <span class="spacer"></span>${dots(m.used, m.max)}</li>`;

// 새 습격전이 시작된 뒤에도 지난 회차 미공격자를 볼 수 있어요
function lastBlock(c, r) {
  const l = r.last;
  // 아무도 참여하지 않은 회차(그 주에 이 클랜에서 습격전을 안 돈 경우)는 전원 미공격으로 보이지 않게 빼요
  if (!l?.members?.length) return '';
  const left = raidRows(c, l).filter((m) => m.inClan && m.used < m.max);
  return `<details class="round last-war">
    <summary><b>지난 습격전</b><span class="ellipsis muted">${dateTime(l.startTime)} ~ ${dateTime(l.endTime)}</span>
      <span class="mono ${left.length ? 'stat-bad' : 'stat-good'}">미공격 ${left.length}명</span></summary>
    <p class="war-sum"><span>0회 <b class="mono stat-bad">${left.filter((m) => m.used === 0).length}명</b></span><span class="muted">지금 클랜에 있는 사람 기준</span></p>
    <ul class="rows war-list">${left.map(rowHtml).join('') || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
  </details>`;
}

function raidCard(c) {
  const r = store.raids[c.tag];
  const head = (state) => `<header class="panel-head"><div>${clanChip(c)}</div>${state}</header>`;
  if (!r) return `<section class="panel war-card" style="--c:${esc(c.color)}">${head('')}<p class="muted">습격전 기록이 없어요.</p></section>`;

  const ongoing = r.state === 'ongoing';
  const rows = raidRows(c, r);
  const nag = ongoing ? raidNag(c) : null;

  const used = rows.reduce((s, m) => s + m.used, 0);
  const joined = rows.filter((m) => m.used > 0).length;
  const zero = rows.filter((m) => m.inClan && m.used === 0).length;
  const shown = ui.onlyLeft ? rows.filter((m) => m.used < m.max) : rows;

  const list = shown.map(rowHtml).join('');

  return `<section class="panel war-card" style="--c:${esc(c.color)}">
    ${head(`<span class="state state-${ongoing ? 'inWar' : 'warEnded'}">${ongoing ? '진행 중' : '종료'}</span>`)}
    ${ongoing ? `<div class="nag-line">${nag ? `<button type="button" class="btn btn-sm nag-btn" data-nag="${esc(c.tag)}">미공격 클랜원 재촉 복사</button>` : '<span class="badge badge-full">모두 공격 완료</span>'}</div>` : ''}
    <p class="war-sum"><span>참여 <b class="mono">${joined}명</b></span><span>공격 <b class="mono">${used}회</b></span>
      <span>0회 <b class="mono stat-bad">${zero}명</b></span>
      <span class="muted">${ongoing ? remaining(r.endTime) : `${dateTime(r.startTime)} ~ ${dateTime(r.endTime)}`}</span></p>
    <ul class="rows war-list">${list || '<li class="muted">모두 공격을 마쳤어요.</li>'}</ul>
    ${lastBlock(c, r)}
  </section>`;
}

export default function raid(root) {
  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CAPITAL RAID · 공격 횟수</p><h1>습격전</h1>
      <p class="muted">이번 주(또는 가장 최근) 습격전에서 클랜원별로 공격을 몇 번 했는지 보여요. 기본 5회, 보너스 포함 최대 6회예요.</p></div>
    <div class="toolbar"><label class="toggle"><input type="checkbox" id="only" ${ui.onlyLeft ? 'checked' : ''}> 공격 남은 사람만 보기</label>
      <span class="spacer"></span><button type="button" class="btn nag-btn" data-nag="all">전체 클랜 미공격 재촉 복사</button></div>
    <div class="war-grid" id="raids"></div>`;
  root.onclick = (e) => {
    const b = e.target.closest('[data-nag]');
    if (!b) return;
    const list = b.dataset.nag === 'all' ? store.clans : store.clans.filter((c) => c.tag === b.dataset.nag);
    const text = list.map(raidNag).filter(Boolean).join('\n\n────────\n\n');
    if (!text) return alert('지금 공격이 남은 진행 중인 습격전이 없어요.');
    copyText(text, b);
  };
  const draw = () => {
    root.querySelector('#raids').innerHTML = store.clans.map(raidCard).join('');
  };
  root.querySelector('#only').addEventListener('change', (e) => ((ui.onlyLeft = e.target.checked), draw()));
  draw();
}
