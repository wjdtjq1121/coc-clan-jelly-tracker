import { store, loadSeason } from '../data.js';
import { admin, onAdminChange, getVotes, getRoster, saveRoster, getRosterConfig, saveRosterConfig, ROSTER_SIZES, adminSetVote, adminClearVotes, adminCall, targetSeason, isManualTag } from '../db.js';
import { buildCandidates, recommend, previousSeasonKey, thCmp, WEIGHTS } from '../recommend.js';
import { esc, clanChip, thBadge, tagPath, timeAgo } from '../util.js';
import { openRosterBoard } from '../cwl-board.js';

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

  let votes, saved, cfg;
  try {
    [votes, saved, cfg] = await Promise.all([getVotes(season), getRoster(season), getRosterConfig(season)]);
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
  // 리그전 구성: 쓸 클랜과 정원 (관리자가 바꿀 수 있어요)
  let rosterClans, rosterTags;
  const setClans = (list) => {
    rosterClans = list.map((r) => ({ ...r, clan: store.clanByTag[r.tag] }));
    rosterTags = new Set(list.map((r) => r.tag));
  };
  setClans(cfg.clans);
  const clanName = (r) => r.clan?.name || r.tag;
  // 화면과 저장 순서는 항상 홀 순 (같은 홀이면 추천 순서)
  const planCmp = (a, b) => {
    const ca = candBy[a.tag];
    const cb = candBy[b.tag];
    return ca && cb ? thCmp(ca, cb) : ca ? -1 : cb ? 1 : (a.order || 0) - (b.order || 0);
  };
  const sorted = () => [...plan].sort(planCmp);

  // 작업용 명단: 저장본이 있으면 저장본, 없으면 자동 추천
  const fromSaved = () =>
    saved.map((r) => ({
      tag: r.player_tag,
      name: r.player_name,
      clan: r.position === 'main' && rosterTags.has(r.clan_tag) ? r.clan_tag : null,
      order: r.sort_order,
      reason: candBy[r.player_tag]?.reason || r.reason,
    }));
  const fromRecommend = () => recommend(cands, votes, rosterClans).map((p) => ({ tag: p.tag, name: p.name, clan: p.clan, order: p.order, reason: p.reason }));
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
    const rows = sorted()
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
      ...rosterClans.map((r) => [r.tag, clanName(r)]),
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
          <select id="bulk-move" aria-label="선택한 인원 팀으로 이동" ${selN ? '' : 'disabled'}><option value="">선택한 인원 팀으로 이동…</option>${rosterClans.map((r) => `<option value="${esc(r.tag)}">${esc(clanName(r))}</option>`).join('')}</select>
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
    const ordered = sorted();
    const inN = Object.values(votes).filter((v) => v.vote === 'in').length;
    const planned = inPlan();
    const newVoters = cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)).sort(thCmp);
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
        <button type="button" class="btn btn-primary" id="export">⬇ 명단 내보내기</button>
        ${editable ? '<button class="btn" id="auto">자동 추천 다시 적용</button><button class="btn" id="clear">비우기</button><button class="btn" id="save">저장</button>' : ''}
      </div>
      ${editable ? `<button type="button" class="cfg-btn" id="cfg-open">
        <span class="cfg-btn-title">⚙ 리그전 구성</span>
        <span class="cfg-btn-sub">${rosterClans.map((r) => `<span class="cfg-pill" style="--c:${esc(r.clan?.color || '#888')}">${esc(clanName(r))} <b>${r.size}인</b></span>`).join('')}<span class="muted">총 ${rosterClans.reduce((n, r) => n + r.size, 0)}명</span></span>
        <span class="cfg-btn-go">클랜 · 인원수 바꾸기 →</span></button>` : ''}
      ${msg ? `<p class="notice">${esc(msg)}</p>` : ''}
      ${editable ? '<p class="muted">관리자 모드 · 바꾸면 바로 저장돼요.</p>' : '<p class="muted">보기 전용이에요. 배정을 바꾸려면 오른쪽 위 관리자 모드로 들어와 주세요.</p>'}
      <details class="panel rule"><summary>자동 추천 기준</summary>
        <ol>
          <li><b>타운홀이 높은 순서</b>대로 채워요. 주전도 후보도 홀 순으로 보여요.</li>
          <li>타운홀이 같으면 <b>지난달 리그전 7전 21★ 퍼펙트</b>가 먼저, 그다음은 점수 순: 리그전 별 ${WEIGHTS.cwl}점 + 타운홀 ${WEIGHTS.th}점 + 클랜전 3성률 ${WEIGHTS.rate}점 (동점이면 영웅 진행률).</li>
          <li>3성률은 일반 클랜전 기록(공격 4회 이상)으로 계산하고, 기록이 부족하면 리그전 3성률을 써요.</li>
          <li>위에서부터 ${rosterClans.map((r) => `${esc(clanName(r))} ${r.size}명`).join(' → ')}을 채우고 남는 참여자는 후보예요. 클랜과 인원수는 리그전 구성에서 바꿔요.</li>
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
    root.append(cfgDlg);
    bind();
  }

  // ---------- 리그전 구성 (쓸 클랜 · 15인/30인) ----------
  const cfgDlg = document.createElement('dialog');
  cfgDlg.className = 'dlg dlg-wide';
  cfgDlg.setAttribute('aria-labelledby', 'cfg-title');
  let draft = []; // [{tag, on, size}] 켜진 것들의 순서 = 채우는 순서
  let cfgErr = '';
  function drawCfg() {
    const on = draft.filter((d) => d.on);
    const total = on.reduce((n, d) => n + d.size, 0);
    const inN = Object.values(votes).filter((v) => v.vote === 'in').length;
    const gap = inN - total;
    const row = (d) => {
      const c = store.clanByTag[d.tag];
      const i = on.indexOf(d);
      const count = store.members.filter((m) => m.clanTag === d.tag).length;
      return `<li class="cfg-row ${d.on ? 'is-on' : ''}" data-tag="${esc(d.tag)}">
        <label class="cfg-pick"><input type="checkbox" data-on ${d.on ? 'checked' : ''}>
          ${d.on ? `<span class="mono cfg-no">${i + 1}</span>` : ''}${clanChip(c)}<small class="muted">현재 ${count}명</small></label>
        <span class="spacer"></span>
        ${d.on ? `<div class="seg" role="group" aria-label="${esc(c?.name || d.tag)} 인원수">${ROSTER_SIZES.map((s) => `<button type="button" data-size="${s}" class="${d.size === s ? 'on' : ''}" aria-pressed="${d.size === s}">${s}인</button>`).join('')}</div>
          <div class="cfg-move"><button type="button" class="btn btn-sm" data-move="-1" aria-label="위로" ${i === 0 ? 'disabled' : ''}>▲</button><button type="button" class="btn btn-sm" data-move="1" aria-label="아래로" ${i === on.length - 1 ? 'disabled' : ''}>▼</button></div>` : ''}
      </li>`;
    };
    cfgDlg.innerHTML = `<form method="dialog">
      <h2 id="cfg-title">${monthLabel(season)} 리그전 구성</h2>
      <p class="muted">리그전에 쓸 클랜을 고르고 15인 · 30인을 정해요. 번호 순서대로 타운홀 높은 사람부터 채워요.</p>
      <ul class="cfg-list">${[...on, ...draft.filter((d) => !d.on)].map(row).join('')}</ul>
      <p class="cfg-sum"><b>${on.length}개 클랜 · 정원 ${total}명</b> <span class="muted">· 참여 신청 ${inN}명</span>
        ${!on.length ? '' : gap > 0 ? `<span class="stat-warn">· ${gap}명은 후보</span>` : gap < 0 ? `<span class="stat-warn">· ${-gap}명 부족</span>` : '<span class="stat-good">· 딱 맞아요</span>'}</p>
      <label class="toggle"><input type="checkbox" id="cfg-reassign" ${cfgDlg.dataset.reassign === '1' ? 'checked' : ''}> 저장하면서 홀 순으로 다시 자동 배정하기</label>
      <p class="stat-bad" role="alert">${esc(cfgErr)}</p>
      <div class="actions"><button type="button" class="btn btn-ghost" data-close>취소</button><button type="button" class="btn btn-primary" data-save ${on.length ? '' : 'disabled'}>구성 저장</button></div>
    </form>`;
  }
  function openCfg() {
    const cur = Object.fromEntries(rosterClans.map((r) => [r.tag, r]));
    draft = [
      ...rosterClans.map((r) => ({ tag: r.tag, on: true, size: r.size })),
      ...store.clans.filter((c) => !cur[c.tag]).map((c) => ({ tag: c.tag, on: false, size: 15 })),
    ];
    cfgErr = '';
    // 아직 손대지 않은 자동 추천 상태면 다시 배정하는 쪽이 기본
    cfgDlg.dataset.reassign = save.state === 'unsaved' ? '1' : '0';
    drawCfg();
    cfgDlg.showModal();
  }
  cfgDlg.addEventListener('change', (e) => {
    if (e.target.id === 'cfg-reassign') cfgDlg.dataset.reassign = e.target.checked ? '1' : '0';
    if (!e.target.matches('[data-on]')) return;
    const d = draft.find((x) => x.tag === e.target.closest('[data-tag]').dataset.tag);
    d.on = e.target.checked;
    // 새로 켠 클랜은 맨 뒤 순서로
    if (d.on) draft.push(draft.splice(draft.indexOf(d), 1)[0]);
    cfgErr = '';
    drawCfg();
  });
  cfgDlg.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.close != null) return cfgDlg.close();
    const d = draft.find((x) => x.tag === b.closest('[data-tag]')?.dataset.tag);
    if (b.dataset.size) {
      d.size = Number(b.dataset.size);
      return drawCfg();
    }
    if (b.dataset.move) {
      const on = draft.filter((x) => x.on);
      const other = on[on.indexOf(d) + Number(b.dataset.move)];
      if (!other) return;
      const [i, j] = [draft.indexOf(d), draft.indexOf(other)];
      [draft[i], draft[j]] = [draft[j], draft[i]];
      return drawCfg();
    }
    if (b.dataset.save == null) return;
    const clans = draft.filter((x) => x.on).map((x) => ({ tag: x.tag, size: x.size }));
    if (!clans.length) return;
    const reassign = cfgDlg.dataset.reassign === '1';
    b.disabled = true;
    b.textContent = '저장 중…';
    try {
      await adminCall(() => saveRosterConfig(season, clans));
    } catch (err) {
      cfgErr = /admin_save_roster_config|cwl_roster_config|schema cache/.test(err.message)
        ? '구성 저장 기능이 아직 서버(DB)에 적용되지 않았어요. 마이그레이션을 먼저 적용해 주세요.'
        : `저장 실패: ${err.message}`;
      return admin.ok ? drawCfg() : cfgDlg.close();
    }
    const wasAuto = save.state === 'unsaved';
    setClans(clans);
    if (reassign || wasAuto) plan = fromRecommend();
    else for (const p of plan) if (p.clan && !rosterTags.has(p.clan)) p.clan = null; // 빠진 클랜의 주전은 후보로
    cfgDlg.close();
    msg = `리그전 구성을 저장했어요: ${rosterClans.map((r) => `${clanName(r)} ${r.size}인`).join(' · ')}${reassign || wasAuto ? ' · 홀 순으로 다시 배정했어요.' : ''}`;
    draw();
    if (reassign || !wasAuto) persist();
  });

  function bind() {
    root.querySelector('#prev').onclick = () => ((ui.season = shiftMonth(season, -1)), roster(root));
    root.querySelector('#next').onclick = () => ((ui.season = shiftMonth(season, 1)), roster(root));
    root.querySelector('#copy').onclick = copyText;
    root.querySelector('#export').onclick = () => openRosterBoard(season);
    if (!admin.ok) return;
    root.querySelector('#cfg-open').onclick = openCfg;
    root.querySelector('#auto').onclick = () => {
      if (!confirm('지금 명단을 자동 추천으로 바꿀까요? 바로 저장돼요.')) return;
      plan = fromRecommend();
      changed();
      msg = '자동 추천을 적용했어요.';
      draw();
    };
    root.querySelector('#clear').onclick = () => {
      if (!confirm('모든 멤버를 후보로 옮기고 팀 명단을 비울까요? 바로 저장돼요.')) return;
      // 지금 명단 + 아직 명단에 없는 참여자까지 전부 후보로
      const planned = inPlan();
      const rest = cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag));
      plan = [...plan.map((p) => ({ ...p, clan: null })), ...rest.map((c) => ({ tag: c.tag, name: c.name, clan: null, order: 0, reason: c.reason }))];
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
      for (const c of cands.filter((c) => votes[c.tag]?.vote === 'in' && !planned.has(c.tag)))
        plan.push({ tag: c.tag, name: c.name, clan: null, order: 0, reason: c.reason });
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
    const ordered = sorted();
    const lines = [`📋 ${monthLabel(season)} 리그전 명단`, ''];
    for (const r of rosterClans) {
      const list = ordered.filter((p) => p.clan === r.tag);
      lines.push(`[${clanName(r)}] ${list.length}/${r.size}명`);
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
