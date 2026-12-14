import { esc, copyText } from '../util.js';

// 링크로만 들어오는 개인용 건물 완료 시간 계산기. 이 기기(localStorage)에만 저장돼요.
const KEY = 'coc-private-timers-v1';
const MIN_ROWS = 6;

const load = () => {
  try {
    const rows = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
};
const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));
const blank = () => ({ id: Math.random().toString(36).slice(2, 10), end: null, label: '' });

// "12:16" → 12시간 16분, "1:2:30" → 1일 2시간 30분, "2d 4h 15m" / "2일 4시간 15분"도 받아요
export function parseDuration(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d+)\s*[:：]\s*(\d+)(?:\s*[:：]\s*(\d+))?$/);
  if (m) {
    const [a, b, c] = m.slice(1).map((x) => (x == null ? null : Number(x)));
    return c == null ? (a * 60 + b) * 60000 : ((a * 24 + b) * 60 + c) * 60000;
  }
  const unit = { d: 1440, 일: 1440, h: 60, 시간: 60, 시: 60, m: 1, 분: 1 };
  const re = /(\d+)\s*(일|시간|시|분|d|h|m)/g;
  let total = 0;
  let found = false;
  let rest = s;
  for (const x of s.matchAll(re)) {
    total += Number(x[1]) * unit[x[2]];
    found = true;
    rest = rest.replace(x[0], '');
  }
  if (found && !rest.trim()) return total * 60000;
  if (/^\d+$/.test(s)) return Number(s) * 60000; // 숫자만 쓰면 분
  return null;
}

const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// 오전 11:20 / 내일 오후 1:31 / 12/17(목) 오후 9:32
export function clock(ms, now = Date.now()) {
  const d = new Date(ms);
  const h = d.getHours();
  const t = `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  const days = Math.round((dayStart(d) - dayStart(new Date(now))) / 86400000);
  if (days === 0) return t;
  if (days === 1) return `내일 ${t}`;
  return `${d.getMonth() + 1}/${d.getDate()}(${DOW[d.getDay()]}) ${t}`;
}

const left = (ms, now = Date.now()) => {
  if (ms <= now) return '완료';
  const min = Math.ceil((ms - now) / 60000);
  const d = Math.floor(min / 1440);
  return `${d ? `${d}일 ` : ''}${Math.floor((min % 1440) / 60)}시간 ${min % 60}분 남음`;
};

// 남은 시간 입력칸에 다시 채워 넣을 값 (시:분)
const toInput = (ms, now = Date.now()) => {
  const min = Math.max(0, Math.ceil((ms - now) / 60000));
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
};

export default function timer(root) {
  document.title = '건물 완료 시간 계산기';
  let rows = load();
  while (rows.length < MIN_ROWS) rows.push(blank());

  const sorted = () => rows.filter((r) => r.end).sort((a, b) => a.end - b.end);
  const textOut = (now = Date.now()) => sorted().map((r) => `${clock(r.end, now)} ${r.label}`.trimEnd()).join('\n');

  function renderRows() {
    const now = Date.now();
    root.querySelector('#t-rows').innerHTML = rows
      .map(
        (r, i) => `<li class="t-row" data-id="${r.id}">
        <span class="t-no muted">${i + 1}</span>
        <input class="t-dur mono" inputmode="numeric" placeholder="시:분" aria-label="${i + 1}번 남은 시간" value="${r.end ? esc(toInput(r.end, now)) : ''}">
        <input class="t-label" placeholder="메모 (예: 계정1 대장간)" aria-label="${i + 1}번 메모" value="${esc(r.label)}">
        <span class="t-end" data-end="${r.id}"></span>
        <button type="button" class="btn btn-sm btn-ghost t-del" aria-label="${i + 1}번 지우기">✕</button>
      </li>`,
      )
      .join('');
    tick();
  }

  function tick() {
    const now = Date.now();
    for (const r of rows) {
      const el = root.querySelector(`[data-end="${r.id}"]`);
      if (!el) continue;
      el.innerHTML = r.end ? `<b>${esc(clock(r.end, now))}</b> <small class="${r.end <= now ? 'stat-good' : 'muted'}">${left(r.end, now)}</small>` : r.err ? '<small class="stat-bad">형식: 12:16</small>' : '';
    }
    const out = textOut(now);
    root.querySelector('#t-out').textContent = out || '남은 시간을 입력하면 여기에 완료 시간 순으로 정리돼요.';
    root.querySelector('#t-copy').disabled = !out;
  }

  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">개인용</p><h1>건물 완료 시간 계산기</h1>
      <p>남은 시간을 <code>시:분</code>으로 넣으면 지금 시각 기준으로 끝나는 시간을 계산해요. <code>일:시:분</code>, <code>2일 4시간</code>도 돼요. 이 기기에만 저장돼요.</p></div></div>
    <section class="panel">
      <ol class="t-rows" id="t-rows"></ol>
      <div class="t-actions">
        <button type="button" class="btn btn-sm" id="t-add">＋ 칸 추가</button>
        <button type="button" class="btn btn-sm btn-ghost" id="t-clear">전체 비우기</button>
      </div>
    </section>
    <section class="panel">
      <header class="panel-head"><h2>완료 시간 순</h2><button type="button" class="btn btn-sm btn-primary" id="t-copy">텍스트 복사</button></header>
      <pre class="t-out" id="t-out"></pre>
    </section>`;
  renderRows();

  const rowOf = (el) => rows.find((r) => r.id === el.closest('.t-row')?.dataset.id);

  // 남은 시간은 입력을 마칠 때(포커스 이동·엔터) 그 순간 기준으로 완료 시각을 고정해요
  root.onchange = (e) => {
    const r = rowOf(e.target);
    if (!r) return;
    if (e.target.classList.contains('t-dur')) {
      const raw = e.target.value.trim();
      const ms = parseDuration(raw);
      r.err = raw && ms == null;
      r.end = ms == null ? null : Date.now() + ms;
      if (r.end) e.target.value = toInput(r.end);
    }
    save(rows.map(({ err, ...x }) => x));
    tick();
  };
  root.oninput = (e) => {
    const r = rowOf(e.target);
    if (r && e.target.classList.contains('t-label')) {
      r.label = e.target.value;
      save(rows.map(({ err, ...x }) => x));
      tick();
    }
  };
  root.onkeydown = (e) => {
    if (e.key !== 'Enter' || !e.target.matches('.t-dur, .t-label')) return;
    e.preventDefault();
    const inputs = [...root.querySelectorAll('.t-dur, .t-label')];
    inputs[inputs.indexOf(e.target) + 1]?.focus();
  };
  root.onclick = (e) => {
    if (e.target.closest('#t-add')) {
      rows.push(blank());
      save(rows);
      renderRows();
      root.querySelectorAll('.t-dur')[rows.length - 1]?.focus();
    } else if (e.target.closest('.t-del')) {
      const r = rowOf(e.target);
      rows = rows.filter((x) => x !== r);
      while (rows.length < MIN_ROWS) rows.push(blank());
      save(rows);
      renderRows();
    } else if (e.target.closest('#t-clear')) {
      if (!confirm('입력한 내용을 모두 지울까요?')) return;
      rows = Array.from({ length: MIN_ROWS }, blank);
      save(rows);
      renderRows();
    } else if (e.target.closest('#t-copy')) {
      copyText(textOut(), e.target.closest('#t-copy'));
    }
  };

  const iv = setInterval(tick, 15000);
  return () => clearInterval(iv);
}
