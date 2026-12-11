import { store, loadSeason, seasonPlayers, clanSeasonSummary } from '../data.js';
import { esc, clanChip, thBadge, tagPath, pct, WAR_STATE, RESULT, LEAGUE_KO } from '../util.js';

const ui = { season: null, clan: 'all' };

const stars = (n) => `<span class="stars mono">${'★'.repeat(n)}<span class="off">${'★'.repeat(3 - n)}</span></span>`;

function roundDetail(w) {
  return `<table class="tbl tbl-sm"><thead><tr><th>#</th><th>닉네임</th><th>공격 대상</th><th>별</th><th class="r">파괴율</th><th class="r">방어</th></tr></thead><tbody>
    ${w.members
      .map((m) => `<tr class="${!m.attack && w.state === 'warEnded' ? 'row-zero' : ''}">
        <td class="mono muted">${m.pos}</td>
        <td>${thBadge(m.th)} ${store.memberByTag[m.tag] ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : esc(m.name)}</td>
        <td class="mono">${m.attack ? `${m.attack.targetPos ?? '?'}번 (TH${m.attack.targetTh ?? '?'})` : `<span class="muted">${w.state === 'warEnded' ? '미공격' : '아직 공격 안 함'}</span>`}</td>
        <td>${m.attack ? stars(m.attack.stars) : '-'}</td>
        <td class="r mono">${m.attack ? pct(m.attack.destruction) : '-'}</td>
        <td class="r mono">★${m.defenseStars}</td></tr>`)
      .join('')}</tbody></table>`;
}

function clanPanel(c, entry) {
  const s = clanSeasonSummary(entry);
  const rounds = entry.wars
    .map((w) => {
      const atk = w.members.filter((m) => m.attack).length;
      return `<details class="round">
        <summary><span class="mono muted">${w.round}R</span><span class="ellipsis">vs ${esc(w.opponent?.name)}</span>
          <span class="mono">★${w.stars ?? 0}:${w.opponent?.stars ?? 0}</span>
          <span class="mono muted">공격 ${atk}/${w.members.length}</span>
          <span class="state state-${w.result ? `res-${w.result}` : w.state}">${w.result ? RESULT[w.result] : WAR_STATE[w.state] || w.state}</span></summary>
        ${roundDetail(w)}</details>`;
    })
    .join('');
  return `<section class="panel" style="--c:${esc(c.color)}">
    <header class="panel-head"><div>${clanChip(c)} <span class="muted">${esc(LEAGUE_KO(entry.league))}</span></div>
      <span class="mono">${s.win}승 ${s.lose}패${s.tie ? ` ${s.tie}무` : ''}</span></header>
    <p class="war-sum"><span>획득한 별 <b class="mono">${s.stars}</b></span><span>평균 파괴율 <b class="mono">${pct(s.avgDestr, 1)}</b></span>
      <span class="muted">그룹: ${entry.group.filter((g) => g.tag !== c.tag).map((g) => esc(g.name)).join(', ')}</span></p>
    ${rounds || '<p class="muted">아직 라운드가 없어요.</p>'}
  </section>`;
}

export default async function league(root) {
  const seasons = store.cwlSeasons;
  if (!seasons.length) {
    root.innerHTML = `<div class="page-head"><p class="eyebrow">// CLAN WAR LEAGUE</p><h1>리그전</h1></div>
      <p class="empty">저장된 리그전 기록이 없어요. 리그전이 시작되면 매시간 자동으로 쌓여요.</p>`;
    return;
  }
  if (!seasons.includes(ui.season)) ui.season = seasons[0];
  root.innerHTML = '<p class="empty">리그전 기록을 불러오는 중이에요.</p>';
  const season = await loadSeason(ui.season);
  if (!season) {
    root.innerHTML = '<p class="empty">리그전 기록을 불러오지 못했어요.</p>';
    return;
  }
  const players = seasonPlayers(season);
  const clans = store.clans.filter((c) => season.clans[c.tag]);
  const shownPlayers = ui.clan === 'all' ? players : players.filter((p) => p.clanTags.includes(ui.clan));

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CLAN WAR LEAGUE</p><h1>리그전</h1></div>
    <div class="filters">
      <select id="season" aria-label="시즌">${seasons.map((s) => `<option ${s === ui.season ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select id="clan" aria-label="클랜"><option value="all">전체 클랜</option>${clans.map((c) => `<option value="${esc(c.tag)}" ${c.tag === ui.clan ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    </div>
    <div class="dash-grid">${clans.filter((c) => ui.clan === 'all' || c.tag === ui.clan).map((c) => clanPanel(c, season.clans[c.tag])).join('') || '<p class="empty">이 시즌에 저장된 클랜 기록이 없어요.</p>'}</div>
    <section class="panel">
      <header class="panel-head"><div><h2>시즌 개인 기록</h2><p class="muted">별 → 3성 → 파괴율 → 방어(내준 별 적은 순)</p></div></header>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>순위</th><th>닉네임</th><th>클랜</th><th class="r">출전</th><th class="r">공격</th><th class="r">미공격</th><th class="r">별</th><th class="r">3성</th><th class="r">평균 파괴율</th><th class="r">방어로 내준 별</th></tr></thead>
        <tbody>${shownPlayers
          .map((p) => `<tr>
            <td class="mono">${p.rank}</td>
            <td>${thBadge(p.th)} ${store.memberByTag[p.tag] ? `<a href="#/me/${esc(tagPath(p.tag))}">${esc(p.name)}</a>` : esc(p.name)}</td>
            <td>${p.clanTags.map((t) => clanChip(store.clanByTag[t])).join(' ')}</td>
            <td class="r mono">${p.rounds}</td><td class="r mono">${p.attacks}</td>
            <td class="r mono ${p.missed ? 'stat-bad' : ''}">${p.missed}</td>
            <td class="r mono"><b>${p.stars}</b></td><td class="r mono">${p.three}</td>
            <td class="r mono">${pct(p.avgDestr)}</td><td class="r mono">${p.defStars}</td></tr>`)
          .join('')}</tbody></table></div>
    </section>`;

  root.querySelector('#season').addEventListener('change', (e) => ((ui.season = e.target.value), league(root)));
  root.querySelector('#clan').addEventListener('change', (e) => ((ui.clan = e.target.value), league(root)));
}
