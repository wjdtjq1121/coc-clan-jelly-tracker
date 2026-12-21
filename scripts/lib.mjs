// sync.mjs 와 war-watch.mjs 가 같이 쓰는 CoC API 호출 · 클랜전 변환
const TOKEN = process.env.COC_API_TOKEN;
const BASE = (process.env.COC_API_BASE || 'https://cocproxy.royaleapi.dev/v1').replace(/\/$/, '');

export function requireToken() {
  if (TOKEN) return;
  console.error('COC_API_TOKEN 이 없어요. 저장소 Settings → Secrets 에 등록해 주세요.');
  process.exit(1);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const enc = (tag) => encodeURIComponent(tag.startsWith('#') ? tag : `#${tag}`);

export async function api(p, { allow404 = false } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res;
    try {
      res = await fetch(`${BASE}${p}`, {
        headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      if (attempt === 3) throw new Error(`${p}: ${e.message}`);
      await sleep(1000 * attempt);
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404 && allow404) return null;
    if (res.status === 403 && allow404) return { __forbidden: true };
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(1500 * attempt);
      continue;
    }
    let reason = '';
    try { reason = (await res.json()).reason || ''; } catch {}
    throw new Error(`${p}: HTTP ${res.status} ${reason}`);
  }
}

// CoC 시간 형식 20261211T083000.000Z -> ISO
export const cocTime = (s) =>
  s ? s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6') : null;

// currentwar 응답 -> 저장 형식 (우리 클랜 쪽 기준)
export function mapWar(w, clanTag) {
  const side = (w.clan?.tag === clanTag ? w.clan : w.opponent) || {};
  const opp = (w.clan?.tag === clanTag ? w.opponent : w.clan) || {};
  return {
    state: w.state,
    type: w.attacksPerMember === 1 ? 'cwl' : 'regular',
    teamSize: w.teamSize,
    attacksPerMember: w.attacksPerMember ?? 2,
    startTime: cocTime(w.startTime),
    endTime: cocTime(w.endTime),
    stars: side.stars ?? 0,
    destruction: side.destructionPercentage ?? 0,
    opponent: { tag: opp.tag, name: opp.name, stars: opp.stars ?? 0, destruction: opp.destructionPercentage ?? 0 },
    members: (side.members || [])
      .map((m) => ({
        tag: m.tag,
        name: m.name,
        th: m.townhallLevel,
        pos: m.mapPosition,
        attacks: m.attacks?.length || 0,
        stars: (m.attacks || []).reduce((s, a) => s + a.stars, 0),
        three: (m.attacks || []).filter((a) => a.stars === 3).length,
      }))
      .sort((a, b) => a.pos - b.pos),
  };
}

// 끝난 전쟁 기록으로 다듬기. 종료 화면(warEnded)을 못 본 기록은 partial 로 표시해요
export function asLast(w) {
  const { last, ...rest } = w;
  return w.state === 'warEnded' ? rest : { ...rest, state: 'warEnded', partial: true };
}

// 직전 전쟁: 방금까지 보이던 전쟁이 끝나서 바뀌었으면 그 기록을, 아니면 이미 보관하던 기록을 이어 가요.
export function lastWarOf(prev, curStart = null) {
  if (prev?.members && prev.state !== 'preparation' && prev.startTime !== curStart) return asLast(prev);
  return prev?.last || null;
}

// 전쟁 로그(개인별 공격 없음)의 가장 최근 일반 클랜전으로 직전 기록이 진짜 직전 것인지 확인해요.
// 보관 중인 기록이 더 예전 전쟁이면 버리고, 결과 요약만 남겨요 (예전 전쟁을 직전 전쟁처럼 보여 주지 않으려고요).
const SAME_WAR_MS = 10 * 60 * 1000;
const sameWar = (w, x) => {
  if (!w?.endTime) return false;
  const d = Math.abs(x.end - new Date(w.endTime).getTime());
  // 종료 시각이 조금 달라도 상대가 같고 이틀 안이면 같은 전쟁으로 봐요
  return d < SAME_WAR_MS || (!!w.opponent?.tag && w.opponent.tag === x.opponent.tag && d < 2 * 864e5);
};
export function checkLast(last, cur, log) {
  const items = (log?.items || [])
    .filter((x) => x?.endTime && x.opponent?.tag && x.attacksPerMember !== 1)
    .map((x) => ({ ...x, end: new Date(cocTime(x.endTime)).getTime() }))
    .filter((x) => !Number.isNaN(x.end) && !sameWar(cur, x)) // 지금 전쟁 자체는 직전 전쟁이 아니에요
    .sort((a, b) => b.end - a.end);
  const top = items[0];
  if (!top || last?.type === 'cwl') return last;
  // 보관 중인 기록이 로그의 최신 전쟁과 같거나 더 최근이면 그대로 둬요
  if (last && (sameWar(last, top) || new Date(last.endTime).getTime() > top.end)) return last;
  return {
    state: 'warEnded', missing: true, type: 'regular', teamSize: top.teamSize, attacksPerMember: top.attacksPerMember ?? 2,
    endTime: cocTime(top.endTime), stars: top.clan?.stars ?? null, destruction: top.clan?.destructionPercentage ?? null,
    attacksUsed: top.clan?.attacks ?? null,
    opponent: { tag: top.opponent.tag, name: top.opponent.name, stars: top.opponent.stars ?? null, destruction: top.opponent.destructionPercentage ?? null },
  };
}
