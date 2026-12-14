import { store, loadSeason } from '../data.js';
import { admin, onAdminChange, getVotes, getRoster, saveRoster, adminSetVote, adminClearVotes, adminCall, targetSeason, isManualTag } from '../db.js';
import { buildCandidates, recommend, previousSeasonKey, candidateCmp, WEIGHTS } from '../recommend.js';
import { esc, clanChip, thBadge, tagPath, timeAgo } from '../util.js';

const monthLabel = (s) => `${s.slice(0, 4)}년 ${Number(s.slice(5, 7))}월`;
const shiftMonth = (s, d) => {
  const t = new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

const ui = { season: null };

// 명단 모델: clan 이 있으면 그 클랜 주전, null 이면 후보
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
  const rosterTags = new Set(rosterClans.map((r) => r.tag));

  // 작업용 명단: 저장본이 있으면 저장본, 없으면 자동 추천
  const fromSaved = () =>
    saved.map((r) => ({
      tag: r.player_tag,
      name: r.player_name,
      clan: r.position === 'main' && rosterTags.has(r.clan_tag) ? r.clan_tag : null,
      order: r.sort_order,
      reason: candBy[r.player_tag]?.reason || r.reason,
    }));
  const fromRecommend = () => recommend(cands, votes).map((p) => ({ tag: p.tag, name: p.name, clan: p.clan, order: p.order, reason: p.reason }));
  let plan = saved.length ? fromSaved() : fromRecommend();
  let msg = '';
  const selected = new Set(); // 후보에서 체크한 사람

  // ---------- 자동 저장 ----------
  const save = { state: saved.length ? 'saved' : 'unsaved', at: saved[0]?.updated_at || null, inflight: null, again: false };
  async function persist() {
    if (!admin.ok) return;
    if (save.inflight) {
      save.again = true;
      return save.inflight;
    }
    save.state = 'saving';
    drawStatus();
    const rows = [...plan]
      .sort((a, b) => a.order - b.order)
      .map((p, i) => ({ tag: p.tag, name: p.name, clan: p.clan, position: p.clan ? 'main' : 'sub', order: i + 1, reason: candBy[p.tag]?.reason || p.reason }));
    save.inflight = adminCall(() => saveRoster(season, rows))
      .then(() => {
        save.state = 'saved';
        save.at = new Date().toISOString();
      })
      .catch((err) => {
        save.state = 'error';
        msg = `저장 실패: ${err.message}`;
      })
      .finally(() => {
        save.inflight = null;
        drawStatus();
        if (save.again) {
          save.again = false;
          persist();
        } else if (save.state === 'error') draw();
      });
    return save.inflight;
  }
  const changed = () => {
    msg = '';
    draw();
    persist();
  };

  const statusHtml = () =>
    ({
      saving: '<b class="stat-warn">저장 중…</b>',
      saved: `<span class="stat-good">저장됨</span> <span class="muted">(${timeAgo(save.at)})</span>`,
      unsaved: '<b class="stat-warn">자동 추천 (아직 저장 안 함)</b>',
      error: '<b class="stat-bad">저장 실패 · 저장 버튼으로 다시 시도해 주세요</b>',
    })[save.state];
  function drawStatus() {
    const el = root.querySelector('#save-status');
    if (el) el.innerHTML = statusHtml();
  }

  const inPlan = () => new Set(plan.map((p) => p.tag));

  function rowHtml(p, i, editable, selectable) {
    const c = candBy[p.tag];
    const m = store.memberByTag[p.tag];
    const v = votes[p.tag]?.vote;
    const warn = v === 'out' ? '<span class="badge badge-out">불참인데 배정</span>' : !v ? '<span class="badge">미응답</span>' : '';
    const gone = !m ? (isManualTag(p.tag) ? '<span class="badge badge-new">수동 추가</span>' : '<span class="badge badge-out">연합에 없음</span>') : '';
    const clanOpts = [
      ...(p.clan ? [] : [['', '클랜 선택']]),
      ...rosterClans.map((r) => [r.tag, r.clan?.name || r.tag]),
      ['__remove', '명단에서 빼기'],
    ]
      .map(([val, label]) => `<option value="${esc(val)}" ${val === (p.clan || '') ? 'selected' : ''}>${esc(label)}</option>`)
      .join('');
    return `<tr data-tag="${esc(p.tag)}" class="${c?.perfect ? 'row-perfect' : ''} ${selected.has(p.tag) ? 'row-selected' : ''}">
      ${selectable ? `<td><input type="checkbox" data-select aria-label="${esc(p.name)} 선택" ${selected.has(p.tag) ? 'checked' : ''}></td>` : ''}
      <td class="mono muted">${i + 1}</td>
      <td>${thBadge(m?.th ?? c?.th)}</td>
      <td>${m ? `<a href="#/me/${esc(tagPath(p.tag))}"><b>${esc(p.name)}</b></a>` : `<b>${esc(p.name)}</b>`} ${m && m.clanTag !== p.clan && p.clan ? `<small class="muted">현재 ${esc(store.clanByTag[m.clanTag]?.name || '')}</small>` : ''} ${warn}${gone}</td>
      <td class="reason">${esc(c?.reason || p.reason)}</td>
      ${editable ? `<td class="nowrap"><select data-field="clan" aria-label="${esc(p.name)} 배정 클랜">${clanOpts}</select>
        ${p.clan ? `<button type="button" class="btn btn-sm" data-sub>후보</button>` : ''}</td>` : ''}
    </tr>`;
  }

  function section(title, list, size, editable, selectable = false) {
    const n = list.length;
    const allOn = selectable && n > 0 && list.every((p) => selected.has(p.tag));
    const selN = selectable ? list.filter((p) => selected.has(p.tag)).length : 0;
    const bulk = selectable && n
      ? `<div class="bulk-bar">
          <label class="toggle"><input type="checkbox" id="select-all" ${allOn ? 'checked' : ''}> 전체 선택</label>
          <span class="muted">${selN}명 선택</span><span class="spacer"></span>
          <select id="bulk-move" aria-label="선택한 인원 팀으로 이동" ${selN ? '' : 'disabled'}><option value="">선택한 인원 팀으로 이동…</option>${rosterClans.map((r) => `<option value="${esc(r.tag)}">${esc(r.clan?.name || r.tag)}</option>`).join('')}</select>
          <button type="button" class="btn btn-sm btn-danger" id="bulk-remove" ${selN ? '' : 'disabled'}>참여 목록에서 빼기</button>
        </div>`
      : '';
    const st = size == null ? '' : n === size ? '<span class="stat-good">충족</span>' : n > size ? `<span class="stat-bad">${n - size}명 초과</span>` : `<span class="stat-warn">${size - n}명 부족</span>`;
    return `<section class="panel">
      <header class="panel-head"><div><h2>${title}</h2></div><span class="mono">${n}${size != null ? `/${size}` : ''}명 ${st}</span></header>
      ${bulk}
      ${n ? `<div class="table-wrap"><table class="tbl tbl-sm roster-tbl"><thead><tr>${selectable ? '<th></th>' : ''}<th>#</th><th>TH</th><th>닉네임</th><th>추천 이유</th>${editable ? '<th>배정</th>' : ''}</tr></thead>
      <tbody>${list.map((p, i) => rowHtml(p, i, editable, selectable)).join('')}</tbody></table></div>` : '<p class="muted">아직 없어요.</p>'}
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
      .map((r) => section(`${clanChip(r.clan || { name: r.tag, color: '#888' })} 주전`, ordered.filter((p) => p.clan === r.tag), r.size, editable))
      .join('');
    const subs = ordered.filter((p) => !p.clan);

    root.innerHTML = `
      <div class="page-head"><p class="eyebrow">// CWL · 명단 배정</p>
        <h1>${monthLabel(season)} 리그전 명단</h1>
        <p class="muted">추천 기준: ${prevKey ? `${esc(prevKey.slice(0, 7))} 리그전 기록` : '지난 리그전 기록 없음'} · 참여 신청 ${inN}명 · <span id="save-status">${statusHtml()}</span></p>
      </div>
      <div class="filters">
        <button class="btn btn-ghost" id="prev">← ${monthLabel(shiftMonth(season, -1))}</button>
        <button class="btn btn-ghost" id="next">${monthLabel(shiftMonth(season, 1))} →</button>
        <span class="spacer"></span>
        <a class="btn btn-ghost" href="#/apply">참여 신청 페이지</a>
        <button class="btn" id="copy">텍스트 복사</button>
        ${editable ? '<button class="btn" id="auto">자동 추천 다시 적용</button><button class="btn" id="clear">비우기</button><button class="btn btn-primary" id="save">저장</button>' : ''}
      </div>
      ${msg ? `<p class="notice">${esc(msg)}</p>` : ''}
      ${editable ? '<p class="muted">관리자 모드 · 바꾸면 바로 저장돼요.</p>' : '<p class="muted">보기 전용이에요. 배정을 바꾸려면 오른쪽 위 관리자 모드로 들어와 주세요.</p>'}
      <details class="panel rule"><summary>자동 추천 기준</summary>
        <ol>
          <li><b>지난달 리그전 7전 21★ 퍼펙트</b>는 무조건 맨 앞이에요. 그 안에서는 TH → 3성률 → 영웅 순.</li>
          <li>나머지는 점수 순: 리그전 별 ${WEIGHTS.cwl}점 + 타운홀 ${WEIGHTS.th}점 + 클랜전 3성률 ${WEIGHTS.rate}점 (동점이면 영웅 진행률).</li>
          <li>3성률은 일반 클랜전 기록(공격 4회 이상)으로 계산하고, 기록이 부족하면 리그전 3성률을 써요.</li>
          <li>센 순서대로 ${rosterClans.map((r) => `${esc(r.clan?.name || r.tag)} ${r.size}명`).join(' → ')}을 채우고 남는 참여자는 후보예요.</li>
        </ol></details>
      ${sections}
      ${section('후보', subs, null, editable, editable)}
      ${newVoters.length ? `<section class="panel"><header class="panel-head"><div><h2>명단에 없는 새 참여자</h2><p class="muted">명단을 만든 뒤에 참여를 누른 사람이에요.</p></div>${editable ? '<button class="btn" id="addnew">모두 후보로 추가</button>' : ''}</header>
        <ul class="rows">${newVoters.map((c) => `<li>${thBadge(c.th)} <b>${esc(c.name)}</b><span class="muted reason">${esc(c.reason)}</span></li>`).join('')}</ul></section>` : ''}
      <details class="panel"><summary>미응답 ${noAnswer.length}명 · 불참 ${outs.length}명</summary>
        <ul class="rows">${[...noAnswer, ...outs]
          .map((m) => `<li data-tag="${esc(m.tag)}">${thBadge(m.th)} ${esc(m.name)} ${clanChip(store.clanByTag[m.clanTag])}
            ${votes[m.tag]?.vote === 'out' ? '<span class="badge badge-out">불참</span>' : '<span class="badge">미응답</span>'}<span class="spacer"></span>
            ${editable ? `<button class="btn btn-sm" data-setvote="in">참여로</button><button class="btn btn-sm" data-setvote="out">불참으로</button>` : ''}</li>`)
          .join('')}</ul></details>`;
    bind();
  }

  // 후보로 옮길 때는 후보 맨 아래로 보내요
  const nextOrder = () => Math.max(0, ...plan.map((p) => p.order)) + 1;

  function bind() {
    root.querySelector('#prev').onclick = () => ((ui.season = shiftMonth(season, -1)), roster(root));
    root.querySelector('#next').onclick = () => ((ui.season = shiftMonth(season, 1)), roster(root));
    root.querySelector('#copy').onclick = copyText;
    if (!admin.ok) return;
    root.querySelector('#auto').onclick = () => {
      if (!confirm('지금 명단을 자동 추천으로 바꿀까요? 바로 저장돼요.')) return;
      plan = fromRecommend();
      changed();
      msg = '자동 추천을 적용했어요.';
      draw();
    };
    root.querySelector('#clear').onclick = () => {
      if (!confirm('모든 멤버를 후보로 옮기고 팀 명단을 비울까요? 바로 저장돼요.')) return;
      // 지금 명단 + 아직 명단에 없는 참여자까지 전부 후보로, 추천 순서대로
      const planned = inPlan();
      const rest = cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)).sort(candidateCmp);
      const all = [...plan.map((p) => ({ ...p, clan: null })), ...rest.map((c) => ({ tag: c.tag, name: c.name, clan: null, reason: c.reason }))];
      all.sort((a, b) => {
        const ca = candBy[a.tag];
        const cb = candBy[b.tag];
        return ca && cb ? candidateCmp(ca, cb) : ca ? -1 : cb ? 1 : 0;
      });
      plan = all.map((p, i) => ({ ...p, order: i + 1 }));
      changed();
      msg = '팀 명단을 비웠어요. 모든 멤버가 후보에 있어요.';
      draw();
    };
    root.querySelector('#save').onclick = () => persist();

    // ---------- 후보 일괄 선택 ----------
    const subTags = () => plan.filter((p) => !p.clan).map((p) => p.tag);
    root.querySelectorAll('[data-select]').forEach((cb) =>
      cb.addEventListener('change', () => {
        const tag = cb.closest('[data-tag]').dataset.tag;
        if (cb.checked) selected.add(tag);
        else selected.delete(tag);
        draw();
      }),
    );
    root.querySelector('#select-all')?.addEventListener('change', (e) => {
      for (const t of subTags()) e.target.checked ? selected.add(t) : selected.delete(t);
      draw();
    });
    root.querySelector('#bulk-move')?.addEventListener('change', (e) => {
      const clan = e.target.value;
      if (!clan) return;
      const tags = subTags().filter((t) => selected.has(t));
      for (const p of plan) if (tags.includes(p.tag)) p.clan = clan;
      tags.forEach((t) => selected.delete(t));
      changed();
      msg = `${tags.length}명을 ${store.clanByTag[clan]?.name || clan}(으)로 옮겼어요.`;
      draw();
    });
    root.querySelector('#bulk-remove')?.addEventListener('click', async (e) => {
      const tags = subTags().filter((t) => selected.has(t));
      if (!tags.length) return;
      if (!confirm(`선택한 ${tags.length}명을 참여 목록에서 뺄까요? 참여 신청 기록도 지워져서 다시 신청해야 해요.`)) return;
      e.target.disabled = true;
      try {
        await adminCall(() => adminClearVotes(season, tags));
        plan = plan.filter((p) => !tags.includes(p.tag));
        for (const t of tags) {
          delete votes[t];
          selected.delete(t);
        }
        changed();
        msg = `${tags.length}명을 참여 목록에서 뺐어요.`;
      } catch (err) {
        msg = `빼지 못했어요: ${err.message}`;
      }
      draw();
    });
    root.querySelector('#addnew')?.addEventListener('click', () => {
      const planned = inPlan();
      let order = nextOrder() - 1;
      for (const c of cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)).sort(candidateCmp))
        plan.push({ tag: c.tag, name: c.name, clan: null, order: ++order, reason: c.reason });
      changed();
    });
    root.querySelectorAll('select[data-field="clan"]').forEach((sel) =>
      sel.addEventListener('change', () => {
        const tag = sel.closest('[data-tag]').dataset.tag;
        if (sel.value === '__remove') plan = plan.filter((x) => x.tag !== tag);
        else if (sel.value) plan.find((x) => x.tag === tag).clan = sel.value;
        else return;
        changed();
      }),
    );
    root.querySelectorAll('[data-sub]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = plan.find((x) => x.tag === b.closest('[data-tag]').dataset.tag);
        p.clan = null;
        p.order = nextOrder();
        changed();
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
      const list = ordered.filter((p) => p.clan === r.tag);
      lines.push(`[${r.clan?.name || r.tag}] ${list.length}/${r.size}명`);
      list.forEach((p, i) => lines.push(`${i + 1}. ${p.name} (TH${store.memberByTag[p.tag]?.th ?? '?'})`));
      lines.push('');
    }
    const subs = ordered.filter((p) => !p.clan);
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
  return () => off();
}
