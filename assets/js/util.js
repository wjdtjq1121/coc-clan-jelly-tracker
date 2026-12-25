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

// "12월 21일(월) 17:54" 처럼 날짜와 요일까지
export function dateFull(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일(${'일월화수목금토'[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// 동기화 시각처럼 기준 시간대가 정해진 값은 기기 설정과 상관없이 한국 시간(KST, UTC+9)으로 보여 줘요
const kstParts = (iso) => {
  const t = new Date(new Date(iso).getTime() + 9 * 3600e3);
  if (Number.isNaN(t.getTime())) return null;
  return {
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    w: '일월화수목금토'[t.getUTCDay()],
    hh: String(t.getUTCHours()).padStart(2, '0'),
    mm: String(t.getUTCMinutes()).padStart(2, '0'),
  };
};

// "12월 25일(금) 17:01"
export function dateFullKST(iso) {
  const p = iso ? kstParts(iso) : null;
  return p ? `${p.m}월 ${p.d}일(${p.w}) ${p.hh}:${p.mm}` : '-';
}

// "12/25 17:01" (좁은 화면용)
export function dateTimeKST(iso) {
  const p = iso ? kstParts(iso) : null;
  return p ? `${p.m}/${p.d} ${p.hh}:${p.mm}` : '-';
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

// 클립보드 복사. 막히면 직접 복사할 수 있게 창을 띄워요.
export async function copyText(text, btn) {
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    ok = false;
    window.prompt('자동 복사가 막혔어요. 아래 내용을 복사해 주세요.', text);
  }
  if (btn && ok) {
    const label = btn.textContent;
    btn.textContent = '복사됨! 카톡에 붙여 넣으세요';
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = label;
      btn.disabled = false;
    }, 2000);
  }
  return ok;
}

// 재촉 텍스트 조립: lines 가 비면 null
export function nagMessage(title, sub, names, closing = '공격 가주세요 🙏') {
  if (!names.length) return null;
  return [title, sub, '', '아직 공격권이 남은 분들:', ...names.map((n) => `- ${n}`), '', closing].filter((l) => l !== null && l !== undefined).join('\n');
}

// 영웅별 레벨 막대 (흰 눈금 = 이전 TH 최대 레벨)
export const heroRows = (m) =>
  m.heroDetail
    .map((h) => {
      const pctV = h.cap ? (h.level / h.cap) * 100 : null;
      const tick = h.cap && h.prevCap ? `<i class="tick" style="left:${(h.prevCap / h.cap) * 100}%"></i>` : '';
      const cls = h.cap && h.level >= h.cap ? 'is-max' : h.prevCap && h.level < h.prevCap ? 'is-behind' : '';
      return `<li class="hero-row ${cls}"><span>${esc(HERO_KO[h.name] || h.name)}</span>
        <span class="bar-track">${pctV != null ? `<i style="width:${Math.min(100, pctV)}%"></i>` : ''}${tick}</span>
        <span class="mono">${h.level}${h.cap ? `<small class="muted">/${h.cap}</small>` : ''}</span></li>`;
    })
    .join('');
