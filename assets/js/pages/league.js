import { store, loadSeason, seasonPlayers, clanSeasonSummary } from '../data.js';
import { rosterClanTags } from '../db.js';
import { esc, clanChip, thBadge, tagPath, pct, WAR_STATE, RESULT, LEAGUE_KO, remaining, copyText, nagMessage } from '../util.js';
import { openRosterBoard } from '../cwl-board.js';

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

const ui = { season: null, clan: null, round: null };

const stars = (n) => `<span class="stars mono">${'★'.repeat(n)}<span class="off">${'★'.repeat(Math.max(0, 3 - n))}</span></span>`;
const who = (m) => (store.memberByTag[m.tag] ? `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>` : esc(m.name));
const roundLabel = (w) => (w.result ? RESULT[w.result] : WAR_STATE[w.state] || w.state);
const roundCls = (w) => (w.result ? `res-${w.result}` : w.state);
// 7라운드가 모두 끝난 클랜인지
const isFinished = (e) => e.wars.length > 0 && e.wars.every((w) => w.state === 'warEnded') && (e.state === 'ended' || e.wars.length >= 7);

// 라운드 하나: 양쪽 점수와 출전자별 공격 기록
function roundCard(c, w) {
  const ended = w.state === 'warEnded';
  return `<section class="panel lg-round">
    <header class="lg-score">
      <div><b>${esc(c.name)}</b><span class="lg-score-num mono"><i class="stars">★</i>${w.stars ?? 0}</span><small class="mono muted">${pct(w.destruction, 1)}</small></div>
      <div class="lg-score-mid"><span class="state state-${roundCls(w)}">${roundLabel(w)}</span>
        <small class="mono muted">${w.teamSize} vs ${w.teamSize}</small>${ended ? '' : `<small class="muted">${esc(remaining(w.endTime))}</small>`}</div>
      <div class="lg-score-opp"><b>${esc(w.opponent?.name)}</b><span class="lg-score-num mono"><i class="stars">★</i>${w.opponent?.stars ?? 0}</span><small class="mono muted">${pct(w.opponent?.destruction, 1)}</small></div>
    </header>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th class="r">#</th><th>닉네임</th><th>TH</th><th>공격 대상</th><th>별</th><th class="r">파괴율</th><th>방어</th></tr></thead>
      <tbody>${w.members
        .map((m) => `<tr class="${!m.attack && ended ? 'row-zero' : ''}">
          <td class="r mono muted">${m.pos}</td>
          <td>${who(m)}</td>
          <td>${thBadge(m.th)}</td>
          <td class="mono">${m.attack ? `#${m.attack.targetPos ?? '?'} <span class="muted">TH${m.attack.targetTh ?? '?'}</span>` : `<span class="${ended ? 'stat-bad' : 'muted'}">${ended ? '미공격' : '아직 공격 안 함'}</span>`}</td>
          <td>${m.attack ? stars(m.attack.stars) : '-'}</td>
          <td class="r mono">${m.attack ? pct(m.attack.destruction) : '-'}</td>
          <td>${stars(m.defenseStars || 0)}</td></tr>`)
        .join('')}</tbody></table></div>
  </section>`;
}

// 시즌 개인 기록 표. 클랜 하나만 볼 때는 그 클랜에서 얻은 별만 세요
function playerTable(players, withClan) {
  return `<div class="table-wrap lg-table"><table class="tbl">
    <thead><tr><th class="r">순위</th><th>닉네임</th><th>TH</th>${withClan ? '<th>클랜</th>' : ''}<th class="r">출전</th><th class="r">공격</th><th class="r">별</th><th class="r">3성</th><th class="r">평균 파괴율</th><th class="r">방어로 내준 별</th><th class="r">미공격</th></tr></thead>
    <tbody>${players
      .map((p) => `<tr>
        <td class="r mono muted">${p.rank}</td>
        <td><b>${who(p)}</b></td>
        <td>${thBadge(p.th)}</td>
        ${withClan ? `<td>${p.clanTags.map((t) => clanChip(store.clanByTag[t])).join(' ')}</td>` : ''}
        <td class="r mono">${p.rounds}</td><td class="r mono">${p.attacks}</td>
        <td class="r mono"><b class="stat-warn">${p.stars}</b></td><td class="r mono">${p.three}</td>
        <td class="r mono">${pct(p.avgDestr, 1)}</td><td class="r mono">${p.defStars}</td>
        <td class="r mono ${p.missed ? 'stat-bad' : ''}">${p.missed}</td></tr>`)
      .join('')}</tbody></table></div>`;
}

