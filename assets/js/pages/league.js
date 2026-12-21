import { store, loadSeason, seasonPlayers, clanSeasonSummary } from '../data.js';
import { rosterClanTags } from '../db.js';
import { esc, clanChip, thBadge, tagPath, pct, WAR_STATE, RESULT, LEAGUE_KO, remaining, copyText, nagMessage } from '../util.js';

// 진행 중인 라운드에서 아직 공격 안 한 출전자 재촉 문구
function leagueNag(c, entry) {
  const live = entry?.wars?.find((w) => w.state === 'inWar');
  if (!live) return null;
  const left = live.members.filter((m) => !m.attack);
  return nagMessage(
    `🏆 [${c.name}] 리그전 ${live.round}라운드 공격 부탁드려요!`,
    `vs ${live.opponent?.name ?? ''} · ${remaining(live.endTime)}`,
    left.map((m) => `${m.name} (${m.pos}번)`),
  );
}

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

// 끝난 라운드에서 공격을 안 한 사람과 그 라운드
function missLine(entry) {
  const ended = entry.wars.filter((w) => w.state === 'warEnded');
  if (!ended.length) return '';
  const miss = new Map();
  for (const w of ended)
    for (const m of w.members)
      if (!m.attack) miss.set(m.tag, { name: m.name, rounds: [...(miss.get(m.tag)?.rounds || []), w.round] });
  if (!miss.size) return '<p class="miss-line"><span class="badge badge-full">끝난 라운드 미공격 없음</span></p>';
  const list = [...miss.values()].sort((a, b) => b.rounds.length - a.rounds.length || a.rounds[0] - b.rounds[0]);
  return `<p class="miss-line"><b class="stat-bad">미공격 ${list.length}명</b> ${list
    .map((p) => `<span class="miss">${esc(p.name)} <small class="mono muted">${p.rounds.map((r) => `${r}R`).join('·')}</small></span>`)
    .join('')}</p>`;
}

const emptyPanel = (c, current) => `<section class="panel" style="--c:${esc(c.color)}">
  <header class="panel-head"><div>${clanChip(c)} <span class="muted">${esc(LEAGUE_KO(c.warLeague))}</span></div></header>
  <p class="muted">이 시즌에 저장된 리그전 기록이 없어요. 기록을 모으기 전에 끝났거나 아직 시작하지 않은 경우예요.${current ? ' 리그전이 진행되면 매시간 자동으로 쌓여요.' : ''}</p>
</section>`;

