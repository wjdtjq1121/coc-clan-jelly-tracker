import { HERO_ORDER } from './util.js';

const NEW_DAYS = 7;
const OVERHAUL_PCT = 10;
export { OVERHAUL_PCT, NEW_DAYS };

async function getJson(path, v, fallback) {
  try {
    const res = await fetch(`./data/${path}?v=${encodeURIComponent(v || Date.now())}`, { cache: 'no-cache' });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

export const store = {
  status: 'loading',
  meta: null,
  config: null,
  clans: [],
  clanByTag: {},
  members: [],
  memberByTag: {},
  events: [],
  wars: {},
  raids: {},
  heroCaps: {},
  cwlSeasons: [],
  cwlCache: {},
  warHistory: [],
};

export async function loadAll() {
  const meta = await getJson('meta.json', Date.now(), null);
  const v = meta?.updatedAt || Date.now();
  const [config, clans, members, events, wars, raids, heroCaps, cwlSeasons, warHistory] = await Promise.all([
    getJson('config.json', v, { clans: [] }),
    getJson('clans.json', v, []),
    getJson('members.json', v, []),
    getJson('events.json', v, []),
    getJson('wars.json', v, {}),
    getJson('raids.json', v, {}),
    getJson('hero_caps.json', v, {}),
    getJson('cwl/index.json', v, []),
    getJson('war_history.json', v, []),
  ]);
  store.meta = meta;
  store.config = config;
  // 동기화 전에도 config 의 클랜 목록으로 화면을 그려요
  const clanList = clans.length ? clans : config.clans;
  store.clans = config.clans.map((c) => ({ ...c, ...(clanList.find((x) => x.tag === c.tag) || {}), color: c.color }));
  store.clanByTag = Object.fromEntries(store.clans.map((c) => [c.tag, c]));
  store.heroCaps = heroCaps;
  store.events = events;
  store.wars = wars;
  // 동기화는 매시간이라, 그사이에 시간이 지난 전쟁은 저장된 상태 대신 시각 기준으로 보여요
  for (const w of Object.values(store.wars || {})) {
    if (!w?.endTime) continue;
    if (w.state === 'inWar' && new Date(w.endTime).getTime() <= Date.now()) Object.assign(w, { state: 'warEnded', stale: true });
    else if (w.state === 'preparation' && new Date(w.startTime).getTime() <= Date.now()) Object.assign(w, { state: 'inWar', stale: true });
  }
  store.raids = raids;
  store.cwlSeasons = cwlSeasons;
  store.warHistory = warHistory;
  store.cwlCache = {};
  store.members = members.map(enrich);
  store.memberByTag = Object.fromEntries(store.members.map((m) => [m.tag, m]));
  store.status = meta ? 'live' : 'empty';
  return store;
}

export async function loadSeason(season) {
  if (!season) return null;
  if (!store.cwlCache[season]) store.cwlCache[season] = await getJson(`cwl/${season}.json`, store.meta?.updatedAt, null);
  return store.cwlCache[season];
}

// ---------- 영웅 진행률 ----------
export function heroStats(th, heroes, caps) {
  const byName = Object.fromEntries((heroes || []).map((h) => [h.name, h.level]));
  const names = HERO_ORDER.filter((n) => caps[n]?.[th] || byName[n] != null);
  const detail = [];
  let sumLv = 0, sumCap = 0, sumPrev = 0, sumBehind = 0, allMax = true, any = false;
  for (const name of names) {
    const level = byName[name] ?? 0;
    const cap = caps[name]?.[th] ?? null;
    const prevCap = caps[name]?.[th - 1] ?? null;
    detail.push({ name, level, cap, prevCap });
    if (cap) {
      any = true;
      sumLv += Math.min(level, cap);
      sumCap += cap;
      if (level < cap) allMax = false;
    }
    if (prevCap) {
      sumPrev += prevCap;
      sumBehind += Math.max(0, prevCap - level);
    }
  }
  const pctVal = sumCap ? (sumLv / sumCap) * 100 : null;
  const deficit = sumPrev ? (sumBehind / sumPrev) * 100 : 0;
  const build = !any ? null : allMax ? 'full' : deficit >= OVERHAUL_PCT ? 'over' : null;
  return { heroPct: pctVal, heroDeficit: deficit, build, heroDetail: detail };
}

function enrich(m) {
  const h = heroStats(m.th, m.heroes, store.heroCaps);
  const isNew = m.firstSeen ? Date.now() - new Date(m.firstSeen).getTime() < NEW_DAYS * 864e5 : false;
  return { ...m, ...h, isNew, war: warOf(m), raid: raidOf(m) };
}

// 클랜전: 출전 중이면 {used, max, state}, 미출전이면 {out:true}, 전쟁 없음이면 null
export function warOf(m) {
  const w = store.wars[m.clanTag];
  if (!w || !w.members) return null;
  const me = w.members.find((x) => x.tag === m.tag);
  if (!me) return { out: true, state: w.state };
  return { used: me.attacks, max: w.attacksPerMember ?? 2, stars: me.stars, state: w.state };
}

// 습격전: 참여 기록이 없으면 0회
export function raidOf(m) {
  const r = store.raids[m.clanTag];
  if (!r) return null;
  const me = r.members?.find((x) => x.tag === m.tag);
  return { used: me?.attacks ?? 0, max: me?.limit ?? 6, state: r.state, joined: !!me };
}

// ---------- 리그전 시즌 집계 ----------
export function seasonPlayers(season) {
  const map = new Map();
  if (!season) return [];
  for (const [clanTag, c] of Object.entries(season.clans || {})) {
    for (const w of c.wars || []) {
      for (const m of w.members || []) {
        let p = map.get(m.tag);
        if (!p) {
          p = { tag: m.tag, name: m.name, th: m.th, clanTags: new Set(), rounds: 0, attacks: 0, stars: 0, three: 0, destr: 0, defStars: 0, missed: 0 };
          map.set(m.tag, p);
        }
        p.name = m.name;
        p.th = m.th;
        p.clanTags.add(clanTag);
        p.rounds++;
        p.defStars += m.defenseStars || 0;
        if (m.attack) {
          p.attacks++;
          p.stars += m.attack.stars;
          p.destr += m.attack.destruction;
          if (m.attack.stars === 3) p.three++;
        } else if (w.state === 'warEnded') p.missed++;
      }
    }
  }
  const list = [...map.values()].map((p) => ({ ...p, clanTags: [...p.clanTags], avgDestr: p.attacks ? p.destr / p.attacks : 0 }));
  list.sort(rankCmp);
  list.forEach((p, i) => (p.rank = i + 1));
  return list;
}

// 별 → 3성 → 파괴율 → 방어(내준 별 적은 순)
export const rankCmp = (a, b) => b.stars - a.stars || b.three - a.three || b.destr - a.destr || a.defStars - b.defStars;

export function clanSeasonSummary(c) {
  const s = { win: 0, lose: 0, tie: 0, stars: 0, destr: 0, n: 0, live: null };
  for (const w of c?.wars || []) {
    if (w.result) s[w.result]++;
    if (w.state === 'inWar' || w.state === 'preparation') s.live = w;
    s.stars += w.stars || 0;
    if (w.state !== 'preparation') {
      s.destr += w.destruction || 0;
      s.n++;
    }
  }
  s.avgDestr = s.n ? s.destr / s.n : 0;
  return s;
}
