import {paused, changePause, workoutTime} from './workout-time.js';
import {mountRestTimer} from './rest-ui.js';
import {activityType, reserveKind, workoutCounts, pendingConfirmations, completionSequence, reassignHistoricalExercise, analysisMetadata, compactAnalysisData} from './workout-review.js';
import {timerAfterSetChange,restTimerIsLinked,validRestSeconds,DEFAULT_REST_SECONDS} from './rest-timer.js';
import {chooseAction} from './dialogs.js';
import {chooseExercise, matchesExercise, filterOptions, equipmentLabel, muscleLabel} from './exercises.js';
import {historyCorrections, correctedPlanVersion, hasPlanChanges, workoutStructure, originalStructure, planVersionFromWorkout} from './workout-plan.js';
import {alternativesFor,canSubstitute,makeSubstitute,substitutionPlanSlot,permanentSubstitutionVersion,planProjection,substituteTarget} from './substitutions.js';
import {setupUpdates} from './updates.js';
import {editPlannedExercise,revisedPlanVersion,revisedPlanStructure} from './plan-editor.js';
import {catalog, exerciseLabel} from './catalog.js';
import { openDatabase, readAll, commitChanges } from './db.js';
import { validatePackage, mergeData } from './validation.js';
import { validateSchema } from './schema.js';
import { businessErrors } from './business.js';
import { seedData, id, startWorkout, makeInstance, makeSet, completionErrors, parseClock, formatClock } from './workout.js';
const $ = s => document.querySelector(s),
  view = $('#view'),
  status = $('#status');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);
let db,
  data,
  schema,
  lastCommitted,
  restUi,
  queue = Promise.resolve(),
  draft = '',
  historyId = null,
  // Finished workouts are edited on an in-memory copy; nothing is written until「保存修改」.
  historyDraft = null,
  historyBase = null,
  historyFilter = {from: '', to: '', plan: '', exercise: ''},
  historyFilterOpen = false,
  keepScroll = false,
  currentScreen = null;
