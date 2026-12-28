// 리그전 명단 보드 (명단 내보내기): 리그전 명단(주전 배정)에 있는 클랜만 모아 보여 주고 PNG 로 저장해요.
import { store } from './data.js';
import { getRoster, getRosterConfigs } from './db.js';
import { esc, LEAGUE_KO, dateFullKST } from './util.js';

const SITE = 'wjdtjq1121.github.io/coc-clan-jelly-tracker';
const monthLabel = (s) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월`;

// ---------- 데이터 ----------
// 리그전 명단(주전 배정)에 들어 있는 클랜과 인원만으로 보드를 만들어요.
// 보는 중인 리그전 시즌의 명단이 있으면 그 달, 없으면 가장 최근에 저장된 리그전 명단을 써요.
export async function loadBoard(leagueSeasonKey) {
  const leagueMonth = String(leagueSeasonKey || '').slice(0, 7);
  const cfgs = await getRosterConfigs();
  if (!cfgs.length) return null;
  const cfg = cfgs.find((c) => c.season === leagueMonth) || cfgs[0];
  if (!cfg.season) return null;
  const rows = await getRoster(cfg.season);
  const main = rows.filter((r) => r.position === 'main' && r.clan_tag);
  const byClan = new Map();
  for (const r of main) {
    if (!byClan.has(r.clan_tag)) byClan.set(r.clan_tag, []);
    byClan.get(r.clan_tag).push(r);
  }
  const sizeBy = Object.fromEntries(cfg.clans.map((c) => [c.tag, c.size]));
  // 구성(채우는) 순서대로, 명단에 주전이 있는 클랜만 보여요
  const tags = [...cfg.clans.map((c) => c.tag), ...byClan.keys()].filter((t, i, a) => a.indexOf(t) === i);
  const clans = tags
    .filter((t) => byClan.has(t))
    .map((tag) => {
      const c = store.clanByTag[tag];
      const players = [...byClan.get(tag)]
        .map((r) => ({ tag: r.player_tag, name: r.player_name, th: store.memberByTag[r.player_tag]?.th ?? null, order: r.sort_order || 0 }))
        .sort((a, b) => (b.th ?? -1) - (a.th ?? -1) || a.order - b.order);
      return {
        tag,
        name: c?.name || tag,
        color: c?.color || '#a78bfa',
        badge: c?.badge || '',
        tier: c?.warLeague ? LEAGUE_KO(c.warLeague) : '',
        size: sizeBy[tag] ?? null,
        players,
      };
    });
  if (!clans.length) return null;
  const rowsN = Math.max(...clans.map((c) => Math.max(c.size || 0, c.players.length)));
  const total = clans.reduce((n, c) => n + c.players.length, 0);
  const baseDate = store.meta?.updatedAt ? dateFullKST(store.meta.updatedAt).split('(')[0] : '오늘';
  return {
    season: cfg.season,
    eyebrow: `// CWL ROSTER · ${cfg.season}`,
    title: `${monthLabel(cfg.season)} 리그전 명단`,
    clans,
    rows: rowsN,
    total,
    baseDate,
    footNote: `${baseDate} 기준 · 클랜별 TH 높은 순 · 오른쪽 숫자 = TH`,
  };
}

