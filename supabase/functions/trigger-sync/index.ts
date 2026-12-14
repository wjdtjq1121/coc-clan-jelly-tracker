// 관리자 수동 동기화: 관리자 토큰을 확인한 뒤 GitHub Actions 워크플로를 실행해요.
// 필요한 시크릿: GH_DISPATCH_TOKEN (저장소 Actions 읽기/쓰기 권한의 fine-grained PAT)

const REPO = 'wjdtjq1121/coc-clan-jelly-tracker';
const WORKFLOW = 'sync-and-deploy.yml';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  let token = '';
  try {
    token = (await req.json())?.token ?? '';
  } catch {}
  if (!/^[0-9a-f-]{36}$/i.test(token)) return json({ ok: false, error: 'unauthorized' }, 401);

  // 관리자 토큰 확인 (DB 함수 admin_check)
  const url = Deno.env.get('SUPABASE_URL')!;
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
  const chk = await fetch(`${url}/rest/v1/rpc/admin_check`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  });
  if (!chk.ok || (await chk.json()) !== true) return json({ ok: false, error: 'unauthorized' }, 401);

  const gh = Deno.env.get('GH_DISPATCH_TOKEN');
  if (!gh) return json({ ok: false, error: 'not_configured' }, 500);
  const ghHeaders = { Authorization: `Bearer ${gh}`, Accept: 'application/vnd.github+json', 'User-Agent': 'clan-tracker-sync' };

  // 이미 돌고 있으면 새로 실행하지 않아요
  for (const status of ['queued', 'in_progress']) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?status=${status}&per_page=1`, { headers: ghHeaders });
    if (r.ok && (await r.json()).total_count > 0) return json({ ok: true, running: true });
  }

  const d = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: { ...ghHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (d.status !== 204) return json({ ok: false, error: 'github', status: d.status, detail: (await d.text()).slice(0, 200) }, 502);
  return json({ ok: true, started: true });
});
