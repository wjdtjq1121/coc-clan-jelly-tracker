import { store, loadSeason, seasonPlayers, clanSeasonSummary, OVERHAUL_PCT } from '../data.js';
import { esc, fmt, pct, clanChip, bar, tagPath, WAR_STATE, LEAGUE_KO, timeAgo, remaining } from '../util.js';

const panel = (title, sub, body, action = '') => `
  <section class="panel">
    <header class="panel-head"><div><h2>${title}</h2>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${action}</header>
    ${body}
  </section>`;

const tile = (label, value, sub = '') =>
  `<div class="tile"><span class="tile-label">${label}</span><b class="tile-value mono">${value}</b>${sub ? `<span class="tile-sub">${sub}</span>` : ''}</div>`;

const nameLink = (m) => `<a href="#/me/${esc(tagPath(m.tag))}">${esc(m.name)}</a>`;

export default async function dashboard(root) {
  const { members, clans, events } = store;
  if (!members.length) {
    root.innerHTML = `<div class="page-head"><p class="eyebrow">// DASHBOARD</p><h1>대시보드</h1></div>
      <p class="empty">아직 저장된 클랜원이 없어요. 첫 동기화가 끝나면 여기에 나타나요.</p>`;
    return;
  }

  const total = members.length;
  const avgTh = members.reduce((s, m) => s + (m.th || 0), 0) / total;
  const warIn = members.filter((m) => m.warPreference === 'in').length;

  // 타운홀 분포
  const thCount = {};
  for (const m of members) {
    const k = m.th >= 12 ? m.th : '11 이하';
    thCount[k] = (thCount[k] || 0) + 1;
  }
  const thKeys = Object.keys(thCount).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
  const thMax = Math.max(...Object.values(thCount));
  const thBars = thKeys
    .map((k) => `<li><span class="bar-label mono">TH${k}</span>${bar((thCount[k] / thMax) * 100, 'var(--accent)')}<span class="bar-value mono">${thCount[k]}</span></li>`)
    .join('');

  // 클랜별 구성 / 영웅 성장도
  const perClan = clans.map((c) => {
    const ms = members.filter((m) => m.clanTag === c.tag);
    const withPct = ms.filter((m) => m.heroPct != null);
    return {
      c,
      n: ms.length,
      avgTh: ms.length ? ms.reduce((s, m) => s + (m.th || 0), 0) / ms.length : 0,
      heroPct: withPct.length ? withPct.reduce((s, m) => s + m.heroPct, 0) / withPct.length : null,
      full: ms.filter((m) => m.build === 'full').length,
      over: ms.filter((m) => m.build === 'over').length,
    };
  });
  const clanBars = perClan
    .map((x) => `<li><span class="bar-label">${clanChip(x.c)}</span>${bar((x.n / 50) * 100, x.c.color)}<span class="bar-value mono">${x.n}<small> · TH ${x.avgTh.toFixed(1)}</small></span></li>`)
    .join('');
  const heroBars = perClan
    .map((x) => `<li><span class="bar-label">${clanChip(x.c)}</span>${bar(x.heroPct, x.c.color)}<span class="bar-value mono">${pct(x.heroPct)}<small> 풀${x.full} · 오${x.over}</small></span></li>`)
    .join('');

  // 클랜전 현황
  const warRows = clans
    .map((c) => {
      const w = store.wars[c.tag];
      if (!w || !w.members) {
        const st = w?.state === 'private' ? WAR_STATE.private : '전쟁 없음';
        return `<li class="war-row"><span class="bar-label">${clanChip(c)}</span><span class="muted">${st}</span></li>`;
      }
      const used = w.members.reduce((s, m) => s + m.attacks, 0);
      const max = w.members.length * (w.attacksPerMember ?? 2);
      const left = w.members.filter((m) => m.attacks < (w.attacksPerMember ?? 2)).length;
      return `<li class="war-row"><span class="bar-label">${clanChip(c)}</span>
        <span class="state state-${esc(w.state)}">${WAR_STATE[w.state] || esc(w.state)}</span>
        <span class="ellipsis">vs ${esc(w.opponent?.name)}</span>
        <span class="mono">★${w.stars}:${w.opponent?.stars ?? 0}</span>
        <span class="mono">공격 ${used}/${max}</span>
        ${w.state === 'inWar' ? `<span class="stat-warn mono">남은 ${left}명</span>` : ''}</li>`;
    })
    .join('');

  // 습격전 현황
  const raidRows = clans
    .map((c) => {
      const r = store.raids[c.tag];
      const ms = members.filter((m) => m.clanTag === c.tag);
      if (!r) return `<li class="war-row"><span class="bar-label">${clanChip(c)}</span><span class="muted">기록 없음</span></li>`;
      const used = (r.members || []).reduce((s, m) => s + m.attacks, 0);
      const joined = ms.filter((m) => m.raid?.joined).length;
      return `<li class="war-row"><span class="bar-label">${clanChip(c)}</span>
        <span class="state state-${r.state === 'ongoing' ? 'inWar' : 'warEnded'}">${r.state === 'ongoing' ? '진행 중' : '종료'}</span>
        <span class="mono">참여 ${joined}/${ms.length}명</span>
        <span class="mono">공격 ${used}회</span>
        ${r.state === 'ongoing' ? `<span class="muted">${remaining(r.endTime)}</span>` : ''}</li>`;
    })
    .join('');

  // 지원 TOP 10
  const donors = [...members].sort((a, b) => b.donations - a.donations).slice(0, 10);
  const donorRows = donors
    .map((m, i) => `<li><span class="rank mono">${i + 1}</span>${nameLink(m)} ${clanChip(store.clanByTag[m.clanTag])}<span class="spacer"></span><b class="mono">${fmt(m.donations)}</b><small class="muted mono">받음 ${fmt(m.received)}</small></li>`)
    .join('');

  // 최근 7일 변동
  const week = Date.now() - 7 * 864e5;
  const recent = events.filter((e) => new Date(e.at).getTime() >= week).reverse();
  const joins = recent.filter((e) => e.type !== 'leave').length;
  const leaves = recent.filter((e) => e.type === 'leave').length;
  const evRows = recent.length
    ? recent
        .slice(0, 30)
        .map((e) => {
          const label = e.type === 'join' ? '가입' : e.type === 'leave' ? '탈퇴' : '이동';
          const from = e.type === 'move' ? `${esc(store.clanByTag[e.from]?.name || '')} → ` : '';
          return `<li><span class="ev ev-${e.type}">${label}</span><span>${esc(e.name)}</span><span class="muted mono">TH${e.th ?? '?'}</span><span class="spacer"></span><span class="muted">${from}${esc(store.clanByTag[e.clanTag]?.name || '')}</span><small class="muted">${timeAgo(e.at)}</small></li>`;
        })
        .join('')
    : '<li class="muted">아직 변동이 없어요. 매시간 동기화하며 기록돼요.</li>';

  // 리그전
  const seasonName = store.cwlSeasons[0];
  const season = await loadSeason(seasonName);
  let cwlHtml = '';
  if (season) {
    const players = seasonPlayers(season);
    const cRows = clans
      .filter((c) => season.clans[c.tag])
      .map((c) => {
        const e = season.clans[c.tag];
        const s = clanSeasonSummary(e);
        return `<li class="war-row"><span class="bar-label">${clanChip(c)}</span><span>${esc(LEAGUE_KO(e.league))}</span>
          <span class="mono">${s.win}승 ${s.lose}패${s.tie ? ` ${s.tie}무` : ''}</span><span class="mono">★${s.stars}</span><span class="mono muted">${pct(s.avgDestr, 1)}</span>
          ${s.live ? `<span class="state state-${s.live.state}">${s.live.round}R ${WAR_STATE[s.live.state]}</span>` : ''}</li>`;
      })
      .join('');
    const top = players
      .slice(0, 10)
      .map((p, i) => `<li><span class="rank mono">${i + 1}</span><a href="#/me/${esc(tagPath(p.tag))}">${esc(p.name)}</a><span class="muted mono">TH${p.th}</span><span class="spacer"></span><b class="mono">★${p.stars}</b><small class="muted mono">3성 ${p.three} · ${pct(p.avgDestr)} · 방어★${p.defStars}</small></li>`)
      .join('');
    const missed = players
      .filter((p) => p.missed > 0)
      .sort((a, b) => b.missed - a.missed)
      .slice(0, 10)
      .map((p) => `<li><a href="#/me/${esc(tagPath(p.tag))}">${esc(p.name)}</a>${p.clanTags.map((t) => clanChip(store.clanByTag[t])).join('')}<span class="spacer"></span><b class="mono stat-warn">${p.missed}회</b><small class="muted mono">출전 ${p.rounds}</small></li>`)
      .join('');
    cwlHtml = `<div class="dash-grid">
      ${panel(`${esc(seasonName)} 리그전`, '클랜별 성적', `<ul class="rows">${cRows}</ul>`, '<a class="panel-link" href="#/league">라운드 상세 →</a>')}
      ${panel('시즌 별 TOP 10', '동점이면 3성 → 파괴율 → 방어 순', `<ol class="rows">${top || '<li class="muted">기록이 없어요.</li>'}</ol>`)}
      ${panel('미공격 많은 순', '종료된 라운드 기준', `<ul class="rows">${missed || '<li class="muted">미공격 기록이 없어요.</li>'}</ul>`)}
    </div>`;
  }

  root.innerHTML = `
    <div class="page-head"><p class="eyebrow">// DASHBOARD · 연합 ${clans.length}개 클랜</p><h1>대시보드</h1></div>
    <div class="tiles">
      ${tile('연합 전체 인원', `${fmt(total)}<small>명</small>`, `${clans.length}개 클랜`)}
      ${tile('평균 타운홀', avgTh.toFixed(1))}
      ${tile('전쟁 참여 설정', `${warIn}<small>명</small>`, `불참 ${total - warIn}명`)}
      ${tile('최근 7일', `+${joins} / -${leaves}`, '가입 · 탈퇴')}
    </div>
    <div class="dash-grid">
      ${panel('클랜전 현황', '현재 진행 중인 일반 클랜전', `<ul class="rows">${warRows}</ul>`, '<a class="panel-link" href="#/war">상세 →</a>')}
      ${panel('습격전 현황', '이번 주 / 최근 습격전', `<ul class="rows">${raidRows}</ul>`, '<a class="panel-link" href="#/raid">상세 →</a>')}
    </div>
    ${cwlHtml}
    <div class="dash-grid">
      ${panel('타운홀 분포', '', `<ul class="bars">${thBars}</ul>`)}
      ${panel('클랜별 구성', '인원 · 평균 TH', `<ul class="bars">${clanBars}</ul>`)}
      ${panel('영웅 성장도', '클랜 평균 · 각자 TH 최대 레벨 대비', `<ul class="bars">${heroBars}</ul><p class="panel-note">풀 = 풀방(TH 최대), 오 = 오버홀(이전 TH 최대보다 ${OVERHAUL_PCT}% 이상 부족)</p>`)}
    </div>
    <div class="dash-grid">
      ${panel('지원 TOP 10', '이번 시즌 보낸 지원', `<ol class="rows">${donorRows}</ol>`)}
      ${panel('최근 7일 변동', '가입 · 탈퇴 · 연합 내 이동', `<ul class="rows">${evRows}</ul>`)}
    </div>`;
}