// ---------- 화면 미리보기 (DOM) ----------
export function boardHtml(b) {
  return `<div class="cwb" style="--cols:${b.clans.length}">
    <header class="cwb-top">
      <div><p class="cwb-eyebrow">${esc(b.eyebrow)}</p><h3 class="cwb-title">${esc(b.title)}</h3></div>
      <div class="cwb-meta"><b>JELLY HQ</b><span>클랜 ${b.clans.length}곳 · 주전 ${b.total}명</span></div>
    </header>
    <div class="cwb-table" role="table" aria-label="${esc(b.title)}">
      <div class="cwb-row cwb-hrow" role="row">
        <div class="cwb-idx" role="columnheader"></div>
        ${b.clans
          .map(
            (c) => `<div class="cwb-ch" role="columnheader" style="--c:${esc(c.color)}">
          <i class="cwb-strip"></i>
          <div class="cwb-badge">${c.badge ? `<img src="${esc(c.badge)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : esc(c.name.slice(0, 1))}</div>
          <b class="cwb-name">${esc(c.name)}</b>
          ${c.tier ? `<span class="cwb-tier">${esc(c.tier)}</span>` : '<span class="cwb-tier cwb-none"></span>'}
          <span class="cwb-tag">${esc(c.tag)}</span>
          <span class="cwb-count ${c.size && c.players.length > c.size ? 'over' : ''}">${c.players.length}${c.size ? `/${c.size}` : ''}</span>
        </div>`,
          )
          .join('')}
      </div>
      ${Array.from(
        { length: b.rows },
        (_, i) => `<div class="cwb-row ${i % 2 ? '' : 'odd'}" role="row">
        <div class="cwb-idx" role="rowheader">${i + 1}</div>
        ${b.clans
          .map((c) => {
            const p = c.players[i];
            return `<div class="cwb-cell" role="cell">${p ? `<span class="cwb-pname">${esc(p.name)}</span>${p.th != null ? `<span class="cwb-th">${esc(p.th)}</span>` : ''}` : ''}</div>`;
          })
          .join('')}
      </div>`,
      ).join('')}
    </div>
    <footer class="cwb-foot"><span>${esc(b.footNote)}</span><span>${esc(SITE)}</span></footer>
  </div>`;
}

// ---------- PNG 저장 (canvas) ----------
// 외부 배지(api-assets.clashofclans.com)는 CORS 헤더가 없어 그대로 그리면 canvas 가 오염돼요.
// CORS 를 허용하는 이미지 프록시를 거쳐 읽고, 그래도 안 되면 클랜 배지 모양을 직접 그려요.
const BADGE_PROXY = (url) => `https://wsrv.nl/?url=${encodeURIComponent(url)}&output=png`;

async function loadBadge(url) {
  if (!url) return null;
  for (const src of [BADGE_PROXY(url), url]) {
    try {
      const res = await fetch(src, { mode: 'cors' });
      if (!res.ok) continue;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.src = objUrl;
        await img.decode();
        if (img.naturalWidth) {
          // blob URL 은 같은 출처라 canvas 를 오염시키지 않아요. 다 그린 뒤 해제하려고 표시해 둬요
          img._objUrl = objUrl;
          return img;
        }
      } catch {}
      URL.revokeObjectURL(objUrl);
    } catch {}
  }
  return null;
}

async function ensureFonts() {
  if (!document.fonts?.load) return;
  const sample = '가나다 ABC 123';
  try {
    await Promise.all([500, 600, 700, 800].map((w) => document.fonts.load(`${w} 16px "Pretendard Variable"`, sample)));
    await document.fonts.ready;
  } catch {}
}

const SANS = '"Pretendard Variable", Pretendard, -apple-system, system-ui, sans-serif';
const MONO = "ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace";

function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function drawShield(ctx, cx, cy, size, color, label) {
  const w = size * 0.8;
  const h = size;
  const x = cx - w / 2;
  const y = cy - h / 2;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, y);
  ctx.bezierCurveTo(cx + w * 0.2, y + h * 0.1, cx + w * 0.42, y + h * 0.1, x + w, y + h * 0.08);
  ctx.lineTo(x + w, y + h * 0.5);
  ctx.bezierCurveTo(x + w, y + h * 0.75, cx + w * 0.25, y + h * 0.92, cx, y + h);
  ctx.bezierCurveTo(cx - w * 0.25, y + h * 0.92, x, y + h * 0.75, x, y + h * 0.5);
  ctx.lineTo(x, y + h * 0.08);
  ctx.bezierCurveTo(cx - w * 0.42, y + h * 0.1, cx - w * 0.2, y + h * 0.1, cx, y);
  ctx.closePath();
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, color);
  g.addColorStop(1, '#0d0a18');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${Math.round(size * 0.4)}px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((label || '?').slice(0, 1), cx, cy + size * 0.03);
  ctx.restore();
}

const L = { scale: 2, padX: 36, padTop: 26, padBottom: 22, idxW: 36, colW: 178, headH: 148, rowH: 30, stripH: 5 };

