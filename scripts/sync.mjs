// CoC API에서 연합 클랜 데이터를 받아 data/*.json으로 저장해요.
// GitHub Actions에서 매시간 실행돼요. 외부 패키지 없이 Node 20+ 로 돌아가요.
//
// 환경 변수
//   COC_API_TOKEN  developer.clashofclans.com 에서 만든 키 (필수)
//   COC_API_BASE   기본값 https://cocproxy.royaleapi.dev/v1
//                  (Actions 서버 IP가 매번 바뀌어서 고정 IP 프록시를 거쳐요.
//                   키를 만들 때 허용 IP에 45.79.218.79 를 넣어야 해요.)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireToken, api, enc, sleep, cocTime, mapWar, lastWarOf, checkLast } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const CONCURRENCY = 6;
const EVENT_KEEP_DAYS = 30;

requireToken();

const now = new Date();
const nowIso = now.toISOString();
const errors = [];

// ---------- helpers ----------
async function pool(items, fn, n = CONCURRENCY) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    }),
  );
  return out;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(path.join(DATA, file), 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  const full = path.join(DATA, file);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, JSON.stringify(value, null, 1) + '\n');
}

// ---------- load previous state ----------
const config = await readJson('config.json', null);
if (!config?.clans?.length) {
  console.error('data/config.json 에 클랜 목록이 없어요.');
  process.exit(1);
}
const prevMembers = await readJson('members.json', []);
const prevByTag = new Map(prevMembers.map((m) => [m.tag, m]));
const prevClans = await readJson('clans.json', []);
const prevWars = await readJson('wars.json', {});
const prevRaids = await readJson('raids.json', {});
// 끝난 일반 클랜전 기록 (3성률 계산용). 클랜당 최근 30개까지 보관
const warHistory = await readJson('war_history.json', []);
const WAR_HISTORY_PER_CLAN = 30;
let events = await readJson('events.json', []);

// ---------- clans + members ----------
const clanResults = await pool(config.clans, async (c) => {
  try {
    const clan = await api(`/clans/${enc(c.tag)}`);
    return { ok: true, cfg: c, clan };
  } catch (e) {
    errors.push(`클랜 ${c.name}: ${e.message}`);
    return { ok: false, cfg: c };
  }
}, 4);

const okClanTags = new Set(clanResults.filter((r) => r.ok).map((r) => r.cfg.tag));

const clans = clanResults.map(({ ok, cfg, clan }) => {
  if (!ok) return prevClans.find((p) => p.tag === cfg.tag) || { tag: cfg.tag, name: cfg.name, color: cfg.color };
  return {
    tag: cfg.tag,
    name: clan.name || cfg.name,
    color: cfg.color,
    level: clan.clanLevel,
    members: clan.members,
    warLeague: clan.warLeague?.name || null,
    capitalLeague: clan.capitalLeague?.name || null,
    warLogPublic: clan.isWarLogPublic,
    warWins: clan.warWins,
    badge: clan.badgeUrls?.small || null,
  };
});

// 클랜원 목록 (클랜 API 기준) + 개인 상세 (영웅 등)
const roster = [];
for (const r of clanResults) {
  if (!r.ok) continue;
  for (const m of r.clan.memberList || []) roster.push({ clanTag: r.cfg.tag, m });
}

const details = await pool(roster, async ({ m }) => {
  try {
    return await api(`/players/${enc(m.tag)}`);
  } catch (e) {
    errors.push(`플레이어 ${m.name}: ${e.message}`);
    return null;
  }
});

let members = roster.map(({ clanTag, m }, i) => {
  const p = details[i];
  const prev = prevByTag.get(m.tag);
  const heroes = p
    ? (p.heroes || []).filter((h) => h.village === 'home').map((h) => ({ name: h.name, level: h.level }))
    : prev?.heroes || [];
  return {
    tag: m.tag,
    name: m.name,
    clanTag,
    role: m.role,
    th: p?.townHallLevel ?? m.townHallLevel ?? prev?.th ?? null,
    exp: m.expLevel,
    trophies: m.trophies,
    donations: m.donations,
    received: m.donationsReceived,
    warPreference: p?.warPreference ?? prev?.warPreference ?? null,
    heroes,
    // 처음 저장되는 회차(이전 데이터 없음)에는 가입일을 알 수 없어 null
    firstSeen: prev?.clanTag === clanTag ? prev.firstSeen ?? null : prevMembers.length ? nowIso : null,
  };
});

// 동기화 실패한 클랜은 이전 데이터를 유지
const failedClanTags = new Set(config.clans.map((c) => c.tag).filter((t) => !okClanTags.has(t)));
members = members.concat(prevMembers.filter((m) => failedClanTags.has(m.clanTag)));

