// 클랜전 종료 시각에 맞춰 기다렸다가, 끝난 직후의 확정 기록(개인별 공격 횟수)을 받아 둬요.
// 매시간 동기화만으로는 전쟁이 끝나자마자 다음 전쟁을 잡는 클랜의 최종 기록을 놓쳐서 따로 돌려요.
//
//   node scripts/war-watch.mjs watch <out.json>   곧 끝나는 전쟁을 지켜보고 결과를 파일로 저장
//   node scripts/war-watch.mjs apply <out.json>   그 결과를 data/wars.json 에 반영
//
// 환경 변수: COC_API_TOKEN, COC_API_BASE (sync.mjs 와 같음), WATCH_AHEAD_MIN (기본 90)

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireToken, api, enc, sleep, mapWar, asLast } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WARS = path.join(ROOT, 'data', 'wars.json');
const AHEAD_MS = Number(process.env.WATCH_AHEAD_MIN || 90) * 60 * 1000;
const GRACE_MS = 15 * 60 * 1000; // 이미 끝났어도 이만큼까지는 종료 화면이 남아 있을 수 있어요
const PRE_MS = 45 * 1000; // 종료 직전 예비 기록
const POLL_MS = 15 * 1000;
const POLL_MAX_MS = 8 * 60 * 1000; // API 응답이 몇 분 늦게 바뀌는 걸 감안해요

const [mode, file] = process.argv.slice(2);
const readJson = async (f, fb) => {
  try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; }
};
const sleepUntil = (t) => sleep(Math.max(0, t - Date.now()));
const used = (w) => w.members.reduce((s, m) => s + m.attacks, 0);

async function fetchWar(tag) {
  const w = await api(`/clans/${enc(tag)}/currentwar`, { allow404: true });
  return !w || w.__forbidden || !w.clan ? null : w.state === 'notInWar' ? { state: 'notInWar' } : mapWar(w, tag);
}

async function watchOne(tag, known) {
  const end = new Date(known.endTime).getTime();
  const label = `${tag} vs ${known.opponent?.name}`;
  let best = null; // 같은 전쟁의 가장 최근 기록
  const take = async () => {
    try {
      const w = await fetchWar(tag);
      if (w?.startTime !== known.startTime) return w ? 'gone' : 'error';
      best = { ...w, snapshotAt: new Date().toISOString() };
      return w.state;
    } catch (e) {
      console.log(`  ${label}: ${e.message}`);
      return 'error';
    }
  };
  await sleepUntil(end - PRE_MS);
  let state = await take();
  await sleepUntil(end - 5000); // 종료 5초 전에 한 번 더
  if (state !== 'gone') state = await take();
  await sleepUntil(end + 2000);
  const until = Math.max(Date.now(), end) + POLL_MAX_MS;
  while (state !== 'warEnded' && state !== 'gone' && Date.now() < until) {
    state = await take();
    if (state !== 'warEnded' && state !== 'gone') await sleep(POLL_MS);
  }
  if (!best) return console.log(`✗ ${label}: 기록을 받지 못했어요 (${state})`), null;
  const per = best.attacksPerMember;
  console.log(`${best.state === 'warEnded' ? '✓ 종료 확정' : '△ 종료 직전'} ${label}: 공격 ${used(best)}/${best.members.length * per}, 미완료 ${best.members.filter((m) => m.attacks < per).length}명 (${best.snapshotAt})`);
  return best;
}

if (mode === 'watch') {
  requireToken();
  const wars = await readJson(WARS, {});
  const now = Date.now();
  const targets = Object.entries(wars).filter(([, w]) => {
    const end = w?.members && w.state === 'inWar' ? new Date(w.endTime).getTime() : NaN;
    return end > now - GRACE_MS && end < now + AHEAD_MS;
  });
  console.log(targets.length ? `지켜볼 전쟁 ${targets.length}개: ${targets.map(([t, w]) => `${t} (${w.endTime} 종료)`).join(', ')}` : '곧 끝나는 전쟁이 없어요.');
  const out = {};
  await Promise.all(targets.map(async ([tag, w]) => {
    const r = await watchOne(tag, w);
    if (r) out[tag] = r;
  }));
  await writeFile(file, JSON.stringify(out));
  console.log(`captured=${Object.keys(out).length}`);
} else if (mode === 'apply') {
  const got = await readJson(file, {});
  const wars = await readJson(WARS, {});
  let n = 0;
  for (const [tag, w] of Object.entries(got)) {
    const cur = wars[tag];
    if (!cur) continue;
    if (cur.members && cur.startTime === w.startTime) {
      // 아직 같은 전쟁이 저장돼 있으면 더 새 기록으로 바꿔요
      if (cur.state === 'warEnded' && w.state !== 'warEnded') continue;
      wars[tag] = { ...w, last: cur.last ?? null };
    } else {
      // 이미 다음 전쟁(또는 전쟁 없음)으로 넘어갔으면 직전 전쟁 칸에 넣어요
      const l = cur.last;
      const newer = !l?.startTime || l.startTime < w.startTime || (l.startTime === w.startTime && l.partial);
      if (!newer || (l?.missing && new Date(l.endTime).getTime() > new Date(w.endTime).getTime() + 2 * 864e5)) continue;
      cur.last = asLast(w);
    }
    n++;
  }
  if (n) await writeFile(WARS, JSON.stringify(wars, null, 1) + '\n');
  console.log(`applied=${n}`);
} else {
  console.error('사용법: node scripts/war-watch.mjs watch|apply <파일>');
  process.exit(1);
}