export async function renderBoardCanvas(b) {
  await ensureFonts();
  const [badges] = await Promise.all([Promise.all(b.clans.map((c) => (c.badge ? loadBadge(c.badge) : Promise.resolve(null))))]);
  const missing = badges.filter((x) => !x).length;
  const n = b.clans.length;
  const tableW = L.idxW + n * L.colW;
  const W = L.padX * 2 + tableW;
  const topY = 92;
  const tableH = L.headH + b.rows * L.rowH;
  const H = topY + tableH + 34 + L.padBottom;
  const canvas = document.createElement('canvas');
  canvas.width = W * L.scale;
  canvas.height = H * L.scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(L.scale, L.scale);

  // 배경
  ctx.fillStyle = '#0d0a18';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.16, -40, 0, W * 0.16, -40, W * 0.7);
  glow.addColorStop(0, 'rgba(88, 60, 170, 0.20)');
  glow.addColorStop(1, 'rgba(13, 10, 24, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 260);

  const x0 = L.padX;
  const colX = (k) => x0 + L.idxW + k * L.colW;

  // 상단: 왼쪽 eyebrow + 제목, 오른쪽 JELLY HQ + 집계
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#67e8f9';
  ctx.font = `600 10.5px ${MONO}`;
  ctx.fillText(b.eyebrow, x0, L.padTop + 4);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 29px ${SANS}`;
  ctx.fillText(b.title, x0, L.padTop + 31);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#cbc5e8';
  ctx.font = `600 10px ${MONO}`;
  ctx.fillText('JELLY HQ', W - L.padX, L.padTop + 4);
  ctx.fillStyle = '#9a94bd';
  ctx.font = `600 12px ${SANS}`;
  ctx.fillText(`클랜 ${n}곳 · 주전 ${b.total}명`, W - L.padX, L.padTop + 23);

  // 표 머리 배경
  ctx.fillStyle = '#141026';
  ctx.fillRect(x0, topY, tableW, L.headH);

  // 행 배경 (홀수 줄 = 1,3,5… 번째가 밝은 줄)
  for (let i = 0; i < b.rows; i++) {
    const y = topY + L.headH + i * L.rowH;
    ctx.fillStyle = i % 2 === 0 ? '#16112a' : '#100c1e';
    ctx.fillRect(x0, y, tableW, L.rowH);
  }

  // 세로 구분선
  ctx.fillStyle = 'rgba(167, 139, 250, 0.11)';
  for (let k = 0; k <= n; k++) ctx.fillRect(Math.round(colX(k)) - 0.5, topY, 1, tableH);

  // 클랜 컬럼
  b.clans.forEach((c, k) => {
    const cx = colX(k) + L.colW / 2;
    // 포인트 컬러 바
    ctx.fillStyle = c.color;
    ctx.fillRect(colX(k), topY, L.colW, L.stripH);
    // 배지
    const img = badges[k];
    if (img) ctx.drawImage(img, cx - 28, topY + 12, 56, 56);
    else drawShield(ctx, cx, topY + 40, 54, c.color, c.name);
    // 클랜명
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 15.5px ${SANS}`;
    ctx.fillText(fitText(ctx, c.name, L.colW - 14), cx, topY + 84);
    // 티어
    if (c.tier) {
      ctx.fillStyle = '#facc15';
      ctx.font = `700 12px ${SANS}`;
      ctx.fillText(c.tier, cx, topY + 102);
    }
    // 태그
    ctx.fillStyle = '#7a749c';
    ctx.font = `500 10px ${MONO}`;
    ctx.fillText(c.tag, cx, topY + 117);
    // 인원/정원
    ctx.fillStyle = c.size && c.players.length > c.size ? '#f87171' : '#facc15';
    ctx.font = `700 12.5px ${MONO}`;
    ctx.fillText(`${c.players.length}${c.size ? `/${c.size}` : ''}`, cx, topY + 134);
  });

  // 선수 행
  for (let i = 0; i < b.rows; i++) {
    const cy = topY + L.headH + i * L.rowH + L.rowH / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#6f6995';
    ctx.font = `500 10.5px ${MONO}`;
    ctx.fillText(String(i + 1), x0 + L.idxW / 2, cy);
    b.clans.forEach((c, k) => {
      const p = c.players[i];
      if (!p) return;
      const left = colX(k);
      if (p.th != null) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#6f6995';
        ctx.font = `500 10px ${MONO}`;
        ctx.fillText(String(p.th), left + L.colW - 9, cy + 0.5);
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ece8ff';
      ctx.font = `600 13px ${SANS}`;
      ctx.fillText(fitText(ctx, p.name, L.colW - 42), left + (L.colW - 20) / 2, cy + 0.5);
    });
  }

  // 하단 푸터
  const fy = topY + tableH + 18;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#6f6995';
  ctx.font = `500 9.5px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillText(b.footNote, x0, fy);
  ctx.textAlign = 'right';
  ctx.fillText(SITE, W - L.padX, fy);

  // blob URL 정리
  for (const img of badges) if (img?._objUrl) URL.revokeObjectURL(img._objUrl);
  return { canvas, missing, width: canvas.width, height: canvas.height };
}

export async function exportBoardPng(b) {
  const { canvas, missing, width, height } = await renderBoardCanvas(b);
  const blob = await new Promise((res, rej) => canvas.toBlob((x) => (x ? res(x) : rej(new Error('PNG를 만들지 못했어요'))), 'image/png'));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cwl-roster-${b.season}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { missing, width, height, bytes: blob.size };
}

// ---------- 모달 ----------
let dlg;
function ensureDialog() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.className = 'dlg cwl-dlg';
  dlg.setAttribute('aria-labelledby', 'cwl-dlg-title');
  dlg.innerHTML = `<div class="cwl-bar">
      <h2 id="cwl-dlg-title">리그전 명단 보드</h2>
      <span class="muted cwl-sub"></span>
      <span class="spacer"></span>
      <span class="cwl-status muted" role="status"></span>
      <button type="button" class="btn btn-primary" data-cwl-save disabled>PNG 저장</button>
      <button type="button" class="btn btn-ghost" data-cwl-close>닫기</button>
    </div>
    <div class="cwl-scroll"><div class="cwl-body" id="cwl-body"></div></div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-cwl-close]')) return dlg.close();
    if (e.target.closest('[data-cwl-save]')) savePng();
  });
  return dlg;
}

