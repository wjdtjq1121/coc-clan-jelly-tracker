export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmt = (n) => (n == null || Number.isNaN(n) ? '-' : Number(n).toLocaleString('ko-KR'));

export const pct = (n, d = 0) => (n == null || Number.isNaN(n) ? '-' : `${Number(n).toFixed(d)}%`);

export function timeAgo(iso) {
  if (!iso) return '-';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return '방금';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  return `${Math.floor(diff / 86400)}일 전`;
}

export function dateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function remaining(iso) {
  if (!iso) return '';
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  if (s <= 0) return '종료';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h >= 24 ? `${Math.floor(h / 24)}일 ${h % 24}시간 남음` : `${h}시간 ${m}분 남음`;
}

// "#ABC" / "abc" / "ABC" -> "#ABC". 게임에서는 O를 0으로 써요.
export const normTag = (s) => {
  const t = String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0');
  return t ? `#${t}` : '';
};
export const tagPath = (tag) => String(tag).replace(/^#/, '');

export const ROLE = { leader: '대표', coLeader: '공동대표', admin: '장로', member: '멤버' };
export const ROLE_ORDER = { leader: 0, coLeader: 1, admin: 2, member: 3 };

export const HERO_KO = {
  'Barbarian King': '바바리안 킹',
  'Archer Queen': '아처 퀸',
  'Minion Prince': '미니언 프린스',
  'Grand Warden': '그랜드 워든',
  'Royal Champion': '로열 챔피언',
  'Dragon Duke': '드래곤 듀크',
};
export const HERO_ORDER = Object.keys(HERO_KO);

export const BUILD = { full: '풀방', over: '오버홀' };

export const WAR_STATE = {
  preparation: '준비 중',
  inWar: '전쟁 중',
  warEnded: '종료',
  notInWar: '전쟁 없음',
  private: '전쟁 기록 비공개',
};
export const RESULT = { win: '승리', lose: '패배', tie: '무승부' };

export const LEAGUE_KO = (name) => {
  if (!name) return '리그 정보 없음';
  const map = { Champion: '챔피언', Master: '마스터', Crystal: '크리스탈', Gold: '골드', Silver: '실버', Bronze: '브론즈', Unranked: '배치 전' };
  return name.replace(/League /, '').replace(/^(\w+)/, (w) => map[w] || w).replace(/ III$/, ' 3').replace(/ II$/, ' 2').replace(/ I$/, ' 1');
};

export const thBadge = (th) => `<span class="th mono" title="타운홀 ${esc(th)}">${esc(th ?? '?')}</span>`;

export const dots = (used, max) => {
  if (max == null) return '<span class="muted">-</span>';
  let s = '<span class="dots" aria-label="' + used + '/' + max + '">';
  for (let i = 0; i < max; i++) s += `<i class="${i < used ? 'on' : ''}"></i>`;
  return s + `</span><span class="mono dots-num">${used}/${max}</span>`;
};

export const clanChip = (clan) =>
  clan ? `<span class="chip" style="--c:${esc(clan.color)}"><i></i>${esc(clan.name)}</span>` : '<span class="muted">-</span>';

export const bar = (value, color, label = '') =>
  `<span class="bar-track"><i style="width:${Math.max(0, Math.min(100, value || 0))}%;background:${color || 'var(--accent)'}"></i></span>${label}`;

export const debounce = (fn, ms = 150) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