function clanPanel(c, entry, current) {
  const s = clanSeasonSummary(entry);
  const live = current && entry.wars.some((w) => w.state === 'inWar');
  const nag = live ? leagueNag(c, entry) : null;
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
    ${live ? `<div class="nag-line">${nag ? `<button type="button" class="btn btn-sm nag-btn" data-nag="${esc(c.tag)}">미공격 클랜원 재촉 복사</button>` : '<span class="badge badge-full">이번 라운드 모두 공격 완료</span>'}</div>` : ''}
    <p class="war-sum"><span>획득한 별 <b class="mono">${s.stars}</b></span><span>평균 파괴율 <b class="mono">${pct(s.avgDestr, 1)}</b></span>
      <span class="muted">그룹: ${entry.group.filter((g) => g.tag !== c.tag).map((g) => esc(g.name)).join(', ')}</span></p>
    ${missLine(entry)}
    ${rounds || '<p class="muted">아직 라운드가 없어요.</p>'}
  </section>`;
}

// 리그전이 끝난 시즌: 획득한 별이 많은 순서대로 같은 별끼리 묶어서 보여요 (7라운드 모두 3성이면 21별)
const MAX_STARS = 21;
function starBoard(players, clans) {
  const tiers = new Map();
  for (const p of players) if (p.stars > 0) tiers.set(p.stars, [...(tiers.get(p.stars) || []), p]);
  if (!tiers.size) return '';
  const multi = clans.length > 1;
  return `<section class="panel star-board">
    <header class="panel-head"><div><h2>별 획득 순위</h2><p class="muted">리그전 최종 결과 기준이에요. ${MAX_STARS}별이 만점이고, 같은 별 안에서는 3성 → 파괴율 순이에요.</p></div></header>
    ${[...tiers.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([n, list]) => `<div class="star-tier ${n >= MAX_STARS ? 'star-tier-max' : ''}">
        <div class="star-tier-head"><b class="mono">★${n}</b><small class="muted">${n >= MAX_STARS ? '만점 · ' : ''}${list.length}명</small></div>
        <div class="star-tier-list">${list
          .map((p) => {
            const c = store.clanByTag[p.clanTags[0]];
            const name = store.memberByTag[p.tag] ? `<a href="#/me/${esc(tagPath(p.tag))}">${esc(p.name)}</a>` : esc(p.name);
            return `<span class="star-chip" ${multi && c ? `style="--c:${esc(c.color)}" title="${esc(c.name)}"` : ''}>${thBadge(p.th)} ${name}${p.missed ? ` <small class="stat-bad">미공격 ${p.missed}</small>` : ''}</span>`;
          })
          .join('')}</div></div>`)
      .join('')}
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
  // 리그전 명단에 있는 클랜을 그 순서대로 먼저, 명단에 없지만 기록이 있는 클랜은 아래에 따로 보여요
  const rosterTags = await rosterClanTags(ui.season.slice(0, 7));
  const rosterClans = rosterTags.map((t) => store.clanByTag[t]);
  const extraClans = store.clans.filter((c) => season.clans[c.tag] && !rosterTags.includes(c.tag));
  const clans = [...rosterClans, ...extraClans];
  if (!clans.some((c) => c.tag === ui.clan)) ui.clan = 'all';
  const pick = (list) => list.filter((c) => ui.clan === 'all' || c.tag === ui.clan);
  const panels = (list) => pick(list).map((c) => (season.clans[c.tag] ? clanPanel(c, season.clans[c.tag], isCurrent) : emptyPanel(c, isCurrent))).join('');
  const isCurrent = ui.season === seasons[0];
  const shownPlayers = ui.clan === 'all' ? players : players.filter((p) => p.clanTags.includes(ui.clan));
  // 보고 있는 클랜들의 모든 라운드가 끝났을 때만 최종 순위를 보여요
  const shownEntries = pick(clans).map((c) => season.clans[c.tag]).filter(Boolean);
  const finished = shownEntries.length > 0 && shownEntries.every((e) => e.wars.length > 0 && e.wars.every((w) => w.state === 'warEnded') && (e.state === 'ended' || e.wars.length >= 7));

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CLAN WAR LEAGUE</p><h1>리그전</h1>
      <p class="muted">리그전 명단에 있는 클랜 기준으로 보여요. 끝난 라운드의 미공격자는 클랜마다 맨 위에 모아 뒀어요.</p></div>
    <div class="filters">
      <select id="season" aria-label="시즌">${seasons.map((s) => `<option ${s === ui.season ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select id="clan" aria-label="클랜"><option value="all">전체 클랜</option>${clans.map((c) => `<option value="${esc(c.tag)}" ${c.tag === ui.clan ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      ${isCurrent ? '<span class="spacer"></span><button type="button" class="btn nag-btn" data-nag="all">전체 클랜 미공격 재촉 복사</button>' : ''}
    </div>
    ${finished ? starBoard(shownPlayers, pick(clans)) : ''}
    ${pick(rosterClans).length ? `<div class="dash-grid">${panels(rosterClans)}</div>` : ''}
    ${pick(extraClans).length ? `<h2 class="section-title">명단 밖 클랜 기록</h2><p class="section-sub muted">리그전 명단에는 없지만 이 시즌 기록이 저장된 클랜이에요.</p><div class="dash-grid">${panels(extraClans)}</div>` : ''}
    ${clans.length ? '' : '<p class="empty">이 시즌에 저장된 클랜 기록이 없어요.</p>'}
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

  root.onclick = (e) => {
    const b = e.target.closest('[data-nag]');
    if (!b) return;
    const list = b.dataset.nag === 'all' ? clans : clans.filter((c) => c.tag === b.dataset.nag);
    const text = list.map((c) => leagueNag(c, season.clans[c.tag])).filter(Boolean).join('\n\n────────\n\n');
    if (!text) return alert('지금 공격이 남은 진행 중인 리그전 라운드가 없어요.');
    copyText(text, b);
  };
  root.querySelector('#season').addEventListener('change', (e) => ((ui.season = e.target.value), league(root)));
  root.querySelector('#clan').addEventListener('change', (e) => ((ui.clan = e.target.value), league(root)));
}