let current = null;
const $ = (s) => dlg.querySelector(s);

async function savePng() {
  if (!current) return;
  const btn = $('[data-cwl-save]');
  const status = $('.cwl-status');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = '만드는 중…';
  status.className = 'cwl-status muted';
  status.textContent = '';
  try {
    const r = await exportBoardPng(current);
    status.className = 'cwl-status stat-good';
    status.textContent = `PNG 저장됨 · ${r.width}×${r.height}${r.missing ? ` · 배지 ${r.missing}곳은 기본 배지로 표시` : ''}`;
  } catch (e) {
    status.className = 'cwl-status stat-bad';
    status.textContent = `PNG 저장 실패: ${e.message}`;
  }
  btn.disabled = false;
  btn.textContent = label;
}

export async function openRosterBoard(leagueSeasonKey) {
  ensureDialog();
  current = null;
  $('[data-cwl-save]').disabled = true;
  $('.cwl-status').textContent = '';
  $('.cwl-status').className = 'cwl-status muted';
  $('.cwl-sub').textContent = '';
  $('.cwl-scroll').scrollTop = 0;
  $('.cwl-scroll').scrollLeft = 0;
  $('#cwl-body').innerHTML = '<p class="empty">리그전 명단을 불러오는 중이에요.</p>';
  if (!dlg.open) dlg.showModal();
  let b;
  try {
    b = await loadBoard(leagueSeasonKey);
  } catch (e) {
    $('#cwl-body').innerHTML = `<p class="empty">리그전 명단을 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  if (!b) {
    $('#cwl-body').innerHTML = '<p class="empty">불러올 리그전 명단이 없어요. 리그전 명단을 저장한 뒤 다시 열어 주세요.</p>';
    return;
  }
  current = b;
  $('#cwl-body').innerHTML = boardHtml(b);
  const selMonth = String(leagueSeasonKey || '').slice(0, 7);
  $('.cwl-sub').textContent = selMonth && selMonth !== b.season ? `가장 최근 리그전 명단(${monthLabel(b.season)}) 기준` : `${monthLabel(b.season)} 리그전 명단 기준`;
  $('[data-cwl-save]').disabled = false;
}