const tableHead = (title, sub) => `<div class="lg-head"><h2>${title}</h2><span class="muted">${sub}</span></div>`;
const ORDER = '별 → 3성 → 파괴율 → 방어 순';

function clanView(c, entry, current) {
  if (!entry)
    return `<section class="panel" style="--c:${esc(c.color)}">
      <header class="panel-head"><div>${clanChip(c)} <span class="muted">${esc(LEAGUE_KO(c.warLeague))}</span></div></header>
      <p class="muted">이 시즌에 저장된 리그전 기록이 없어요. 기록을 모으기 전에 끝났거나 아직 시작하지 않은 경우예요.${current ? ' 리그전이 진행되면 자동으로 쌓여요.' : ''}</p>
    </section>`;
  const s = clanSeasonSummary(entry);
  const players = seasonPlayers({ clans: { [c.tag]: entry } });
  const missed = players.reduce((n, p) => n + p.missed, 0);
  const live = current && entry.wars.find((w) => w.state === 'inWar');
  const nag = live ? leagueNag(c, entry) : null;
  // 고른 라운드가 없으면 진행 중인 라운드, 그것도 없으면 마지막으로 시작한 라운드
  const started = entry.wars.filter((w) => w.state !== 'preparation');
  const w = entry.wars.find((x) => x.round === ui.round) || live || started[started.length - 1] || entry.wars[entry.wars.length - 1];
  return `
    <div class="lg-stats" style="--c:${esc(c.color)}">
      <div class="lg-stat lg-stat-main"><small>${esc(c.name)} · ${esc(LEAGUE_KO(entry.league))}</small>
        <p><b class="mono">${s.win}</b><span>승</span><b class="mono">${s.lose}</b><span>패</span>${s.tie ? `<b class="mono">${s.tie}</b><span>무</span>` : ''}</p></div>
      <div class="lg-stat"><small>획득한 별</small><p><b class="mono stat-warn">${s.stars}</b><span>개</span></p></div>
      <div class="lg-stat"><small>평균 파괴율</small><p><b class="mono">${s.avgDestr.toFixed(1)}</b><span>%</span></p></div>
      <div class="lg-stat"><small>미공격 (종료 라운드)</small><p><b class="mono ${missed ? 'stat-bad' : 'stat-good'}">${missed}</b><span>회</span></p></div>
    </div>
    ${live ? `<div class="nag-line">${nag ? `<button type="button" class="btn btn-sm nag-btn" data-nag="${esc(c.tag)}">미공격 클랜원 재촉 복사</button>` : '<span class="badge badge-full">이번 라운드 모두 공격 완료</span>'}</div>` : ''}
    ${missLine(entry)}
    ${w
      ? `<div class="lg-rounds" role="tablist" aria-label="라운드 선택">${entry.wars
          .map((x) => `<button type="button" role="tab" data-round="${x.round}" aria-selected="${x === w}" class="${x === w ? 'active' : ''}"><b class="mono">R${x.round}</b><small class="lg-${roundCls(x)}">${roundLabel(x)}</small></button>`)
          .join('')}</div>
        ${roundCard(c, w)}`
      : '<p class="empty">아직 라운드가 없어요.</p>'}
    ${tableHead(isFinished(entry) ? '시즌 최종 순위' : '시즌 개인 기록', `${esc(c.name)} · ${ORDER}${isFinished(entry) ? ' · 21별 만점' : ' · 지금까지 끝난 공격 기준'}`)}
    ${playerTable(players, false)}`;
}