// ---------- join / leave events ----------
if (prevMembers.length) {
  const curByTag = new Map(members.map((m) => [m.tag, m]));
  for (const m of members) {
    const prev = prevByTag.get(m.tag);
    if (!prev) events.push({ type: 'join', at: nowIso, tag: m.tag, name: m.name, clanTag: m.clanTag, th: m.th });
    else if (prev.clanTag !== m.clanTag && okClanTags.has(m.clanTag))
      events.push({ type: 'move', at: nowIso, tag: m.tag, name: m.name, clanTag: m.clanTag, from: prev.clanTag, th: m.th });
  }
  for (const prev of prevMembers) {
    if (!okClanTags.has(prev.clanTag)) continue;
    if (!curByTag.has(prev.tag))
      events.push({ type: 'leave', at: nowIso, tag: prev.tag, name: prev.name, clanTag: prev.clanTag, th: prev.th });
  }
}
const keepAfter = now.getTime() - EVENT_KEEP_DAYS * 864e5;
events = events.filter((e) => new Date(e.at).getTime() >= keepAfter);

// ---------- 클랜전 (current war) ----------
const wars = {};
// 직전 전쟁(last)은 끝난 뒤에도 미공격자를 볼 수 있게 다음 전쟁이 끝날 때까지 남겨 둬요.
// 전쟁 로그와 맞춰 봐서 진짜 바로 직전 전쟁일 때만 남겨요.
async function withCheckedLast(c, war) {
  try {
    const log = await api(`/clans/${enc(c.tag)}/warlog?limit=5`, { allow404: true });
    if (log && !log.__forbidden) war.last = checkLast(war.last, war.members ? war : null, log);
  } catch (e) {
    errors.push(`전쟁 로그 ${c.name}: ${e.message}`);
  }
  return war;
}
await pool(config.clans, async (c) => {
  if (!okClanTags.has(c.tag)) {
    if (prevWars[c.tag]) wars[c.tag] = prevWars[c.tag];
    return;
  }
  try {
    const w = await api(`/clans/${enc(c.tag)}/currentwar`, { allow404: true });
    if (!w || w.__forbidden) {
      wars[c.tag] = { state: 'private', last: lastWarOf(prevWars[c.tag]) };
      return;
    }
    if (w.state === 'notInWar') {
      wars[c.tag] = await withCheckedLast(c, { state: 'notInWar', last: lastWarOf(prevWars[c.tag]) });
      return;
    }
    wars[c.tag] = await withCheckedLast(c, { ...mapWar(w, c.tag), last: lastWarOf(prevWars[c.tag], cocTime(w.startTime)) });
  } catch (e) {
    errors.push(`클랜전 ${c.name}: ${e.message}`);
    if (prevWars[c.tag]) wars[c.tag] = prevWars[c.tag];
  }
}, 4);

// ---------- 습격전 (capital raid) ----------
const raids = {};
const raidOf = (s) => ({
  state: s.state,
  startTime: cocTime(s.startTime),
  endTime: cocTime(s.endTime),
  members: (s.members || []).map((m) => ({
    tag: m.tag,
    name: m.name,
    attacks: m.attacks,
    limit: (m.attackLimit || 0) + (m.bonusAttackLimit || 0),
  })),
});
await pool(config.clans, async (c) => {
  if (!okClanTags.has(c.tag)) {
    if (prevRaids[c.tag]) raids[c.tag] = prevRaids[c.tag];
    return;
  }
  try {
    const r = await api(`/clans/${enc(c.tag)}/capitalraidseasons?limit=2`, { allow404: true });
    const s = r?.items?.[0];
    if (!s) {
      raids[c.tag] = null;
      return;
    }
    // 새 습격전이 시작돼도 지난주 미공격자를 볼 수 있게 직전 회차도 같이 저장해요
    const before = r.items[1];
    raids[c.tag] = { ...raidOf(s), last: s.state === 'ongoing' && before ? raidOf(before) : null };
  } catch (e) {
    errors.push(`습격전 ${c.name}: ${e.message}`);
    if (prevRaids[c.tag]) raids[c.tag] = prevRaids[c.tag];
  }
}, 4);

// ---------- 리그전 (CWL) ----------
const cwlIndex = await readJson('cwl/index.json', []);
const seasonFiles = new Map();
// 여러 클랜이 동시에 같은 시즌 파일을 열어도 한 객체를 공유하도록 Promise 를 캐시해요
const loadSeason = (season) => {
  if (!seasonFiles.has(season)) seasonFiles.set(season, readJson(`cwl/${season}.json`, { season, clans: {} }));
  return seasonFiles.get(season);
};
const warCache = new Map();

