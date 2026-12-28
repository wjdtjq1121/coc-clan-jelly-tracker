// Supabase REST 호출 (라이브러리 없이 fetch 로)
import { store } from './data.js';

const TOKEN_KEY = 'admin-token';
const DEVICE_KEY = 'device-id';

export const admin = { ok: false, token: localStorage.getItem(TOKEN_KEY) };
const listeners = new Set();
export const onAdminChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(admin.ok));

function cfg() {
  const s = store.config?.supabase;
  if (!s?.url || !s?.key) throw new Error('Supabase 설정이 없어요.');
  return s;
}

async function req(path, { method = 'GET', body } = {}) {
  const { url, key } = cfg();
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    cache: 'no-store',
    headers: { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
  return data;
}
const rpc = (fn, args) => req(`rpc/${fn}`, { method: 'POST', body: args });

export function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID?.() || String(Math.random()).slice(2);
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

// 다음 리그전 시즌: 10일까지는 이번 달, 그 뒤로는 다음 달
export function targetSeason(d = new Date()) {
  const t = new Date(d.getFullYear(), d.getMonth() + (d.getDate() > 10 ? 1 : 0), 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
}

// ---------- 참여 신청 ----------
export async function getVotes(season) {
  const rows = await req(`cwl_votes?season=eq.${encodeURIComponent(season)}&select=player_tag,player_name,vote,source,updated_at`);
  return Object.fromEntries(rows.map((r) => [r.player_tag, r]));
}
export const castVote = (season, tag, name, vote) =>
  rpc('cast_vote', { p_season: season, p_tag: tag, p_name: name, p_vote: vote, p_device: deviceId() });
export const adminSetVote = (season, tag, name, vote) =>
  rpc('admin_set_vote', { p_token: admin.token, p_season: season, p_tag: tag, p_name: name, p_vote: vote });

// ---------- 명단 ----------
export const getRoster = (season) =>
  req(`cwl_roster?season=eq.${encodeURIComponent(season)}&select=player_tag,player_name,clan_tag,position,sort_order,reason,updated_at&order=sort_order`);
export const saveRoster = (season, rows) => rpc('admin_save_roster', { p_token: admin.token, p_season: season, p_rows: rows });

// ---------- 리그전 구성 (쓸 클랜과 15인/30인) ----------
export const ROSTER_SIZES = [15, 30];
// 그 시즌에 저장된 구성이 없으면 가장 최근 시즌 구성, 그것도 없으면 config.json 기본값을 써요
export async function getRosterConfig(season) {
  try {
    const rows = await req(`cwl_roster_config?season=lte.${encodeURIComponent(season)}&select=season,clans&order=season.desc&limit=1`);
    const clans = (rows[0]?.clans || [])
      .filter((c) => store.clanByTag[c.tag] && ROSTER_SIZES.includes(c.size))
      .map((c) => ({ tag: c.tag, size: c.size }));
    if (clans.length) return { clans, from: rows[0].season };
  } catch {}
  return { clans: (store.config.roster?.clans || []).map((c) => ({ tag: c.tag, size: c.size })), from: null };
}
// 리그전 화면용: 그 시즌에 쓰던 구성(없으면 가장 가까운 구성)의 클랜 태그를 채우는 순서대로 돌려줘요
export async function rosterClanTags(season) {
  try {
    const rows = await req('cwl_roster_config?select=season,clans&order=season.desc');
    const valid = rows
      .map((r) => ({ season: r.season, tags: (r.clans || []).map((c) => c.tag).filter((t) => store.clanByTag[t]) }))
      .filter((r) => r.tags.length);
    const pick = valid.find((r) => r.season <= season) || valid[valid.length - 1];
    if (pick) return pick.tags;
  } catch {}
  return (store.config.roster?.clans || []).map((c) => c.tag).filter((t) => store.clanByTag[t]);
}
export const saveRosterConfig = (season, clans) => rpc('admin_save_roster_config', { p_token: admin.token, p_season: season, p_clans: clans });
// 리그전 명단 보드용: 저장된 리그전 구성(클랜·정원)을 최근 시즌부터 돌려줘요. 없으면 config.json 기본값
// (시즌 선택이 없는 fallback 은 null 로 돌려서, 보드가 '그 명단'인지 알 수 있게 해요)
export async function getRosterConfigs() {
  try {
    const rows = await req('cwl_roster_config?select=season,clans&order=season.desc');
    const list = rows
      .map((r) => ({ season: r.season, clans: (r.clans || []).filter((c) => store.clanByTag[c.tag] && ROSTER_SIZES.includes(c.size)).map((c) => ({ tag: c.tag, size: c.size })) }))
      .filter((r) => r.clans.length);
    if (list.length) return list;
  } catch {}
  const clans = (store.config.roster?.clans || []).map((c) => ({ tag: c.tag, size: c.size })).filter((c) => store.clanByTag[c.tag]);
  return clans.length ? [{ season: null, clans }] : [];
}

// ---------- 관리자 ----------
export async function adminInit() {
  if (!admin.token) return false;
  try {
    admin.ok = await rpc('admin_check', { p_token: admin.token });
  } catch {
    admin.ok = false;
  }
  if (!admin.ok) {
    admin.token = null;
    localStorage.removeItem(TOKEN_KEY);
  }
  emit();
  return admin.ok;
}

export async function adminLogin(code) {
  const r = await rpc('admin_login', { p_code: code });
  if (r?.ok) {
    admin.token = r.token;
    admin.ok = true;
    localStorage.setItem(TOKEN_KEY, r.token);
    emit();
    return { ok: true };
  }
  const msg = {
    wrong: `코드가 맞지 않아요.${r?.left != null ? ` (${r.left}번 더 틀리면 10분 잠금)` : ''}`,
    locked: '여러 번 틀려서 잠겼어요. 10분 뒤에 다시 시도해 주세요.',
    not_configured: '아직 관리자 코드가 설정되지 않았어요.',
  }[r?.error];
  return { ok: false, message: msg || '로그인하지 못했어요.' };
}

export async function adminLogout() {
  try {
    if (admin.token) await rpc('admin_logout', { p_token: admin.token });
  } catch {}
  admin.token = null;
  admin.ok = false;
  localStorage.removeItem(TOKEN_KEY);
  emit();
}

// 관리자 요청이 unauthorized 로 실패하면 인증을 풀어요
export async function adminCall(fn) {
  try {
    return await fn();
  } catch (e) {
    if (/unauthorized/.test(e.message)) {
      await adminLogout();
      throw new Error('관리자 인증이 해제됐어요. 다시 관리자 모드로 들어와 주세요.');
    }
    throw e;
  }
}

// ---------- 수동 동기화 (Edge Function → GitHub Actions) ----------
export async function triggerSync() {
  const { url, key } = cfg();
  const res = await fetch(`${url}/functions/v1/trigger-sync`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: admin.token }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await adminLogout();
    throw new Error('관리자 인증이 해제됐어요. 다시 관리자 모드로 들어와 주세요.');
  }
  if (!data.ok) throw new Error(data.error === 'not_configured' ? 'GitHub 토큰이 아직 등록되지 않았어요' : data.error || `HTTP ${res.status}`);
  return data;
}

// ---------- 수동 추가 참여자 ----------
// 게임 태그에는 M이 쓰이지 않아서 "#M..." 은 실제 태그와 겹치지 않아요
export const isManualTag = (tag) => /^#M/.test(tag);
export function manualTag() {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let t = '#M';
  for (let i = 0; i < 9; i++) t += chars[Math.floor(Math.random() * chars.length)];
  return t;
}

// 관리자: 여러 명을 참여 목록에서 빼기 (투표·명단 모두 삭제)
export const adminClearVotes = (season, tags) => rpc('admin_clear_votes', { p_token: admin.token, p_season: season, p_tags: tags });

// ---------- 클랜원 운영 메모 (관리자만 읽고 써요) ----------
export async function getMemberNotes() {
  const rows = await rpc('admin_get_member_notes', { p_token: admin.token });
  return Object.fromEntries(rows.map((r) => [r.player_tag, r]));
}
export const saveMemberNote = (tag, name, combo, memo) =>
  rpc('admin_save_member_note', { p_token: admin.token, p_tag: tag, p_name: name, p_combo: combo, p_memo: memo });