// Each screen keeps its own scroll offset: lists and the live workout reopen where they were
// left (whether by the back gesture, a tab or「返回历史」); a history record opens at its top.
// Re-renders within a screen never move the page.
const scrollMemory = new Map();
const screenKey = () => {
  const route = location.hash.slice(1) || 'home';
  return route === 'workout' ? 'workout:' + (data ? active()?.id || '' : '') : route;
};
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
// Scroll events arrive asynchronously, possibly after the URL has already changed, so they are
// attributed to the screen on display (set by render), not to the URL.
window.addEventListener('scroll', () => {
  if (currentScreen) scrollMemory.set(currentScreen, window.scrollY);
}, {passive: true});
function restoreScroll() {
  if (keepScroll) {
    keepScroll = false;
    return;
  }
  const key = screenKey();
  window.scrollTo(0, key.startsWith('workout/') ? 0 : scrollMemory.get(key) ?? 0);
}
const NUMERIC_FIELDS = ['weight', 'reps', 'duration_seconds', 'distance_meters', 'time_in_reserve_seconds'];
const button = (label, action, attrs = '') => `<button data-action="${action}" ${attrs}>${label}</button>`;
// Display-only local time; stored values and edit fields keep the original ISO 8601 string.
const when = v => {
  const d = new Date(v);
  if (v == null || !Number.isFinite(d.getTime())) return String(v ?? '');
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 周${'日一二三四五六'[d.getDay()]} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
function error(e) {
  $('#error').textContent = e.message || e;
}
async function save() {
  const settings=data.settings?.[0];if(settings?.rest_timer&&!restTimerIsLinked(settings.rest_timer,data))settings.rest_timer=null;
  status.textContent = '保存中…';
  const snapshot = structuredClone(data);
  const pending = queue.catch(() => {}).then(async () => {
    await commitChanges(db, lastCommitted, snapshot);
    lastCommitted = snapshot;
  });
  queue = pending;
  try {
    await pending;
    if (queue === pending) status.textContent = '已保存';
  } catch (e) {
    if (lastCommitted) {
      data = structuredClone(lastCommitted);
      render();
    }
    status.textContent = '保存失败';
    error(e);
    throw e;
  }
}
const currentVersion = planId => data.plan_versions.filter(v => v.plan_id === planId).sort((a, b) => Date.parse(a.created_at || '1970-01-01T00:00:00Z') - Date.parse(b.created_at || '1970-01-01T00:00:00Z') || a.id.localeCompare(b.id)).at(-1);
const active = () => data.workouts.find(w => w.status === 'active');
// The live workout saves on every change. A finished workout opened from history is edited
// as a draft so corrections can be reviewed, saved together, or rolled back.
function currentWorkout() {
  if (!historyId) return active();
  if (historyDraft?.id === historyId) return historyDraft;
  const saved = data.workouts.find(w => w.id === historyId);
  if (!saved || saved.status !== 'finished') return saved;
  historyDraft = structuredClone(saved);
  historyBase = JSON.stringify(saved);
  return historyDraft;
}
const draftDirty = () => !!historyDraft && JSON.stringify(historyDraft) !== historyBase;
const draftText = () => !historyBase ? '补录训练尚未保存' : '有未保存的修改，保存后才会写入历史';
function dropDraft() {
  historyDraft = null;
  historyBase = null;
}
async function persistWorkout(w) {
  if (w && w === historyDraft) {
    updateDraftBar();
    return;
  }
  await save();
}
function correctionOptions(record) {
  const base = data.plan_versions.find(v => v.id === record.plan_version_id);
  const latest = base && currentVersion(base.plan_id);
  const changes = historyCorrections(record, latest).filter(({to}) =>
    data.exercises.some(e => e.id === to && !e.archived));
  return {latest, changes};
}
function draftBar() {
  return `<div id="draft-bar" class="draft-bar" role="region" aria-label="历史记录修改" ${draftDirty() ? '' : 'hidden'}><p id="draft-state">${draftText()}</p>${button(historyBase ? '放弃修改' : '放弃补录', 'discard-history')}${button('保存修改', 'save-history')}${correctionOptions(historyDraft).changes.length ? button('保存并同步修正动作', 'sync-history') : ''}</div>`;
}
function updateDraftBar() {
  const bar = $('#draft-bar');
  if (!bar) return;
  bar.hidden = !draftDirty();
  $('#draft-state').textContent = draftText();
}
function render() {
  const openPlans = new Set([...view.querySelectorAll('details.plan-exercises[open]')].map(x=>x.dataset.planId));
  const libraryState = $('#exercise-library') ? {open:$('#exercise-library').open,query:$('#exercise-search')?.value||'',equipment:$('#exercise-equipment')?.value||'',muscle:$('#exercise-muscle')?.value||'',status:$('#exercise-status')?.value||'active'} : null;
  const [page = 'home', recordId] = location.hash.slice(1).split('/');
  historyId = page === 'workout' && recordId ? recordId : null;
  currentScreen = screenKey();
  $('#error').textContent = '';
  const tab = page === 'workout' ? (recordId ? 'history' : 'home') : ['', 'home', 'plans', 'history'].includes(page) ? page || 'home' : 'data';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page === 'home' || page === '') {
    view.innerHTML = `<h1>开始训练</h1>${!data.settings[0]?.last_backup_at || Date.now() - Date.parse(data.settings[0].last_backup_at) > 7 * 86400000 ? '<p class="notice">建议导出完整备份，保护本机数据。<a href="#data">前往数据页</a></p>' : ''}${active() ? button((paused(active())?'已暂停 · 返回 ':'恢复 ') + esc(active().name), 'resume') : button('空白训练', 'start')}<div class="cards">${data.plan_versions.filter(v => !data.plans.find(p => p.id === v.plan_id)?.archived && currentVersion(v.plan_id) === v).map(v => button(esc(v.name), 'start', `data-id="${esc(v.id)}"`)).join('')}</div><h2>最近训练</h2>${historyList(data.workouts.filter(w => w.status === 'finished').sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).slice(0, 5))}`;
  } else if (page === 'plans') {
    view.innerHTML = `<h1>训练计划</h1><p>展开计划查看、增删、更换、排序动作及修改目标。每次保存生成新版本，不影响既有训练。JSON 导入仍然可用。</p>${data.plans.map(p => {
      const v = currentVersion(p.id);
      return `<article><h2>${esc(v?.name || p.id)}</h2><p>${v?.exercises.length || 0} 个动作 · ${p.archived ? '已归档' : '使用中'}</p>${v?planExerciseList(v,openPlans.has(p.id)):''}${button('导出', 'export-plan', `data-id="${esc(p.id)}"`)}${button('编辑 JSON', 'edit-plan', `data-id="${esc(v?.id)}"`)}${button('复制', 'copy-plan', `data-id="${esc(v?.id)}"`)}${button('归档/恢复', 'archive', `data-id="${esc(p.id)}"`)}</article>`;
    }).join('')}<label>上传计划 JSON 文件<input id="plan-file" type="file" accept=".json,application/json"></label><p>支持单个计划对象或导出的完整计划数据包。选择文件后校验并保存。</p><label>计划版本 JSON<textarea id="plan-json" rows="12">${esc(draft)}</textarea></label>${button('校验并保存计划', 'save-plan')}<p>全新计划填写 name、exercises，每个动作包含 exercise_id 和 target_sets。</p>`;
  } else if (page === 'workout') {
    const w = currentWorkout();
    if (!w) {
      location.hash = 'home';
      return;
    }
    const editingHistory = w === historyDraft;
    view.innerHTML = `<h1>${esc(w.name)}</h1>${editingHistory ? '<p>修改历史记录后点击「保存修改」才会写入，保存前可随时放弃。</p>' : ''}${w.prefill_mode?`<p>本次预填：${w.prefill_mode==='history_first'?'上次表现优先':'计划目标优先'}</p>`:''}<p>${esc(workoutSummary(w,false))}</p>${timePanel(w)}${w.status === 'finished' ? `<label>开始时间（带时区）<input id="started-at" value="${esc(w.started_at)}"></label><label>结束时间（带时区）<input id="ended-at" value="${esc(w.ended_at)}"></label>` : ''}<p>${esc(when(w.started_at))}${w.ended_at ? ' → ' + esc(when(w.ended_at)) : ''}</p>${editingHistory && historyBase ? `<div class="export-row">${button('复制本次精简分析 JSON', 'copy-workout-analysis')}${button('导出本次分析数据', 'export-workout-analysis')}${correctionOptions(w).changes.length ? button('同步修正动作到计划', 'sync-history') : ''}</div>` : ''}${completionTimeline(w)}${w.exercises.map((e, ei) => `<article${e.skipped ? ' class="is-skipped"' : ''}><h2>${esc(exerciseLabel(e.snapshot))} ${e.skipped ? '（已跳过）' : ''}</h2><p>${esc(trackingLabel(e.snapshot))} · ${esc(activityTypeLabel(e.snapshot))}</p>${countRule(e) ? `<p class="count-rule">${esc(countRule(e))}</p>` : ''}${e.substitution?`<p class="notice">器械替代 · ${e.substitution.scope==='session'?'仅本次训练':'已单独更新计划'} · 原动作 ${esc(exerciseLabel(e.substitution.plan_snapshot))}</p>`:''}${w.status==='active'&&canSubstitute(e)&&alternativesFor(e.snapshot,data.exercises).length?button('器械占用 · 推荐替代','suggest-ex',`data-e="${ei}"`):''}${e.target ? `<p>${e.target.exercise_id && e.target.exercise_id!==e.exercise_id?'原计划目标':'目标'}：${esc(targetText(e))}</p>` : ''}<div class="sets">${e.sets.map((s, si) => setRow(e, s, ei, si)).join('')}</div>${button('添加组', 'add-set', `data-e="${ei}"`)}${button('上移', 'move-ex', `data-e="${ei}"`)}${button('下移', 'move-ex-down', `data-e="${ei}"`)}${button('在此后添加动作', 'insert-ex', `data-e="${ei}"`)}${button('替换动作', 'replace-ex', `data-e="${ei}"`)}${w.status==='finished'?button('修正动作归属（保留组）','correct-ex',`data-e="${ei}"`):''}${button('跳过/恢复', 'skip', `data-e="${ei}"`)}${button('删除动作', 'delete-ex', `data-e="${ei}"`)}</article>`).join('')}${button('添加动作', 'add-ex')}<label>训练备注<textarea id="notes">${esc(w.notes)}</textarea></label>${w.status === 'active' ? pauseButton(w)+button('结束训练', 'finish')+button('放弃本次录入','discard')+(hasPlanChanges(data,w)?button('按本次编排更新计划','sync-plan'):'') : button('返回历史', 'history')}${editingHistory ? draftBar() : ''}`;
  } else if (page === 'history') {
    const f = historyFilter;
    // Three zones: page action, a collapsible filter panel that states what it filters, and the results.
    view.innerHTML = `<div class="page-head"><h1>训练历史</h1>${button('补录训练', 'backfill')}</div><details id="history-filter" class="filter-panel"${historyFilterOpen ? ' open' : ''}><summary>筛选<span id="filter-state"></span></summary><div class="filter-grid"><label>开始日期<input id="from" type="date" value="${esc(f.from)}"></label><label>结束日期<input id="to" type="date" value="${esc(f.to)}"></label><label>计划<select id="filter-plan"><option value="">全部计划</option>${data.plans.map(p => `<option value="${esc(p.id)}" ${f.plan === p.id ? 'selected' : ''}>${esc(currentVersion(p.id)?.name || p.id)}</option>`).join('')}</select></label><label>动作<select id="filter-ex"><option value="">全部动作</option>${data.exercises.map(e => `<option value="${esc(e.id)}" ${f.exercise === e.id ? 'selected' : ''}>${esc(exerciseLabel(e))}</option>`).join('')}</select></label></div>${button('清除筛选', 'clear-filter')}</details><div class="list-head"><h2>训练记录</h2><span id="history-count"></span></div><div id="history-list"></div>`;
    updateHistoryResults();
  } else {
    view.innerHTML = `<h1>数据</h1><h2>个人资料</h2><textarea id="profile" rows="5">${esc(JSON.stringify(data.profile[0], null, 2))}</textarea>${button('保存资料', 'profile')}${restSettings()}<details id="exercise-library"><summary>动作库（${data.exercises.length} 个动作）</summary>${libraryFilters()}<div id="exercise-list">${data.exercises.map(e => `<p data-exercise-id="${esc(e.id)}"><strong>${esc(exerciseLabel(e))}</strong><small>${esc(equipmentLabel(e))} · ${esc(muscleLabel(e))}</small> ${button('编辑', 'edit-ex', `data-id="${esc(e.id)}"`)}${button(e.archived ? '恢复' : '归档', 'archive-ex', `data-id="${esc(e.id)}"`)}</p>`).join('')}</div><textarea id="exercise-json" placeholder='{"name":"新动作","tracking_type":"weight_reps","laterality":"bilateral"}'></textarea>${button('保存动作', 'save-ex')}</details><h2>交换与备份</h2><p>最近发起备份：${esc(data.settings[0]?.last_backup_at ? when(data.settings[0].last_backup_at) : '尚未备份')}</p><div class="range"><label>开始日期<input id="export-from" type="date"></label><label>结束日期<input id="export-to" type="date"></label></div>${button('导出分析数据', 'analysis')}${button('导出精简分析数据', 'compact-analysis')}${button('导出全部计划', 'plans-export')}${button('完整备份', 'backup')}${button('复制分析 JSON', 'copy-analysis')}${button('复制精简分析 JSON', 'copy-compact-analysis')}<label>JSON 文件<input id="file" type="file" accept=".json,application/json"></label><textarea id="json" rows="10">${esc(draft)}</textarea>${button('校验并预览', 'check')}${button('合并导入', 'import')}${button('完整替换恢复', 'restore')}<pre id="preview"></pre>`;
  }
  if (page === 'workout' && paused(currentWorkout())) {
    view.querySelectorAll('[data-action="done"]').forEach(b => b.disabled = true);
  }
  if($('#exercise-library')){if(libraryState){$('#exercise-library').open=libraryState.open;$('#exercise-search').value=libraryState.query;$('#exercise-equipment').value=libraryState.equipment;$('#exercise-muscle').value=libraryState.muscle;$('#exercise-status').value=libraryState.status;}filterLibrary();}
  restUi?.render();
}
function planExerciseList(version,open) {
  return `<details class="plan-exercises" data-plan-id="${esc(version.plan_id)}"${open?' open':''}><summary>查看与修改动作（${version.exercises.length}）</summary><div class="plan-exercise-list">${version.exercises.map((target,index)=>{
    const exercise=data.exercises.find(e=>e.id===target.exercise_id);
    if(!exercise)return `<p>${esc(target.exercise_id)}（动作定义缺失）</p>`;
    const info=targetText({snapshot:exercise,target});
    const extra=[target.warmup_sets?`热身 ${target.warmup_sets} 组`:'',target.target_reps!=null&&target.target_rep_range?`范围 ${target.target_rep_range.join('–')} 次`:'',target.rest_seconds==null&&activityType(exercise)==='strength'?'休息使用默认值':''].filter(Boolean).join(' · ');
    const attrs=`data-id="${esc(version.id)}" data-e="${index}"`;
    return `<div class="plan-exercise"><div><strong>${index+1}. ${esc(exerciseLabel(exercise))}</strong><p>${esc(info)}${extra?' · '+esc(extra):''}</p>${target.notes?`<small>${esc(target.notes)}</small>`:''}</div><div class="plan-exercise-actions">${button('修改','edit-plan-target',attrs+' aria-label="修改 '+esc(exercise.name_zh||exercise.name)+' 目标"')}${button('更换','replace-plan-target',attrs+' aria-label="更换 '+esc(exercise.name_zh||exercise.name)+'"')}${button('上移','move-plan-target-up',attrs+' aria-label="上移 '+esc(exercise.name_zh||exercise.name)+'" '+(index===0?'disabled':''))}${button('下移','move-plan-target-down',attrs+' aria-label="下移 '+esc(exercise.name_zh||exercise.name)+'" '+(index===version.exercises.length-1?'disabled':''))}${button('删除','delete-plan-target',attrs+' aria-label="删除 '+esc(exercise.name_zh||exercise.name)+'" class="danger"')}</div></div>`;
  }).join('')}${!version.exercises.length?'<p>暂无动作</p>':''}</div>${button('添加动作','add-plan-target',`data-id="${esc(version.id)}"`)}</details>`;
}
function field(label, key, value) {
  return `<label>${label}<input type="number" min="0" inputmode="decimal" data-field="${key}" value="${esc(value)}"></label>`;
}
// Cardio and mobility time is entered as mm:ss; the colon needs the full keyboard on iOS.
function clockField(label, key, value) {
  return `<label>${label}<input type="text" autocomplete="off" spellcheck="false" placeholder="25:30" data-field="${key}" data-format="mmss" value="${esc(formatClock(value))}"></label>`;
}
const usesClock = snapshot => activityType(snapshot) !== 'strength';
// Dumbbells and kettlebells are always recorded as the weight of one implement, never the pair's total.
const isFreeWeight = snapshot => ['dumbbell', 'kettlebell'].includes(snapshot.equipment);
const weightLabel = (snapshot, unit) => `${snapshot.weight_basis==='plates_total_excluding_sled'?'挂片总重（不含滑架）':snapshot.weight_basis==='selected_stack'?'配重刻度':isFreeWeight(snapshot)?'单只重量':'重量'} ${unit}`;
const weightText = (snapshot, weight, unit) => `${snapshot.weight_basis==='plates_total_excluding_sled'?'挂片总重 ':snapshot.weight_basis==='selected_stack'?'配重刻度 ':isFreeWeight(snapshot)?'单只 ':''}${weight ?? '—'} ${unit}`;
const durationText = (snapshot, seconds) => seconds == null ? '—' : usesClock(snapshot) ? formatClock(seconds) : `${seconds} 秒`;
// Counting rules, stated where values are entered:
// bilateral = both sides move together, so one full movement counts once (rep_count_mode total);
// unilateral = values describe one side (per_side); equal sides are recorded once, never doubled;
// unknown = an imported raw value whose basis is not known.
function trackingLabel(snapshot) {
  return ({weight_reps:'重量 × 次数',bodyweight_reps:'自重 × 次数',duration:'时长',distance_duration:'距离 × 时长'})[snapshot.tracking_type] || snapshot.tracking_type;
}
function countRule(e) {
  if (usesClock(e.snapshot)) return '';
  const timed = ['duration', 'distance_duration'].includes(e.snapshot.tracking_type), what = timed ? '时长' : '次数';
  if (e.snapshot.laterality === 'unknown') return '原始侧别未知：数值按导入时的原始记录';
  if (e.snapshot.laterality === 'unilateral') {
    if (e.sets.some(s => s.rep_count_mode === 'unknown')) return `单侧动作：${what}按每侧记；部分历史组为原始数值，口径未知`;
    return `单侧动作：${what}按每侧记，左右同值只记一次，不相加`;
  }
  return timed ? '双侧同时：记整组时长' : '双侧同时发力：两侧一起完成一次动作计 1 次';
}
function sideLabel(set, what) {
  if (set.rep_count_mode === 'unknown') return what + '（原始）';
  if (set.rep_count_mode !== 'per_side') return what;
  return (set.side === 'left' ? '左侧' : set.side === 'right' ? '右侧' : '每侧') + what;
}
function targetText(e) {
  const t = e.target, per = e.snapshot.laterality === 'unilateral' ? '/侧' : '', parts = [`${t.target_sets} 组`];
  if (t.target_weight != null) parts.push(weightText(e.snapshot, t.target_weight, t.weight_unit));
  if (t.target_reps != null) parts.push(`${t.target_reps} 次${per}`);
  else if (Array.isArray(t.target_rep_range)) parts.push(`${t.target_rep_range[0]}–${t.target_rep_range[1]} 次${per}`);
  if (t.target_duration != null) parts.push(durationText(e.snapshot, t.target_duration) + per);
  if (reserveKind(e.snapshot)==='rir' && t.target_rir != null) parts.push(`RIR ${t.target_rir}`);
  if (reserveKind(e.snapshot)==='tir' && t.target_time_in_reserve_seconds != null) parts.push(`TIR ${t.target_time_in_reserve_seconds} 秒`);
  if (t.rest_seconds != null) parts.push(`休息 ${t.rest_seconds} 秒`);
  return parts.join(' · ');
}
function lastText(e, last) {
  const type = e.snapshot.tracking_type,
    per = last.rep_count_mode === 'unknown' ? '（原始）' : last.rep_count_mode !== 'per_side' ? '' : last.side === 'left' ? '（左侧）' : last.side === 'right' ? '（右侧）' : '/侧',
    parts = [];
  if (type === 'weight_reps' || e.snapshot.record_weight) parts.push(weightText(e.snapshot, last.weight, last.weight_unit));
  if (type === 'weight_reps' || type === 'bodyweight_reps') parts.push(`${last.reps ?? '—'} 次${per}`);
  if (type === 'duration' || type === 'distance_duration') parts.push(durationText(e.snapshot, last.duration_seconds) + per);
  if (type === 'distance_duration') parts.push(`${last.distance_meters ?? '—'} 米`);
  const kind=reserveKind(e.snapshot);
  return parts.join(' × ') + (kind==='rir'?` · RIR ${last.rir ?? '未知'}`:kind==='tir'?` · TIR ${last.time_in_reserve_seconds==null?'未知':last.time_in_reserve_seconds+' 秒'}`:'');
}
function activityTypeLabel(snapshot) {
  return ({strength:'力量',cardio:'有氧',mobility:'活动度',other:'其他'})[activityType(snapshot)] || '其他';
}
function timeText(w) {
  const t = workoutTime(w);
  if (!t) return '时长未知';
  return '训练 '+formatClock(t.training_seconds)+' · 暂停 '+formatClock(t.paused_seconds)+' · 总计 '+formatClock(t.elapsed_seconds);
}
function pauseButton(w) {
  return paused(w) ? button('继续训练','resume-workout') : button('暂停训练','pause-workout');
}
function timePanel(w) {
  const intervals = w.pause_intervals || [];
  const log = intervals.map(p => `<p>${esc(when(p.started_at))} → ${p.ended_at ? esc(when(p.ended_at)) : '暂停中'}${p.notes ? ' · '+esc(p.notes) : ''}</p>`).join('');
  return `<p id="workout-time">${timeText(w)}</p>
    ${w.status==='active' ? pauseButton(w) : ''}
    ${paused(w) ? `<label>已暂停 · 继续后才能确认组<input id="pause-note" placeholder="暂停原因（可选）" value="${esc(intervals.at(-1).notes||'')}"></label>` : ''}
    ${log ? `<details><summary>暂停记录（${intervals.length}）</summary>${log}</details>` : ''}`;
}
setInterval(() => {
  const label = $('#workout-time');
  if (label && !historyId && active()) label.textContent = timeText(active());
}, 1000);

