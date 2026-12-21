// 정시 깨우기: Supabase 크론(pg_cron)이 10분마다 불러요.
// GitHub Actions 의 예약 실행(schedule)은 몇 시간씩 밀리거나 빠져서, 여기서 시각을 보고 워크플로를 직접 실행해요.
//  - 동기화(sync-and-deploy): 마지막 실행이 55분보다 오래됐으면 실행
//  - 전쟁 종료 감시(war-watch): 30분 안에 끝나는 클랜전이 있으면 실행
// 여러 번 불러도 조건이 맞을 때만, 이미 돌고 있지 않을 때만 실행해서 누가 불러도 해가 없어요.
// 필요한 시크릿: GH_DISPATCH_TOKEN (trigger-sync 와 같음)

const REPO = 'wjdtjq1121/coc-clan-jelly-tracker';
const SYNC = 'sync-and-deploy.yml';
const WATCH = 'war-watch.yml';
const SYNC_EVERY_MS = 55 * 60 * 1000;
const WATCH_AHEAD_MS = 30 * 60 * 1000; // 종료 이만큼 전부터 지켜봐요
const WATCH_GRACE_MS = 12 * 60 * 1000; // 끝난 뒤에도 이만큼까지는 종료 화면을 받을 수 있어요

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async () => {
  const gh = Deno.env.get('GH_DISPATCH_TOKEN');
  if (!gh) return json({ ok: false, error: 'not_configured' }, 500);
  const headers = { Authorization: `Bearer ${gh}`, Accept: 'application/vnd.github+json', 'User-Agent': 'clan-tracker-cron' };
  const api = (p: string, init: RequestInit = {}) =>
    fetch(`https://api.github.com/repos/${REPO}/${p}`, { ...init, headers: { ...headers, ...(init.headers || {}) } });

  const active = async (wf: string) => {
    for (const status of ['queued', 'in_progress']) {
      const r = await api(`actions/workflows/${wf}/runs?status=${status}&per_page=1`);
      if (r.ok && (await r.json()).total_count > 0) return true;
    }
    return false;
  };
  const dispatch = async (wf: string) => {
    const r = await api(`actions/workflows/${wf}/dispatches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main' }),
    });
    return r.status === 204 ? 'started' : `error ${r.status}`;
  };

  const out: Record<string, unknown> = { ok: true };
  const now = Date.now();

  // 1) 전쟁 종료 감시: 저장된 전쟁 기록에서 곧 끝나는 전쟁을 찾아요
  try {
    // 공개 저장소라 토큰 없이 읽어요 (토큰은 Actions 권한만 있어요)
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/data/wars.json?t=${now}`);
    const wars = r.ok ? await r.json() : {};
    const ending = Object.entries(wars as Record<string, { state?: string; endTime?: string; members?: unknown }>).filter(([, w]) => {
      const end = w?.members && w.state === 'inWar' && w.endTime ? new Date(w.endTime).getTime() : NaN;
      return end > now - WATCH_GRACE_MS && end < now + WATCH_AHEAD_MS;
    });
    out.ending = ending.map(([tag, w]) => `${tag} ${w.endTime}`);
    out.watch = !ending.length ? 'idle' : (await active(WATCH)) ? 'running' : await dispatch(WATCH);
  } catch (e) {
    out.watch = `error ${(e as Error).message}`;
  }

  // 2) 매시간 동기화
  try {
    const r = await api(`actions/workflows/${SYNC}/runs?per_page=1`);
    const last = r.ok ? (await r.json()).workflow_runs?.[0] : null;
    const age = last ? now - new Date(last.created_at).getTime() : Infinity;
    out.syncAgeMin = Number.isFinite(age) ? Math.round(age / 60000) : null;
    out.sync = age < SYNC_EVERY_MS ? 'fresh' : (await active(SYNC)) ? 'running' : await dispatch(SYNC);
  } catch (e) {
    out.sync = `error ${(e as Error).message}`;
  }

  console.log(JSON.stringify(out));
  return json(out);
});