export default async function league(root) {
  const seasons = store.cwlSeasons;
  if (!seasons.length) {
    root.innerHTML = `<div class="page-head"><p class="eyebrow">// CLAN WAR LEAGUE</p><h1>리그전</h1></div>
      <div class="filters"><button type="button" class="btn btn-primary" data-export>⬇ 명단 내보내기</button></div>
      <p class="empty">저장된 리그전 기록이 없어요. 리그전이 시작되면 자동으로 쌓여요.</p>`;
    root.onclick = (e) => {
      if (e.target.closest('[data-export]')) openRosterBoard(null);
    };
    return;
  }
  if (!seasons.includes(ui.season)) ui.season = seasons[0];
  root.innerHTML = '<p class="empty">리그전 기록을 불러오는 중이에요.</p>';
  const season = await loadSeason(ui.season);
  if (!season) {
    root.innerHTML = '<p class="empty">리그전 기록을 불러오지 못했어요.</p>';
    return;
  }
  const isCurrent = ui.season === seasons[0];
  // 리그전 명단에 있는 클랜을 그 순서대로 먼저, 명단에 없지만 기록이 있는 클랜은 뒤에 붙여요
  const rosterTags = await rosterClanTags(ui.season.slice(0, 7));
  const rosterClans = rosterTags.map((t) => store.clanByTag[t]).filter(Boolean);
  const extraClans = store.clans.filter((c) => season.clans[c.tag] && !rosterTags.includes(c.tag));
  const clans = [...rosterClans, ...extraClans];
  if (ui.clan !== 'all' && !clans.some((c) => c.tag === ui.clan)) ui.clan = (clans.find((c) => season.clans[c.tag]) || clans[0])?.tag ?? 'all';
  const clan = clans.find((c) => c.tag === ui.clan);
  const anyLive = isCurrent && clans.some((c) => season.clans[c.tag]?.wars.some((w) => w.state === 'inWar'));

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// CWL · ${esc(ui.season.slice(0, 7))} 시즌</p><h1>리그전</h1>
      <p class="muted">클랜을 고르면 라운드별 기록과 그 클랜의 시즌 순위를 볼 수 있어요.</p></div>
    <div class="filters">
      <select id="season" aria-label="시즌">${seasons.map((s) => `<option ${s === ui.season ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <button type="button" class="btn btn-primary" data-export>⬇ 명단 내보내기</button>
      ${anyLive ? '<span class="spacer"></span><button type="button" class="btn nag-btn" data-nag="all">전체 클랜 미공격 재촉 복사</button>' : ''}
    </div>
    <div class="clan-tabs" role="tablist" aria-label="클랜 선택">
      ${clans
        .map((c) => `<button type="button" role="tab" data-clan="${esc(c.tag)}" aria-selected="${c.tag === ui.clan}" class="${c.tag === ui.clan ? 'active' : ''} ${season.clans[c.tag] ? '' : 'lg-nodata'}" ${season.clans[c.tag] ? '' : 'title="이 시즌에 저장된 리그전 기록이 없어요"'} style="--c:${esc(c.color)}"><i></i>${esc(c.name)}<span>${season.clans[c.tag] ? esc(LEAGUE_KO(season.clans[c.tag].league)) : '기록 없음'}</span></button>`)
        .join('')}
      <button type="button" role="tab" data-clan="all" aria-selected="${ui.clan === 'all'}" class="${ui.clan === 'all' ? 'active' : ''}">전체 순위</button>
    </div>
    ${clan
      ? clanView(clan, season.clans[clan.tag], isCurrent)
      : `${tableHead('전체 클랜 시즌 개인 기록', `모든 클랜 합산 · ${ORDER}`)}${playerTable(seasonPlayers(season), true)}`}`;

  root.onclick = (e) => {
    const t = e.target.closest('[data-clan],[data-round],[data-nag],[data-export]');
    if (!t) return;
    if (t.dataset.export != null) return openRosterBoard(ui.season);
    if (t.dataset.clan) return (ui.clan = t.dataset.clan), (ui.round = null), league(root);
    if (t.dataset.round) return (ui.round = Number(t.dataset.round)), league(root);
    const list = t.dataset.nag === 'all' ? clans : clans.filter((c) => c.tag === t.dataset.nag);
    const text = list.map((c) => leagueNag(c, season.clans[c.tag])).filter(Boolean).join('\n\n────────\n\n');
    if (!text) return alert('지금 공격이 남은 진행 중인 리그전 라운드가 없어요.');
    copyText(text, t);
  };
  root.querySelector('#season').addEventListener('change', (e) => ((ui.season = e.target.value), (ui.round = null), league(root)));
}