await pool(config.clans, async (c) => {
  if (!okClanTags.has(c.tag)) return;
  try {
    const g = await api(`/clans/${enc(c.tag)}/currentwar/leaguegroup`, { allow404: true });
    if (!g || g.__forbidden || !g.season) return;
    const season = await loadSeason(g.season);
    const prev = season.clans[c.tag] || { wars: [] };
    const clanInfo = clans.find((x) => x.tag === c.tag);
    const entry = {
      league: clanInfo?.warLeague || prev.league || null,
      state: g.state,
      group: (g.clans || []).map((x) => ({ tag: x.tag, name: x.name })),
      wars: [],
    };
    for (let ri = 0; ri < (g.rounds || []).length; ri++) {
      const round = ri + 1;
      const old = prev.wars.find((w) => w.round === round);
      if (old?.state === 'warEnded') {
        entry.wars.push(old);
        continue;
      }
      for (const wt of g.rounds[ri].warTags || []) {
        if (!wt || wt === '#0') continue;
        let w = warCache.get(wt);
        if (!w) {
          w = await api(`/clanwarleagues/wars/${enc(wt)}`, { allow404: true });
          warCache.set(wt, w);
        }
        if (!w || w.__forbidden) continue;
        if (w.clan?.tag !== c.tag && w.opponent?.tag !== c.tag) continue;
        const side = w.clan.tag === c.tag ? w.clan : w.opponent;
        const opp = w.clan.tag === c.tag ? w.opponent : w.clan;
        const oppByTag = new Map((opp.members || []).map((m) => [m.tag, m]));
        let result = null;
        if (w.state === 'warEnded') {
          result =
            side.stars !== opp.stars
              ? side.stars > opp.stars ? 'win' : 'lose'
              : side.destructionPercentage !== opp.destructionPercentage
                ? side.destructionPercentage > opp.destructionPercentage ? 'win' : 'lose'
                : 'tie';
        }
        entry.wars.push({
          round,
          warTag: wt,
          state: w.state,
          teamSize: w.teamSize,
          endTime: cocTime(w.endTime),
          result,
          stars: side.stars,
          destruction: side.destructionPercentage,
          opponent: { tag: opp.tag, name: opp.name, stars: opp.stars, destruction: opp.destructionPercentage },
          members: (side.members || [])
            .map((m) => {
              const a = m.attacks?.[0];
              const def = a ? oppByTag.get(a.defenderTag) : null;
              return {
                tag: m.tag,
                name: m.name,
                th: m.townhallLevel,
                pos: m.mapPosition,
                attack: a ? { stars: a.stars, destruction: a.destructionPercentage, targetPos: def?.mapPosition ?? null, targetTh: def?.townhallLevel ?? null } : null,
                defenseStars: m.bestOpponentAttack?.stars ?? 0,
              };
            })
            .sort((a, b) => a.pos - b.pos),
        });
        break;
      }
    }
    // API에서 사라진 이전 라운드는 유지
    for (const old of prev.wars) if (!entry.wars.some((w) => w.round === old.round)) entry.wars.push(old);
    entry.wars.sort((a, b) => a.round - b.round);
    season.clans[c.tag] = entry;
  } catch (e) {
    errors.push(`리그전 ${c.name}: ${e.message}`);
  }
}, 2);

for (const [name, sp] of seasonFiles) {
  const s = await sp;
  s.updatedAt = nowIso;
  await writeJson(`cwl/${name}.json`, s);
  if (!cwlIndex.includes(name)) cwlIndex.push(name);
}
cwlIndex.sort().reverse();

// ---------- write ----------
members.sort((a, b) => (b.th ?? 0) - (a.th ?? 0) || a.name.localeCompare(b.name));
await writeJson('clans.json', clans);
await writeJson('members.json', members);
await writeJson('events.json', events);
await writeJson('wars.json', wars);
await writeJson('raids.json', raids);

// 끝난 일반 클랜전을 기록에 추가 (같은 전쟁은 덮어써요). 종료 후 확정된 직전 전쟁도 넣어요
const endedWars = Object.entries(wars).flatMap(([clanTag, w]) => [[clanTag, w], [clanTag, w?.last?.partial ? null : w?.last]]);
for (const [clanTag, w] of endedWars) {
  if (w?.state !== 'warEnded' || w.type !== 'regular' || !w.members) continue;
  const id = `${clanTag}|${w.startTime}`;
  const rec = {
    id, clanTag, startTime: w.startTime, endTime: w.endTime, opponent: w.opponent?.name, attacksPerMember: w.attacksPerMember,
    members: w.members.map((m) => ({ tag: m.tag, name: m.name, th: m.th, attacks: m.attacks, three: m.three ?? 0, stars: m.stars })),
  };
  const i = warHistory.findIndex((x) => x.id === id);
  if (i >= 0) warHistory[i] = rec;
  else warHistory.push(rec);
}
warHistory.sort((a, b) => (a.startTime < b.startTime ? 1 : -1));
const perClanCount = {};
await writeJson('war_history.json', warHistory.filter((r) => (perClanCount[r.clanTag] = (perClanCount[r.clanTag] || 0) + 1) <= WAR_HISTORY_PER_CLAN));
await writeJson('cwl/index.json', cwlIndex);
await writeJson('meta.json', {
  // 동기화를 마친 시각. 화면의 '최근 동기화 날짜·시간' 이 이 값이에요
  updatedAt: new Date().toISOString(),
  clansOk: okClanTags.size,
  clansTotal: config.clans.length,
  members: members.length,
  errors: errors.slice(0, 50),
});

console.log(`동기화 완료: 클랜 ${okClanTags.size}/${config.clans.length}, 클랜원 ${members.length}명, 오류 ${errors.length}건`);
for (const e of errors.slice(0, 20)) console.log(' -', e);
if (okClanTags.size === 0) process.exit(1);