function workoutSummary(w, includeTime = true) {
  const counts=workoutCounts(w);
  const parts=[`已完成 ${counts.strength_work_sets} 个力量工作组`];
  if(counts.strength_warmup_sets)parts.push(`力量热身 ${counts.strength_warmup_sets} 组`);
  for(const [type,label] of [['cardio','有氧'],['mobility','活动度']]) {
    if(counts[type+'_sets'])parts.push(`${label} ${counts[type+'_sets']} 组${counts[type+'_duration_seconds']>0?' · '+Math.round(counts[type+'_duration_seconds']/60*10)/10+' 分钟':''}`);
  }
  if(counts.other_sets)parts.push(`其他 ${counts.other_sets} 组`);
  if (includeTime && w.status === 'finished' && w.pause_intervals?.length) parts.push(timeText(w));
  return parts.join(' · ');
}
function completionTimeline(w) {
  const {known,unknown}=completionSequence(w);
  if(!known.length&&!unknown.length)return '';
  return `<details class="completion-timeline"><summary>完成确认时间线（${known.length} 组有时间）</summary><p>以下按完成确认时间排序，不代表动作开始时间；下方动作列表仍是可编辑编排。相同时间无法判断先后。</p>${known.map(item=>{const e=w.exercises.find(x=>x.id===item.exercise_instance_id);return `<p>${esc(when(item.completed_at))} · ${esc(exerciseLabel(e.snapshot))} · 第 ${item.set_number} 组${item.set_type==='warmup'?'（热身）':''}</p>`;}).join('')}${unknown.length?`<p>${unknown.length} 个已完成组缺少时间戳，未推测顺序。</p>`:''}</details>`;
}
// Filters apply as soon as a value changes; only the results and summary are redrawn, so an open
// date or select picker is never replaced underneath the user.
function updateHistoryResults() {
  const list = filteredHistory(),
    total = data.workouts.filter(w => w.status === 'finished').length,
    summary = filterSummary();
  $('#history-list').innerHTML = list.length ? historyList(list) : `<p>${summary ? '没有符合筛选条件的训练记录。' : '暂无训练记录'}</p>`;
  $('#history-count').textContent = summary ? `${list.length} / ${total} 次` : `共 ${total} 次`;
  $('#filter-state').textContent = summary || '全部记录';
  $('#history-filter').classList.toggle('is-active', !!summary);
  $('[data-action="clear-filter"]').hidden = !summary;
}
function filterSummary() {
  const {from, to, plan, exercise} = historyFilter,
    parts = [];
  if (from || to) parts.push(from && to ? from === to ? from : `${from} 至 ${to}` : from ? `${from} 起` : `至 ${to}`);
  if (plan) parts.push(currentVersion(plan)?.name || plan);
  if (exercise) parts.push(exerciseLabel(data.exercises.find(e => e.id === exercise) || {name: exercise}));
  return parts.join(' · ');
}
function filteredHistory() {
  const {from, to, exercise, plan} = historyFilter;
  return data.workouts.filter(w => w.status === 'finished' && (!from || w.started_at.slice(0, 10) >= from) && (!to || w.started_at.slice(0, 10) <= to) && (!exercise || w.exercises.some(e => e.exercise_id === exercise)) && (!plan || data.plan_versions.find(v => v.id === w.plan_version_id)?.plan_id === plan)).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
}
function historyList(list) {
  // The title link stretches over the card, so tapping anywhere outside the buttons opens it.
  return list.map(w => `<article class="history-item"><h3><a href="#workout/${esc(w.id)}">${esc(w.name)}</a></h3><p>${esc(when(w.started_at))} · ${esc(workoutSummary(w))}</p>${button('查看/修正', 'open-history', `data-id="${esc(w.id)}"`)}${button('删除', 'delete-workout', `data-id="${esc(w.id)}"`)}</article>`).join('') || '<p>暂无训练记录</p>';
}
function packageData(type, selected = data) {
  const ordered = structuredClone(selected);
  for (const records of Object.values(ordered)) records.sort((a, b) => a.id.localeCompare(b.id));
  return {
    schema_version: '1.0',
    type,
    exported_at: new Date().toISOString(),
    data: ordered
  };
}
// Analysis package for finished workouts matching `include`, with the plans and exercises they reference.
function analysisPackage(include, compact = false) {
  const selected = structuredClone(data);
  selected.workouts = selected.workouts.filter(w => w.status === 'finished' && include(w));
  selected.settings = [];
  const versionIds = new Set(selected.workouts.flatMap(w => [w.plan_version_id,w.plan_sync_version_id]).filter(Boolean));
  selected.plan_versions = selected.plan_versions.filter(v => versionIds.has(v.id));
  const planIds = new Set(selected.plan_versions.map(v => v.plan_id));
  selected.plans = selected.plans.filter(p => planIds.has(p.id));
  const exerciseIds = new Set([...selected.workouts.flatMap(w => w.exercises.flatMap(e => [e.exercise_id,e.substitution?.plan_exercise_id,...(e.substitution?.events||[]).flatMap(x=>[x.from_exercise_id,x.to_exercise_id])].filter(Boolean))), ...selected.plan_versions.flatMap(v => v.exercises.map(e => e.exercise_id))]);
  selected.exercises = selected.exercises.filter(e => exerciseIds.has(e.id));
  const output = packageData('analysis', compact ? compactAnalysisData(selected) : selected);
  output.analysis_metadata = analysisMetadata(output.data.workouts, compact);
  return output;
}
function download(value, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {
    type: 'application/json;charset=utf-8'
  }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name || `lifelog-${value.type}${value.analysis_metadata?.compact?'-compact':''}-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function parse(text = $('#json')?.value) {
  const value = JSON.parse(text);
  if(value?.analysis_metadata?.compact===true)throw new Error('精简分析包仅用于外部分析；请使用完整分析包或完整备份导入。');
  const errors = [...validatePackage(value), ...validateSchema(value, schema)];
  if (errors.length) throw new Error(errors.join('\n'));
  if (value.type === 'backup' && (value.data.profile.length !== 1 || value.data.settings.length !== 1)) throw new Error('完整备份必须包含一个 Profile 和一个 settings 对象');
  const semantic = businessErrors(value.data);
  if (semantic.length) throw new Error(semantic.join('\n'));
  return value;
}
view.addEventListener('input', async event => {
  try {
    const target = event.target;
    if (['exercise-search','exercise-equipment','exercise-muscle','exercise-status'].includes(target.id)) { filterLibrary(); return; }
    if (target.id === 'json' || target.id === 'plan-json') {
      draft = target.value;
      return;
    }
    const w = currentWorkout();
    if (target.id === 'pause-note' && paused(w)) {
      w.pause_intervals.at(-1).notes = target.value;
      await save();
      return;
    }
    if (target.id === 'notes') {
      w.notes = target.value;
      await persistWorkout(w);
    }
    if ((target.id === 'started-at' || target.id === 'ended-at') && w === historyDraft) {
      w[target.id === 'started-at' ? 'started_at' : 'ended_at'] = target.value.trim();
      await persistWorkout(w);
      return;
    }
    const fs = target.closest('fieldset');
    if (fs && target.dataset.field) {
      const ex = w.exercises[+fs.dataset.e],
        set = ex.sets[+fs.dataset.s],
        key = target.dataset.field,
        numeric = NUMERIC_FIELDS.includes(key),
        clock = target.dataset.format === 'mmss';
      if (clock && Number.isNaN(parseClock(target.value))) {
        target.setAttribute('aria-invalid', 'true');
        return;
      }
      if (numeric && !clock && target.value !== '' && (!Number.isFinite(Number(target.value)) || Number(target.value) < 0 || ['reps','time_in_reserve_seconds'].includes(key) && !Number.isInteger(Number(target.value)))) {
        target.setAttribute('aria-invalid', 'true');
        throw new Error('请输入非负数字，次数和 TIR 必须为整数');
      }
      const value = clock ? parseClock(target.value) : numeric ? target.value === '' ? null : Number(target.value) : target.value || null;
      // A confirmed set keeps its last valid values while being retyped. Never un-confirm it
      // silently (that also dropped its rest timer); the change handler restores on blur.
      if (set.completed && completionErrors(ex, {...set, [key]: value}).length) {
        target.setAttribute('aria-invalid', 'true');
        return;
      }
      target.removeAttribute('aria-invalid');
      set[key] = value;
      await persistWorkout(w);
    }
  } catch (e) {
    error(e);
  }
});
view.addEventListener('change', async event => {
  const row = event.target.closest?.('fieldset.set-row');
  const clock = event.target.dataset?.format === 'mmss';
  if (row && event.target.getAttribute('aria-invalid') === 'true') {
    const set = currentWorkout()?.exercises[+row.dataset.e]?.sets[+row.dataset.s],
      stored = set?.[event.target.dataset.field];
    if (set) event.target.value = clock ? formatClock(stored) : stored ?? '';
    event.target.removeAttribute('aria-invalid');
    error(set?.completed ? '已完成的组需要有效数值，已恢复原值；如需清空，请先撤销完成' : clock ? '时长请按 分:秒 填写，例如 25:30；已恢复原值' : '输入无效，已恢复原值');
    return;
  }
  if (row && clock) {
    const set = currentWorkout()?.exercises[+row.dataset.e]?.sets[+row.dataset.s];
    if (set) event.target.value = formatClock(set.duration_seconds);
    return;
  }
  if(['rest-auto-setting','rest-sound-setting','rest-awake-setting','rest-default-seconds'].includes(event.target.id)){
    try{const target=event.target,settings=data.settings[0];
      if(target.id==='rest-default-seconds'){const value=Number(target.value);if(!validRestSeconds(value))throw new Error('默认休息须大于 0 且不超过 86400 秒');settings.rest_default_seconds=value;}
      else settings[{'rest-auto-setting':'rest_auto_start','rest-sound-setting':'rest_sound_enabled','rest-awake-setting':'rest_keep_awake'}[target.id]]=target.checked;
      await save();restUi?.render();
    }catch(e){error(e);}return;
  }

  if(['exercise-equipment','exercise-muscle','exercise-status'].includes(event.target.id)){filterLibrary();return;}
  if (['from', 'to', 'filter-plan', 'filter-ex'].includes(event.target.id)) {
    historyFilter = {from: $('#from').value, to: $('#to').value, plan: $('#filter-plan').value, exercise: $('#filter-ex').value};
    updateHistoryResults();
    return;
  }
  if (event.target.id === 'file' || event.target.id === 'plan-file') {
    try {
      const file=event.target.files[0];if(!file)return;
      draft = await file.text();
      $(event.target.id === 'plan-file' ? '#plan-json' : '#json').value = draft;
    } catch (e) {
      error(e);
    }
  }
});
view.addEventListener('click', async event => {
  const b = event.target.closest('[data-action]');
  if (!b) return;
  try {
    const action = b.dataset.action,
      w = currentWorkout(),
      fs = b.closest('fieldset'),
      ei = +(fs?.dataset.e ?? b.dataset.e),
      si = +fs?.dataset.s,
      ex = w?.exercises[ei],
      set = ex?.sets[si];
    if (action === 'start') {
      if (active()) throw new Error('请先恢复或结束当前训练');
      const versionId = b.dataset.id || null;
      const choice = versionId ? await choosePrefill() : 'plan';
      if (choice === null) return;
      if (active()) throw new Error('请先恢复或结束当前训练');
      data.workouts.push(startWorkout(data, versionId, {inheritHistory:choice==='history'}));
      historyId = null;
      await save();
      location.hash = 'workout';
    } else if (action === 'backfill') {
      // A backfill is a draft until saved; leaving without saving adds nothing to history.
      const record = startWorkout(data);
      record.name = '补录训练';
      record.status = 'finished';
      record.ended_at = record.started_at;
      historyDraft = record;
      historyBase = null;
      location.hash = 'workout/' + record.id;
    } else if (action === 'sync-history') {
      const {latest, changes} = correctionOptions(w);
      if (!changes.length) return;
      const label = id => exerciseLabel(data.exercises.find(e => e.id === id));
      const summary = changes.map(({from,to}) => label(from)+' → '+label(to)).join('\n');
      const choice = await chooseAction({id:'history-plan-options', title:'确认同步到 '+latest.name,
        message:summary+'\n\n同时保存历史修改。仅替换以上动作，保留最新计划的顺序、组数和其他目标，清除被替换动作的目标重量。下次可选择「继承上次表现」。',
        choices:[{value:'sync',label:'保存计划新版本'},{value:null,label:'取消'}]});
      if (!choice || historyDraft !== w || latest !== currentVersion(latest.plan_id)) return;
      await saveHistoryDraft(correctedPlanVersion(latest, changes));
    } else if (action === 'save-history') {
      await saveHistoryDraft();
    } else if (action === 'discard-history') {
      if (!historyBase) {
        if (!confirm('放弃这次补录？')) return;
        dropDraft();
        location.hash = 'history';
        return;
      }
      if (draftDirty() && !confirm('放弃对这次训练的全部未保存修改？')) return;
      dropDraft();
      render();
    } else if (action === 'copy-workout-analysis' || action === 'export-workout-analysis') {
      if (draftDirty()) throw new Error('请先保存或放弃修改，再导出本次训练');
      const output = analysisPackage(x => x.id === w.id, action === 'copy-workout-analysis');
      const name = `lifelog-analysis${output.analysis_metadata.compact ? '-compact' : ''}-${w.started_at.slice(0, 10)}-${Date.now()}.json`;
      if (action === 'export-workout-analysis') download(output, name);
      else try {
        await navigator.clipboard.writeText(JSON.stringify(output, null, 2));
        status.textContent = '已复制本次分析数据';
      } catch {
        download(output, name);
        error('无法写入剪贴板，已改为下载文件');
      }
    } else if (action === 'resume') {
      historyId = null;
      location.hash = 'workout';
    } else if (action === 'history') {
      historyId = null;
      location.hash = 'history';
    } else if (action === 'open-history') {
      historyId = b.dataset.id;
      location.hash = 'workout/' + historyId;
    } else if (action === 'clear-legacy-rir') {
      if(reserveKind(ex.snapshot)!=='tir')return;
      if(!confirm('清除旧 RIR 数值？不会自动将它转换为秒数。'))return;
      set.rir=null;await persistWorkout(w);render();
    } else if (action === 'rir') {
      if(reserveKind(ex.snapshot)!=='rir')return;
      set.rir = b.dataset.rir === '' ? null : b.dataset.rir === '5+' ? '5+' : Number(b.dataset.rir);
      await persistWorkout(w);
      render();
    } else if (action === 'test-rest-sound') {
      await restUi?.testSound();
    } else if (action === 'pause-workout' || action === 'resume-workout') {
      changePause(w, data.settings[0], action === 'pause-workout');
      render();
      await save();
    } else if (action === 'done') {
      if (paused(w)) throw Error('请先继续训练');
      restUi?.prepareSound();
      if (!set.completed) {
        const errs = completionErrors(ex, set);
        if (errs.length) throw new Error(errs.join('；'));
      }
      set.completed = !set.completed;
      set.completed_at = set.completed ? new Date().toISOString() : null;
      data.settings[0].rest_timer=timerAfterSetChange(data.settings[0],w,ex,set);
      await persistWorkout(w);
      render();
    } else if (action === 'add-set') {
      ex.sets.push({
        ...makeSet(ex.sets.length),
        weight_unit: data.profile[0]?.weight_unit || 'lb',
        rep_count_mode: ex.snapshot.laterality === 'unilateral' ? 'per_side' : 'total'
      });
      await persistWorkout(w);
      render();
    } else if (action === 'copy-set') {
      const next = ex.sets[si + 1] || makeSet(si + 1);
      if (next.completed) throw new Error('下一组已完成');
      next.weight = set.weight;
      next.reps = set.reps;
      next.weight_unit = set.weight_unit;
      next.rep_count_mode = set.rep_count_mode;
      next.side = set.side;
      if (!ex.sets[si + 1]) ex.sets.push(next);
      await persistWorkout(w);
      render();
    } else if (action === 'delete-set') {
      ex.sets.splice(si, 1);
      ex.sets.forEach((s, i) => s.set_index = i);
      await persistWorkout(w);
      render();
    } else if (action === 'delete-ex') {
      if (confirm('删除当前训练中的动作及其组？')) {
        w.exercises.splice(ei, 1);
        await persistWorkout(w);
        render();
      }
    } else if (action === 'move-ex' || action === 'move-ex-down') {
      const dest = ei + (action === 'move-ex' ? -1 : 1);
      if (!w.exercises[dest]) return;
      [w.exercises[ei], w.exercises[dest]] = [w.exercises[dest], ex];
      // Keep the long workout page mounted and its indices in sync even
      // while IndexedDB is writing. A second tap must hit the moved set.
      const cards = view.querySelectorAll(':scope > article');
      const first = Math.min(ei, dest);
      cards[first].before(cards[first+1]);
      for (const index of [ei,dest]) {
        cards[index].querySelectorAll('[data-e]').forEach(el => el.dataset.e = String(index === ei ? dest : ei));
      }
      if (w.status === 'active') {
        view.querySelector('[data-action="sync-plan"]')?.remove();
        if (hasPlanChanges(data,w)) view.insertAdjacentHTML('beforeend',button('按本次编排更新计划','sync-plan'));
        restUi?.render();
      }
      await persistWorkout(w);
    } else if (action === 'skip') {
      ex.skipped = !ex.skipped;
      await persistWorkout(w);
      render();
    } else if (action === 'suggest-ex') {
      if(w.status!=='active'||!canSubstitute(ex))throw new Error('仅支持尚未完成组、未分侧记录的动作；已完成组请保留，再添加替代动作');
      const candidates=alternativesFor(ex.snapshot,data.exercises);
      if(!candidates.length)throw new Error('暂无预编译替代动作，请使用普通替换或调整顺序');
      const selectedId=await chooseAction({id:'substitute-options',title:'器械占用 · 推荐替代',message:'选择可以使用的器械。动作目的相近，但重量和难度不等价；不同器械的重量不会继承。',choices:[...candidates.map(({exercise,group})=>({value:exercise.id,label:exerciseLabel(exercise)+' · '+equipmentLabel(exercise)+' · '+group})),{value:null,label:'取消'}]});
      if(!selectedId)return;
      const dest=data.exercises.find(e=>e.id===selectedId&&!e.archived);
      if(!dest||!canSubstitute(ex))throw new Error('动作状态已改变，请重新选择');
      const slot=dest.id===planProjection(ex).exercise_id?null:substitutionPlanSlot(data,w,ex);
      const scope=await chooseAction({id:'substitute-scope',title:'替代范围',message:exerciseLabel(ex.snapshot)+' → '+exerciseLabel(dest)+'。'+(slot?'默认仅替代本次训练，不修改计划。若设为今后默认，只更新原计划的该动作，不保存其他临时编排。':'当前无需或无法单独更新计划，仅替代本次训练。')+'\n原动作未确认的组将被替换；已做的组请先确认。使用替代动作自己的历史数据或空值。',choices:[{value:'session',label:'仅本次替代'},...(slot?[{value:'plan',label:'同时设为今后默认动作'}]:[]),{value:null,label:'取消'}]});
      if(!scope)return;
      const replacement=makeSubstitute(data,ex,dest,{scope});
      let version=null;
      if(scope==='plan'){
        version=permanentSubstitutionVersion(data,w,ex,dest);
        const next=structuredClone(data);next.plan_versions.push(version);
        const errors=[...validateSchema(packageData('backup',next),schema),...businessErrors(next)];
        if(errors.length)throw new Error(errors.join('；'));
      }
      w.exercises[ei]=replacement;
      if(version){
        data.plan_versions.push(version);
        w.plan_sync_version_id=version.id;
        w.plan_sync_structure=originalStructure(version);
      }
      await persistWorkout(w);render();
    } else if (action === 'correct-ex') {
      if(w.status!=='finished')throw new Error('只能在历史训练中修正动作归属');
      const choice=await chooseExercise(data.exercises,w.exercises,{position:ei,replace:true});
      if(!choice||choice.exerciseId===ex.exercise_id)return;
      const exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
      if(!exercise)throw new Error('所选动作不存在或已归档');
      const corrected=reassignHistoricalExercise(ex,exercise);
      if(!confirm('将本次实际动作修正为 '+exerciseLabel(exercise)+'？重量、次数、RIR、TIR、时间戳、原计划及历史参考均保留。'+(exercise.weight_basis!==ex.snapshot.weight_basis&&exercise.weight_basis?'\n请确认原记录的重量已经符合新动作的重量口径：'+weightLabel(exercise,'')+'。不会自动换算。':'')))return;
      w.exercises[ei]=corrected;
      await persistWorkout(w);render();
    } else if (['add-ex','insert-ex','replace-ex'].includes(action)) {
      const unfinished=w.exercises.findIndex(e=>!e.skipped&&e.sets.some(s=>!s.completed));
      const position=action==='insert-ex'?ei+1:unfinished>=0?unfinished+1:w.exercises.length;
      const choice=await chooseExercise(data.exercises,w.exercises,{position,replace:action==='replace-ex'});
      if(!choice)return;
      const exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
      if(!exercise)throw new Error('所选动作不存在或已归档');
      if(action==='replace-ex'&&ex.sets.some(s=>s.completed||s.weight!==null||s.reps!==null||s.duration_seconds!==null||s.distance_meters!==null||s.time_in_reserve_seconds!=null)&&!confirm('替换会清除当前动作已有的组录入，是否继续？'))return;
      const instance=makeInstance(exercise,action==='replace-ex'?Math.max(1,ex.sets.filter(s=>s.set_type==='working').length):1,data.profile[0]?.weight_unit||'lb');
      if(action==='replace-ex')w.exercises.splice(ei,1,instance);else w.exercises.splice(choice.position,0,instance);
      await persistWorkout(w);render();
    } else if (action === 'sync-plan') {
      const version=await reviewPlanUpdate(w);if(!version)return;
      data.plan_versions.push(version);w.plan_sync_structure=workoutStructure(w);w.plan_sync_version_id=version.id;
      await persistWorkout(w);render();
    } else if (action === 'finish') {
      const pending=pendingConfirmations(w);
      const choices=pending.length?[{value:null,label:'继续训练'}]:[];
      choices.push({value:'save',label:'保存并结束训练'});
      if(hasPlanChanges(data,w))choices.push({value:'save-plan',label:'保存训练并更新计划'});
      choices.push({value:'discard',label:'放弃本次录入',danger:true});
      if(!pending.length)choices.push({value:null,label:'继续训练'});
      const choice=await chooseAction({id:'finish-options',title:'结束训练',message:`${workoutSummary(w)} · ${timeText(w)}。未完成组保留草稿，但不计入实际结果。${pending.length?'\n\n发现 '+pending.length+' 个疑似漏确认组（也可能只是预填值），请检查：\n'+pending.map(s=>s.name+' · 第 '+s.set_number+' 组'+(s.set_type==='warmup'?'（热身）':'')+(s.has_rir?' · RIR '+s.rir:s.time_in_reserve_seconds!=null?' · TIR '+s.time_in_reserve_seconds+' 秒':'')).join('\n')+'\n可返回逐组确认，或明确保存未完成草稿。':''}${hasPlanChanges(data,w)?'\n\n本次动作编排与计划不同。如需今后沿用，请选择「保存训练并更新计划」。':''}`,choices});
      if(!choice)return;
      if(choice==='discard'){await discardWorkout(w);return;}
      let version=null;
      if(choice==='save-plan'){version=await reviewPlanUpdate(w);if(!version)return;}
      if(version){data.plan_versions.push(version);w.plan_sync_structure=workoutStructure(w);w.plan_sync_version_id=version.id;}
      const end = new Date().toISOString();
      if (paused(w)) changePause(w,data.settings[0],false,end);
      w.status='finished';w.ended_at=end;await save();historyId=null;location.hash='history';
    } else if (action === 'discard') {
      await discardWorkout(w);
    } else if (action === 'delete-workout') {
      if (confirm('永久删除这次训练？')) {
        data.workouts = data.workouts.filter(w => w.id !== b.dataset.id);
        await save();
        render();
      }
    } else if (action === 'clear-filter') {
      historyFilter = {from: '', to: '', plan: '', exercise: ''};
      for (const id of ['from', 'to', 'filter-plan', 'filter-ex']) $('#' + id).value = '';
      updateHistoryResults();
    } else if (action === 'export-plan') {
      const selected = structuredClone(data);
      selected.plans = selected.plans.filter(p => p.id === b.dataset.id);
      selected.plan_versions = selected.plan_versions.filter(v => v.plan_id === b.dataset.id);
      const ids = new Set(selected.plan_versions.flatMap(v => v.exercises.map(e => e.exercise_id)));
      selected.exercises = selected.exercises.filter(e => ids.has(e.id));
      selected.workouts = [];
      selected.profile = [];
      selected.settings = [];
      download(packageData('plan', selected));
    } else if (['add-plan-target','delete-plan-target','move-plan-target-up','move-plan-target-down'].includes(action)) {
      const base=data.plan_versions.find(v=>v.id===b.dataset.id);
      if(!base||currentVersion(base.plan_id)?.id!==base.id)throw new Error('计划已有更新，请重新打开');
      const index=Number(b.dataset.e);
      if(action==='add-plan-target'){
        const choice=await chooseExercise(data.exercises,base.exercises.map(t=>({snapshot:data.exercises.find(e=>e.id===t.exercise_id)})),{position:base.exercises.length});
        if(!choice)return;
        const exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
        if(!exercise)throw new Error('动作不存在或已归档');
        const saved=await editPlannedExercise(exercise,{exercise_id:exercise.id,target_sets:1},{defaultUnit:data.profile[0]?.weight_unit||'lb',title:'添加计划动作',onSave:async target=>{
          await savePlanRevision(base,revisedPlanStructure(base,'insert',choice.position,target));
        }});
        if(saved)render();
      }else{
        const target=base.exercises[index];
        if(!target)throw new Error('计划动作不存在');
        if(action==='delete-plan-target'){
          const exercise=data.exercises.find(e=>e.id===target.exercise_id);
          if(!confirm('从今后的计划中删除 '+exerciseLabel(exercise)+'？'+(base.exercises.length===1?'此操作将留下一个空计划，可继续添加动作。':'')+'已有训练记录不受影响。'))return;
        }
        const operation=action==='delete-plan-target'?'delete':action==='move-plan-target-up'?'up':'down';
        await savePlanRevision(base,revisedPlanStructure(base,operation,index));
        render();
      }
    } else if (action === 'edit-plan-target' || action === 'replace-plan-target') {
      const base=data.plan_versions.find(v=>v.id===b.dataset.id);
      if(!base||currentVersion(base.plan_id)?.id!==base.id)throw new Error('计划已有更新，请重新打开');
      const index=Number(b.dataset.e),original=base.exercises[index];
      if(!original)throw new Error('计划动作不存在');
      const source=data.exercises.find(e=>e.id===original.exercise_id);
      let exercise=source,target=structuredClone(original);
      if(action==='replace-plan-target'){
        const choice=await chooseExercise(data.exercises,base.exercises.map(t=>({snapshot:data.exercises.find(e=>e.id===t.exercise_id)})),{position:index,replace:true});
        if(!choice||choice.exerciseId===source.id)return;
        exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
        if(!exercise)throw new Error('动作不存在或已归档');
        target=substituteTarget(original,source,exercise,original);
        if(Object.hasOwn(original,'order'))target.order=original.order;
      }
      const replacing=exercise.id!==source.id;
      const saved=await editPlannedExercise(exercise,target,{defaultUnit:data.profile[0]?.weight_unit||'lb',title:replacing?'确认更换计划动作（重量需重新设定）':'修改动作目标',onSave:async updated=>{
        await savePlanRevision(base,revisedPlanVersion(base,index,updated));
      }});
      if(saved)render();
    } else if (action === 'edit-plan') {
      draft = JSON.stringify(data.plan_versions.find(v => v.id === b.dataset.id), null, 2);
      render();
      $('#plan-json').focus();
    } else if (action === 'copy-plan') {
      const v = structuredClone(data.plan_versions.find(v => v.id === b.dataset.id));
      delete v.id;
      delete v.plan_id;
      v.name += ' 副本';
      draft = JSON.stringify(v, null, 2);
      render();
      $('#plan-json').focus();
    } else if (action === 'archive') {
      const p = data.plans.find(p => p.id === b.dataset.id);
      p.archived = !p.archived;
      await save();
      render();
    } else if (action === 'save-plan') {
      const v = JSON.parse($('#plan-json').value);
      if (Object.hasOwn(v,'schema_version') || Object.hasOwn(v,'data')) {
        const value=parse($('#plan-json').value);
        if(value.type!=='plan'||value.data.workouts.length||value.data.profile.length||value.data.settings.length)throw new Error('计划页仅导入计划数据包；历史或备份请使用数据页');
        if(!value.data.plan_versions.length)throw new Error('文件中没有训练计划');
        const merged=mergeData(data,value.data),errors=businessErrors(merged);
        if(errors.length)throw new Error(errors.join('\n'));
        const summary=value.data.plan_versions.map(v=>`${v.name}：${v.exercises.length} 个动作`).join('\n');
        if(!confirm('确认导入以下计划？\n'+summary))return;
        data=merged;await save();draft='';render();return;
      }

      if (typeof v.name !== 'string' || !v.name.trim()) throw new Error('计划名称必填');
      const next = structuredClone(data);
      v.plan_id = v.plan_id || id();
      if (!next.plans.some(p => p.id === v.plan_id)) next.plans.push({
        id: v.plan_id,
        archived: false
      });
      v.id = id();
      v.created_at = new Date().toISOString();
      next.plan_versions.push(v);
      const errors = [...validateSchema(packageData('backup', next), schema), ...businessErrors(next)];
      if (errors.length) throw new Error(errors.join('\n'));
      if(!confirm(`确认保存计划 ${v.name}（${v.exercises.length} 个动作）？`))return;
      data = next;
      draft = '';
      await save();
      render();
    } else if (action === 'profile') {
      const p = JSON.parse($('#profile').value);
      if (!['lb', 'kg'].includes(p.weight_unit)) throw new Error('weight_unit 必须为 lb 或 kg');
      p.id = 'profile';
      data.profile = [p];
      await save();
      render();
    } else if (action === 'edit-ex') {
      $('#exercise-json').value = JSON.stringify(data.exercises.find(e => e.id === b.dataset.id), null, 2);
      $('#exercise-json').focus();
    } else if (action === 'archive-ex') {
      const e = data.exercises.find(e => e.id === b.dataset.id);
      e.archived = !e.archived;
      await save();
      render();
    } else if (action === 'save-ex') {
      const e = JSON.parse($('#exercise-json').value);
      e.id = e.id || id();
      const next = structuredClone(data),
        i = next.exercises.findIndex(x => x.id === e.id);
      if (i < 0) next.exercises.push(e);else next.exercises[i] = e;
      const errors = [...validateSchema(packageData('backup', next), schema), ...businessErrors(next)];
      if (errors.length) throw new Error(errors.join('\n'));
      data = next;
      await save();
      render();
    } else if (['check', 'import', 'restore'].includes(action)) {
      const value = parse();
      if (action === 'check') {
        $('#preview').textContent = Object.entries(value.data).map(([k, v]) => `${k}: ${v.length}`).join('\n');
        return;
      }
      if (action === 'restore') {
        if (value.type !== 'backup') throw new Error('恢复需要 backup 数据包');
        download(packageData('backup'));
        if (!confirm('已发起当前备份下载。确认文件保存后，是否替换全部数据？')) return;
        data = value.data;
      } else {
        const merged = mergeData(data, value.data);
        const errors = businessErrors(merged);
        if (errors.length) throw new Error(errors.join('\n'));
        if (!confirm('确认导入？')) return;
        data = merged;
      }
      await save();
      draft = '';
      render();
    } else if (['backup', 'analysis', 'copy-analysis', 'compact-analysis', 'copy-compact-analysis', 'plans-export'].includes(action)) {
      const isAnalysis=['analysis','copy-analysis','compact-analysis','copy-compact-analysis'].includes(action);
      const compact=['compact-analysis','copy-compact-analysis'].includes(action);
      let output;
      if (isAnalysis) {
        const from = $('#export-from').value,
          to = $('#export-to').value;
        output = analysisPackage(w => (!from || w.started_at.slice(0, 10) >= from) && (!to || w.started_at.slice(0, 10) <= to), compact);
      } else {
        const selected = structuredClone(data);
        if (action === 'plans-export') {
          selected.workouts = [];
          selected.profile = [];
          selected.settings = [];
        }
        output = packageData(action === 'backup' ? 'backup' : 'plan', selected);
      }
      if (action === 'copy-analysis' || action === 'copy-compact-analysis') {
        draft = JSON.stringify(output, null, 2);
        $('#json').value = draft;
        try {
          await navigator.clipboard.writeText(draft);
          status.textContent = '已复制分析数据';
        } catch {
          status.textContent = '请从文本框手动复制';
        }
      } else download(output);
      if (action === 'backup') {
        data.settings[0].last_backup_at = new Date().toISOString();
        await save();
        render();
      }
    }
  } catch (e) {
    error(e);
  }
});
window.addEventListener('hashchange', () => {
  const [page, recordId] = location.hash.slice(1).split('/');
  if (historyDraft && !(page === 'workout' && recordId === historyDraft.id)) {
    if (draftDirty() && !confirm(historyBase ? '这次训练有未保存的修改，离开将放弃这些修改。确认离开？' : '补录训练尚未保存，离开将放弃。确认离开？')) {
      keepScroll = true;
      location.hash = 'workout/' + historyDraft.id;
      return;
    }
    dropDraft();
  }
  render();
  restoreScroll();
});
// Manual restoration would otherwise lose the place on reload (including app updates).
window.addEventListener('pagehide', () => {
  try {
    sessionStorage.setItem('lifelog-scroll', JSON.stringify({key: currentScreen, y: window.scrollY}));
  } catch {}
});
view.addEventListener('toggle', event => {
  if (event.target.id === 'history-filter') historyFilterOpen = event.target.open;
}, true);
window.addEventListener('beforeunload', event => {
  if (draftDirty()) event.preventDefault();
});
$('#error').addEventListener('click', event => {
  if (!getSelection()?.toString()) event.currentTarget.textContent = '';
});
try {
  await acquireLock();
  schema = await fetch('./schemas/data.schema.json').then(r => {
    if (!r.ok) throw new Error('数据格式加载失败');
    return r.json();
  });
  db = await openDatabase();
  data = await readAll(db);
  lastCommitted = structuredClone(data);
  if (!data.profile.length && !data.exercises.length && !data.workouts.length && !data.plans.length) {
    data = seedData();
    await save();
  }
  if (!data.profile.length) data.profile = [{
    id: 'profile',
    weight_unit: 'lb'
  }];
  if (!data.settings.length) data.settings = [{
    id: 'settings',
    last_backup_at: null
  }];
  for (const entry of catalog) { const existing = data.exercises.find(e => e.id === entry.id); if (!existing) data.exercises.push(structuredClone(entry)); else for (const [key,value] of Object.entries(entry)) if (!Object.hasOwn(existing,key)) existing[key] = structuredClone(value); }
  await save();
  status.textContent = '已保存';
  restUi=mountRestTimer({getData:()=>data,persist:save,onError:error});
  render();
  // setupUpdates fills the version bar synchronously; restore the offset after that so the
  // content above does not shift the restored position.
  const updating = setupUpdates({beforeReload:async()=>{
    await queue;
    if(draftDirty()){
      if(!confirm('这次训练的历史修改尚未保存，更新将放弃这些修改。继续更新？'))throw new Error('已暂缓更新，请先保存或放弃历史修改');
      dropDraft();render();
    }
    if(active()&&!confirm('训练记录已保存。现在更新并恢复当前训练？'))throw new Error('已暂缓更新，可继续训练');
  },onError:error});
  try {
    const saved = JSON.parse(sessionStorage.getItem('lifelog-scroll') || 'null');
    sessionStorage.removeItem('lifelog-scroll');
    if (saved?.key === currentScreen) window.scrollTo(0, saved.y);
  } catch {}
  await updating;
} catch (e) {
  error(e);
}
async function acquireLock() {
  if (!navigator.locks) throw new Error('请使用 HTTPS 或 localhost 打开应用');
  await new Promise((resolve, reject) => navigator.locks.request('lifelog-editor', {
    ifAvailable: true
  }, lock => {
    if (!lock) {
      reject(new Error('另一个标签页正在编辑，请关闭后刷新'));
      return;
    }
    resolve();
    return new Promise(() => {});
  }).catch(reject));
}
function setRow(e, s, ei, si) {
  const type = e.snapshot.tracking_type;
  const inputs = ['weight_reps', 'bodyweight_reps'].includes(type) ? `${type === 'weight_reps' ? field(weightLabel(e.snapshot, s.weight_unit), 'weight', s.weight) : ''}${field(sideLabel(s, '次数'), 'reps', s.reps)}` : `${e.snapshot.record_weight ? field(weightLabel(e.snapshot, s.weight_unit),'weight',s.weight) : ''}${usesClock(e.snapshot) ? clockField(sideLabel(s, '时长') + ' mm:ss', 'duration_seconds', s.duration_seconds) : field(sideLabel(s, '时长') + ' s', 'duration_seconds', s.duration_seconds)}${type === 'distance_duration' ? field('距离 m', 'distance_meters', s.distance_meters) : ''}`;
  return `<fieldset class="set-row${s.completed ? ' is-done' : ''}" data-e="${ei}" data-s="${si}"><legend>${s.set_type === 'warmup' ? '热身' : si + 1} · ${s.completed ? '✓ 已完成' : '未完成'}</legend>${s.last ? `<small>${e.exercise_corrections?.length?'原动作历史参考':'上次'} ${esc(lastText(e, s.last))}</small>` : ''}<div class="set-values">${inputs}${button(s.completed ? '撤销' : '完成', 'done', `aria-label="${s.completed ? '取消完成' : '确认完成'}"`)}</div>${reserveKind(e.snapshot)==='rir'?`<div class="rir" role="group" aria-label="RIR">${[0, 1, 2, 3, 4, '5+', null].map(r => button(r ?? '未知', 'rir', `data-rir="${r ?? ''}" aria-pressed="${s.rir === r}"`)).join('')}</div>`:reserveKind(e.snapshot)==='tir'?`<div class="set-values">${field(sideLabel(s,'TIR（剩余秒数）'),'time_in_reserve_seconds',s.time_in_reserve_seconds??null)}</div>${s.rir!=null?`<small>旧 RIR ${esc(s.rir)}（未转换为秒） ${button('清除旧 RIR','clear-legacy-rir')}</small>`:''}`:''}<details><summary>更多设置</summary><label>组类型<select data-field="set_type"><option value="working" ${s.set_type === 'working' ? 'selected' : ''}>工作组</option><option value="warmup" ${s.set_type === 'warmup' ? 'selected' : ''}>热身组</option></select></label><label>重量单位<select data-field="weight_unit"><option ${s.weight_unit === 'lb' ? 'selected' : ''}>lb</option><option ${s.weight_unit === 'kg' ? 'selected' : ''}>kg</option></select></label>${e.snapshot.laterality !== 'bilateral' || s.side ? `<label>记录侧<select data-field="side">${[['', e.snapshot.laterality === 'bilateral' ? '双侧同时' : '左右同值'], ['left', '仅左侧'], ['right', '仅右侧']].map(([v, l]) => `<option value="${v}" ${s.side === v || !s.side && !v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}<label>组备注<input data-field="notes" value="${esc(s.notes)}"></label>${button('复制到下一组', 'copy-set')}${button('删除组', 'delete-set')}</details></fieldset>`;
}

function choosePrefill() {
  if(document.querySelector('#start-options'))return Promise.resolve(null);
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');dialog.id='start-options';dialog.setAttribute('aria-labelledby','start-options-title');
    dialog.innerHTML='<h2 id="start-options-title">本次训练如何预填？</h2><p>是否自动继承上次训练表现？</p><p>继承时优先使用兼容的已完成组，无匹配值时使用计划目标。单侧计数口径不明时不自动继承。RIR 仍需本次填写。</p><button data-choice="history">继承上次表现</button><button data-choice="plan">使用计划目标</button><button data-choice="cancel">取消</button>';
    let settled=false;
    const finish=choice=>{if(settled)return;settled=true;dialog.close();dialog.remove();resolve(choice);};
    dialog.addEventListener('click',event=>{const choice=event.target.closest('[data-choice]')?.dataset.choice;if(choice)finish(choice==='cancel'?null:choice);});
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish(null);});
    document.body.append(dialog);dialog.showModal();
  });
}

function libraryFilters(){
 const options=key=>filterOptions(data.exercises,key).map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('');
 return `<label>搜索动作（中英文）<input id="exercise-search" type="search" placeholder="中文、英文、别名，例如：划船 / cable row"></label><div class="picker-filters"><label>器械<select id="exercise-equipment"><option value="">全部器械</option>${options('equipment')}</select></label><label>肌群<select id="exercise-muscle"><option value="">全部肌群</option>${options('primary_muscles')}</select></label><label>状态<select id="exercise-status"><option value="active">使用中</option><option value="all">全部动作</option><option value="archived">已归档</option></select></label></div><p id="exercise-count" role="status"></p>`;
}
function filterLibrary(){
 const filter={query:$('#exercise-search').value,equipment:$('#exercise-equipment').value,muscle:$('#exercise-muscle').value,status:$('#exercise-status').value};
 let count=0;
 for(const row of document.querySelectorAll('#exercise-list > p')){
  const exercise=data.exercises.find(e=>e.id===row.dataset.exerciseId);row.hidden=!exercise||!matchesExercise(exercise,filter);if(!row.hidden)count++;
 }
 $('#exercise-count').textContent=`找到 ${count} 个动作`;
}
// Commit the history draft as one validated write; on failure the draft stays for correction.
async function saveHistoryDraft(version = null) {
  const record = historyDraft;
  if (!record) return;
  const date = v => typeof v === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
  if (!date(record.started_at) || !date(record.ended_at)) throw new Error('请输入带时区的有效起止时间，例如 2026-12-07T18:30:00-05:00');
  if (Date.parse(record.ended_at) < Date.parse(record.started_at) && record.source?.time_anomaly !== true) throw new Error('结束时间不得早于开始时间');
  const next = structuredClone(data),
    index = next.workouts.findIndex(w => w.id === record.id);
  const saved = structuredClone(record);
  if (version) {
    next.plan_versions.push(version);
    saved.plan_sync_version_id = version.id;
    saved.plan_sync_structure = originalStructure(version);
  }
  if (index < 0) next.workouts.push(saved);
  else next.workouts[index] = saved;
  const errors = [...validateSchema(packageData('backup', next), schema), ...businessErrors(next)];
  if (errors.length) throw new Error(errors.join('\n'));
  data = next;
  await save();
  historyDraft = structuredClone(saved);
  historyBase = JSON.stringify(saved);
  status.textContent = '已保存修改';
  render();
}

async function savePlanRevision(base,version){
  if(location.hash!=='#plans'||currentVersion(base.plan_id)?.id!==base.id)throw new Error('计划已有更新或已离开计划页，请重新打开');
  if(!version)return;
  const next=structuredClone(data);next.plan_versions.push(version);
  const errors=[...validateSchema(packageData('backup',next),schema),...businessErrors(next)];
  if(errors.length)throw new Error(errors.join('；'));
  data=next;await save();
}

async function reviewPlanUpdate(workout){
 const version=planVersionFromWorkout(data,workout);
 const base=data.plan_versions.find(v=>v.id===workout.plan_version_id),latest=currentVersion(base.plan_id);
 const summary=version.exercises.map((e,i)=>`${i+1}. ${exerciseLabel(data.exercises.find(x=>x.id===e.exercise_id))}：${e.target_sets} 个工作组、${e.warmup_sets||0} 个热身组`).join('\n');
 const warning=latest.id!==(workout.plan_sync_version_id||base.id)?'\n该计划已有更新版本，本次将另存为最新版本，既有版本继续保留。':'';
 const choice=await chooseAction({id:'plan-update-options',title:'确认更新训练计划',message:'按本次动作顺序和组数创建计划新版本，跳过的普通动作不进入新计划。仅本次替代的动作仍采用原计划动作及组数，不会成为默认动作。已有动作保留原目标；新动作不推测目标重量、次数或 RIR。当前训练仍关联原始版本。'+warning+'\n\n'+summary,choices:[{value:'save',label:'保存计划新版本'},{value:null,label:'返回训练'}]});
 if(!choice)return null;
 const next=structuredClone(data);next.plan_versions.push(version);
 const errors=[...validateSchema(packageData('backup',next),schema),...businessErrors(next)];if(errors.length)throw new Error(errors.join('\n'));
 return version;
}
async function discardWorkout(workout){
 if(!workout||workout.status!=='active')throw new Error('只能放弃进行中的训练');
 if(!confirm('放弃将永久删除本次训练的全部录入，不加入历史。已单独保存的计划版本会保留。确认放弃？'))return;
 data.workouts=data.workouts.filter(w=>w.id!==workout.id);await save();historyId=null;location.hash='home';
}

function restSettings(){
 const settings=data.settings[0];
 return `<details id="rest-settings"><summary>休息计时器设置</summary><label class="rest-check"><input id="rest-auto-setting" type="checkbox" ${settings.rest_auto_start!==false?'checked':''}>完成力量组（含热身）后自动计时</label><label>默认休息时长（秒）<input id="rest-default-seconds" type="number" min="1" max="86400" inputmode="numeric" value="${esc(settings.rest_default_seconds||DEFAULT_REST_SECONDS)}"></label><label class="rest-check"><input id="rest-sound-setting" type="checkbox" ${settings.rest_sound_enabled!==false?'checked':''}>到时播放提醒音</label><label class="rest-check"><input id="rest-awake-setting" type="checkbox" ${settings.rest_keep_awake!==false?'checked':''}>计时中保持屏幕常亮</label>${button('试播提醒音','test-rest-sound')}<p>计划 rest_seconds 优先；未指定时使用默认值。完成任一力量组（含热身）都会重新计时；设为 0 的动作以及有氧、活动度组只结束上一段休息，不新开计时。误点完成后撤销，会恢复仍在进行的上一段休息。暂停、调整与手动计时均不影响训练录入。</p><p>iPhone 首次使用请试播一次以启用声音；静音模式下可能听不到。计时中保持屏幕常亮，避免自动锁屏后网页被暂停。手动锁屏或切到其他应用时，iOS 会暂停网页，提醒音无法播放；回到应用后按真实时间显示休息结束。</p></details>`;
}
