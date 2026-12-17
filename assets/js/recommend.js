// 리그전 추천 명단
//
// 정렬 규칙 (thCmp)
//   1. 타운홀이 높은 순
//   2. 타운홀이 같으면 지난달 리그전 7전 21★ 퍼펙트가 먼저 (그 안에서는 3성률 → 영웅 순)
//   3. 그다음은 점수 순. 리그전 기록이 가장 크게 반영돼요.
//        리그전 별 (21개 만점)        60점
//        타운홀 (연합 최고 TH 기준)    25점
//        클랜전 3성률                  15점
//      동점이면 영웅 진행률이 높은 순
//   4. 위에서부터 리그전 구성(관리자가 정한 클랜 순서·정원)대로 채우고, 남는 참여자는 후보

import { store, seasonPlayers } from './data.js';

export const WEIGHTS = { cwl: 60, th: 25, rate: 15 };
const MIN_WAR_ATTACKS = 4; // 일반 클랜전 공격이 이보다 적으면 리그전 3성률을 대신 써요

// 일반 클랜전 기록에서 3성률
export function warRates() {
  const map = {};
  for (const w of store.warHistory || []) {
    for (const m of w.members || []) {
      const r = (map[m.tag] ||= { attacks: 0, three: 0, wars: 0 });
      r.attacks += m.attacks || 0;
      r.three += m.three || 0;
      r.wars++;
    }
  }
  return map;
}

// season 직전 리그전 시즌 (data/cwl/index.json 의 키는 "2026-12" 또는 "2026-12-01")
export function previousSeasonKey(season) {
  return store.cwlSeasons.find((s) => s.slice(0, 7) < season) || null;
}

export function buildCandidates(lastSeason) {
  const cwl = Object.fromEntries(seasonPlayers(lastSeason).map((p) => [p.tag, p]));
  const rates = warRates();
  const maxTh = Math.max(13, ...store.members.map((m) => m.th || 0));
  return store.members.map((m) => {
    const p = cwl[m.tag] || null;
    const wr = rates[m.tag];
    const perfect = !!p && p.rounds >= 7 && p.attacks >= 7 && p.stars >= 21;
    let rate = null;
    let rateSrc = null;
    if (wr && wr.attacks >= MIN_WAR_ATTACKS) {
      rate = { three: wr.three, attacks: wr.attacks, v: wr.three / wr.attacks };
      rateSrc = '클랜전';
    } else if (p?.attacks) {
      rate = { three: p.three, attacks: p.attacks, v: p.three / p.attacks };
      rateSrc = '리그전';
    }
    const thScore = Math.max(0, Math.min(1, ((m.th || 0) - 12) / (maxTh - 12)));
    const score =
      ((p?.stars || 0) / 21) * WEIGHTS.cwl + thScore * WEIGHTS.th + (rate?.v || 0) * WEIGHTS.rate;

    const parts = [];
    if (perfect) parts.push('21★ 퍼펙트 (지난달 리그전)');
    else if (p) parts.push(`${p.stars}★ (지난달 리그전 ${p.attacks}/${p.rounds}공${p.missed ? ` · 미공격 ${p.missed}` : ''})`);
    else if (lastSeason?.clans?.[m.clanTag]) parts.push('지난달 리그전 미출전');
    // 지금 소속 클랜의 지난 시즌 기록이 수집되지 않았으면 출전 여부를 알 수 없어요
    else parts.push('지난달 리그전 기록 없음 (수집 전)');
    parts.push(`TH${m.th}`);
    if (rate) parts.push(`3성률 ${Math.round(rate.v * 100)}% (${rate.three}/${rate.attacks}${rateSrc === '리그전' ? ', 리그전' : ''})`);
    if (m.heroPct != null) parts.push(`영웅 ${Math.round(m.heroPct)}%`);

    return { m, tag: m.tag, name: m.name, th: m.th, cwl: p, perfect, rate, score, reason: parts.join(' · ') };
  });
}

export const candidateCmp = (a, b) => {
  if (a.perfect !== b.perfect) return a.perfect ? -1 : 1;
  if (a.perfect) return (b.th || 0) - (a.th || 0) || (b.rate?.v || 0) - (a.rate?.v || 0) || (b.m.heroPct || 0) - (a.m.heroPct || 0);
  return b.score - a.score || (b.m.heroPct || 0) - (a.m.heroPct || 0);
};

// 홀(타운홀) 순. 같은 홀 안에서는 기존 추천 순서
export const thCmp = (a, b) => (b.th || 0) - (a.th || 0) || candidateCmp(a, b);

// 참여자 → 클랜 배정. clans: [{tag,size}] 채우는 순서. 반환: [{tag,name,clan,position,order,reason}]
export function recommend(candidates, votes, clans = store.config.roster?.clans || []) {
  const pool = candidates.filter((c) => votes[c.tag]?.vote === 'in').sort(thCmp);
  const slots = clans.map((c) => ({ ...c, left: c.size }));
  let si = 0;
  return pool.map((c, i) => {
    while (si < slots.length && slots[si].left <= 0) si++;
    const slot = slots[si];
    if (slot) slot.left--;
    return { tag: c.tag, name: c.name, clan: slot ? slot.tag : null, position: slot ? 'main' : 'sub', order: i + 1, reason: c.reason };
  });
}
