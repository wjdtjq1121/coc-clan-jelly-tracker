import { store, loadSeason } from '../data.js';
import { admin, onAdminChange, getVotes, getRoster, saveRoster, adminSetVote, adminCall, targetSeason, isManualTag } from '../db.js';
import { buildCandidates, recommend, previousSeasonKey, candidateCmp, WEIGHTS } from '../recommend.js';
import { esc, clanChip, thBadge, tagPath, timeAgo } from '../util.js';

const monthLabel = (s) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월`;
const shiftMonth = (s, d) => {
  const t = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

const ui = { season: null };

export default async function roster(root) {
  ui.season ||= targetSeason();
  const season = ui.season;
  root.innerHTML = '<p class="empty">명단을 불러오는 중이에요.</p>';

  let votes, saved;
  try {
    [votes, saved] = await Promise.all([getVotes(season), getRoster(season)]);
  } catch (e) {
    root.innerHTML = `<p class="empty">명단을 불러오지 못했어요: ${esc(e.message)}</p>`;
    return;
  }
  const prevKey = previousSeasonKey(season);
  const prevSeason = await loadSeason(prevKey);
  // 연합 데이터에 없는 참여자(수동 추가, 탈퇴 등)도 후보로 넣어요. 점수는 가장 낮게.
  const extra = Object.values(votes)
    .filter((v) => !store.memberByTag[v.player_tag])
    .map((v) => ({
      m: { heroPct: null },
      tag: v.player_tag,
      name: v.player_name,
      th: null,
      cwl: null,
      perfect: false,
      rate: null,
      score: -1,
      reason: isManualTag(v.player_tag) ? '수동 추가 (게임 데이터 없음)' : '연합에 없음 (탈퇴 또는 태그 변경)',
    }));
  const cands = [...buildCandidates(prevSeason), ...extra];
  const candBy = Object.fromEntries(cands.map((c) => [c.tag, c]));
  const rosterClans = (store.config.roster?.clans || []).map((r) => ({ ...r, clan: store.clanByTag[r.tag] }));

  // 작업용 명단: 저장본이 있으면 저장본, 없으면 자동 추천
  const fromSaved = () =>
    saved.map((r) => ({ tag: r.player_tag, name: r.player_name, clan: r.clan_tag, position: r.position, order: r.sort_order, reason: candBy[r.player_tag]?.reason || r.reason }));
  let plan = saved.length ? fromSaved() : recommend(cands, votes);
  let dirty = false;
  let msg = '';

  const inPlan = () => new Set(plan.map((p) => p.tag));

  function rowHtml(p, i, editable) {
    const c = candBy[p.tag];
    const m = store.memberByTag[p.tag];
    const v = votes[p.tag]?.vote;
    const warn = v === 'out' ? '<span class="badge badge-out">불참인데 배정</span>' : !v ? '<span class="badge">미응답</span>' : '';
    const gone = !m ? (isManualTag(p.tag) ? '<span class="badge badge-new">수동 추가</span>' : '<span class="badge badge-out">연합에 없음</span>') : '';
    const clanOpts = [...rosterClans.map((r) => [r.tag, r.clan?.name || r.tag]), ['', '후보 (클랜 미정)'], ['__remove', '명단에서 빼기']]
      .map(([val, label]) => `<option value="${esc(val)}" ${val === (p.clan || '') ? 'selected' : ''}>${esc(label)}</option>`)
      .join('');
    return `<tr data-tag="${esc(p.tag)}" class="${c?.perfect ? 'row-perfect' : ''}">
      <td class="mono muted">${i + 1}</td>
      <td>${thBadge(m?.th ?? c?.th)}</td>
      <td>${m ? `<a href="#/me/${esc(tagPath(p.tag))}"><b>${esc(p.name)}</b></a>` : `<b>${esc(p.name)}</b>`} ${m && m.clanTag !== p.clan && p.clan ? `<small class="muted">현재 ${esc(store.clanByTag[m.clanTag]?.name || '')}</small>` : ''} ${warn}${gone}</td>
      <td class="reason">${esc(c?.reason || p.reason)}</td>
      ${editable ? `<td class="nowrap"><select data-field="clan" aria-label="${esc(p.name)} 배정 클랜">${clanOpts}</select>
        ${p.clan ? `<select data-field="position" aria-label="${esc(p.name)} 포지션"><option value="main" ${p.position === 'main' ? 'selected' : ''}>주전</option><option value="sub" ${p.position === 'sub' ? 'selected' : ''}>후보</option></select>` : ''}</td>` : ''}
    </tr>`;
  }

  function section(title, list, size, editable) {
    const n = list.length;
    const st = size == null ? '' : n === size ? '<span class="stat-good">충족</span>' : n > size ? `<span class="stat-bad">${n - size}명 초과</span>` : `<span class="stat-warn">${size - n}명 부족</span>`;
    return `<section class="panel">
      <header class="panel-head"><div><h2>${title}</h2></div><span class="mono">${n}${size != null ? `/${size}` : ''}명 ${st}</span></header>
      ${n ? `<div class="table-wrap"><table class="tbl tbl-sm roster-tbl"><thead><tr><th>#</th><th>TH</th><th>닉네임</th><th>추천 이유</th>${editable ? '<th>배정</th>' : ''}</tr></thead>
      <tbody>${list.map((p, i) => rowHtml(p, i, editable)).join('')}</tbody></table></div>` : '<p class="muted">아직 없어요.</p>'}
    </section>`;
  }

  function draw() {
    const editable = admin.ok;
    const ordered = [...plan].sort((a, b) => a.order - b.order);
    const inN = Object.values(votes).filter((v) => v.vote === 'in').length;
    const planned = inPlan();
    const newVoters = cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)).sort(candidateCmp);
    const noAnswer = store.members.filter((m) => !votes[m.tag]).sort((a, b) => (b.th || 0) - (a.th || 0));
    const outs = store.members.filter((m) => votes[m.tag]?.vote === 'out');

    const sections = rosterClans
      .map((r) => section(`${clanChip(r.clan || { name: r.tag, color: '#888' })} 주전`, ordered.filter((p) => p.clan === r.tag && p.position === 'main'), r.size, editable))
      .join('');
    const subs = ordered.filter((p) => !p.clan || p.position === 'sub');

    root.innerHTML = `
      <div class="page-head"><p class="eyebrow">// CWL · 명단 배정</p>
        <h1>${monthLabel(season)} 리그전 명단</h1>
        <p class="muted">추천 기준: ${prevKey ? `${esc(prevKey.slice(0, 7))} 리그전 기록` : '지난 리그전 기록 없음'} · 참여 신청 ${inN}명 ·
          ${saved.length ? `저장된 명단 (${timeAgo(saved[0].updated_at)} 저장)` : '<b class="stat-warn">자동 추천 (아직 저장 안 함)</b>'}${dirty ? ' · <b class="stat-warn">저장하지 않은 변경이 있어요</b>' : ''}</p>
      </div>
      <div class="filters">
        <button class="btn btn-ghost" id="prev">← ${monthLabel(shiftMonth(season, -1))}</button>
        <button class="btn btn-ghost" id="next">${monthLabel(shiftMonth(season, 1))} →</button>
        <span class="spacer"></span>
        <a class="btn btn-ghost" href="#/apply">참여 신청 페이지</a>
        <button class="btn" id="copy">텍스트 복사</button>
        ${editable ? '<button class="btn" id="auto">자동 추천 다시 적용</button><button class="btn btn-primary" id="save">저장</button>' : ''}
      </div>
      ${msg ? `<p class="notice">${esc(msg)}</p>` : ''}
      ${editable ? '' : '<p class="muted">보기 전용이에요. 배정을 바꾸려면 오른쪽 위 관리자 모드로 들어와 주세요.</p>'}
      <details class="panel rule"><summary>자동 추천 기준</summary>
        <ol>
          <li><b>지난달 리그전 7전 21★ 퍼펙트</b>는 무조건 맨 앞이에요. 그 안에서는 TH → 3성률 → 영웅 순.</li>
          <li>나머지는 점수 순: 리그전 별 ${WEIGHTS.cwl}점 + 타운홀 ${WEIGHTS.th}점 + 클랜전 3성률 ${WEIGHTS.rate}점 (동점이면 영웅 진행률).</li>
          <li>3성률은 일반 클랜전 기록(공격 4회 이상)으로 계산하고, 기록이 부족하면 리그전 3성률을 써요.</li>
          <li>센 순서대로 ${rosterClans.map((r) => `${esc(r.clan?.name || r.tag)} ${r.size}명`).join(' → ')}을 채우고 남는 참여자는 후보예요.</li>
        </ol></details>
      ${sections}
      ${section('후보', subs, null, editable)}
      ${newVoters.length ? `<section class="panel"><header class="panel-head"><div><h2>명단에 없는 새 참여자</h2><p class="muted">저장 뒤에 참여를 누른 사람이에요.</p></div>${editable ? '<button class="btn" id="addnew">모두 후보로 추가</button>' : ''}</header>
        <ul class="rows">${newVoters.map((c) => `<li>${thBadge(c.th)} <b>${esc(c.name)}</b><span class="muted reason">${esc(c.reason)}</span></li>`).join('')}</ul></section>` : ''}
      <details class="panel"><summary>미응답 ${noAnswer.length}명 · 불참 ${outs.length}명</summary>
        <ul class="rows">${[...noAnswer, ...outs]
          .map((m) => `<li data-tag="${esc(m.tag)}">${thBadge(m.th)} ${esc(m.name)} ${clanChip(store.clanByTag[m.clanTag])}
            ${votes[m.tag]?.vote === 'out' ? '<span class="badge badge-out">불참</span>' : '<span class="badge">미응답</span>'}<span class="spacer"></span>
            ${editable ? `<button class="btn btn-sm" data-setvote="in">참여로</button><button class="btn btn-sm" data-setvote="out">불참으로</button>` : ''}</li>`)
          .join('')}</ul></details>`;
    bind();
  }

  function bind() {
    root.querySelector('#prev').onclick = () => ((ui.season = shiftMonth(season, -1)), roster(root));
    root.querySelector('#next').onclick = () => ((ui.season = shiftMonth(season, 1)), roster(root));
    root.querySelector('#copy').onclick = copyText;
    if (!admin.ok) return;
    root.querySelector('#auto').onclick = () => {
      if (dirty || saved.length) if (!confirm('지금 명단을 자동 추천으로 바꿀까요? 저장 전까지는 DB에 반영되지 않아요.')) return;
      plan = recommend(cands, votes);
      dirty = true;
      msg = '자동 추천을 적용했어요. 확인하고 저장을 눌러 주세요.';
      draw();
    };
    root.querySelector('#save').onclick = async (e) => {
      e.target.disabled = true;
      try {
        const rows = [...plan].sort((a, b) => a.order - b.order).map((p, i) => ({ tag: p.tag, name: p.name, clan: p.clan, position: p.clan ? p.position : 'sub', order: i + 1, reason: candBy[p.tag]?.reason || p.reason }));
        await adminCall(() => saveRoster(season, rows));
        saved = await getRoster(season);
        plan = fromSaved();
        dirty = false;
        msg = `저장했어요. (${rows.length}명)`;
      } catch (err) {
        msg = `저장 실패: ${err.message}`;
      }
      draw();
    };
    root.querySelector('#addnew')?.addEventListener('click', () => {
      const planned = inPlan();
      let order = Math.max(0, ...plan.map((p) => p.order));
      for (const c of cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)).sort(candidateCmp))
        plan.push({ tag: c.tag, name: c.name, clan: null, position: 'sub', order: ++order, reason: c.reason });
      dirty = true;
      draw();
    });
    root.querySelectorAll('select[data-field]').forEach((sel) =>
      sel.addEventListener('change', () => {
        const tag = sel.closest('[data-tag]').dataset.tag;
        const p = plan.find((x) => x.tag === tag);
        if (sel.dataset.field === 'clan') {
          if (sel.value === '__remove') plan = plan.filter((x) => x.tag !== tag);
          else {
            p.clan = sel.value || null;
            p.position = p.clan ? 'main' : 'sub';
          }
        } else p.position = sel.value;
        dirty = true;
        msg = '';
        draw();
      }),
    );
    root.querySelectorAll('[data-setvote]').forEach((b) =>
      b.addEventListener('click', async () => {
        const tag = b.closest('[data-tag]').dataset.tag;
        const m = store.memberByTag[tag];
        try {
          await adminCall(() => adminSetVote(season, tag, m.name, b.dataset.setvote));
          votes[tag] = { player_tag: tag, vote: b.dataset.setvote, source: 'admin', updated_at: new Date().toISOString() };
          msg = `${m.name}: ${b.dataset.setvote === 'in' ? '참여' : '불참'}로 바꿨어요.`;
        } catch (err) {
          msg = `저장 실패: ${err.message}`;
        }
        draw();
      }),
    );
  }

  async function copyText() {
    const ordered = [...plan].sort((a, b) => a.order - b.order);
    const lines = [`📋 ${monthLabel(season)} 리그전 명단`, ''];
    for (const r of rosterClans) {
      const list = ordered.filter((p) => p.clan === r.tag && p.position === 'main');
      lines.push(`[${r.clan?.name || r.tag}] ${list.length}/${r.size}명`);
      list.forEach((p, i) => lines.push(`${i + 1}. ${p.name} (TH${store.memberByTag[p.tag]?.th ?? '?'})`));
      lines.push('');
    }
    const subs = ordered.filter((p) => !p.clan || p.position === 'sub');
    if (subs.length) lines.push(`후보: ${subs.map((p) => p.name).join(', ')}`);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      msg = '텍스트를 복사했어요. 카톡방에 붙여 넣으면 돼요.';
    } catch {
      msg = '복사하지 못했어요. 브라우저가 클립보드를 막았어요.';
    }
    draw();
  }

  const off = onAdminChange(() => draw());
  draw();
  return () => {
    off();
    if (dirty) msg = '';
  };
}
