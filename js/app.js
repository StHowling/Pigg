import {mountRestTimer} from './rest-ui.js';
import {activityType, workoutCounts, pendingConfirmations, completionSequence, reassignHistoricalExercise, analysisMetadata, compactAnalysisData} from './workout-review.js';
import {timerAfterSetChange,restTimerIsLinked,validRestSeconds,DEFAULT_REST_SECONDS} from './rest-timer.js';
import {chooseAction} from './dialogs.js';
import {chooseExercise, matchesExercise, filterOptions, equipmentLabel, muscleLabel} from './exercises.js';
import {hasPlanChanges, shouldAskPlanUpdate, workoutStructure, originalStructure, planVersionFromWorkout} from './workout-plan.js';
import {alternativesFor,canSubstitute,makeSubstitute,substitutionPlanSlot,permanentSubstitutionVersion,planProjection} from './substitutions.js';
import {setupUpdates} from './updates.js';
import {catalog, exerciseLabel} from './catalog.js';
import { openDatabase, readAll, commitChanges } from './db.js';
import { validatePackage, mergeData } from './validation.js';
import { validateSchema } from './schema.js';
import { businessErrors } from './business.js';
import { seedData, id, startWorkout, makeInstance, makeSet, completionErrors } from './workout.js';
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
  historyId = null;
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
function render() {
  const libraryState = $('#exercise-library') ? {open:$('#exercise-library').open,query:$('#exercise-search')?.value||'',equipment:$('#exercise-equipment')?.value||'',muscle:$('#exercise-muscle')?.value||'',status:$('#exercise-status')?.value||'active'} : null;
  const [page = 'home', recordId] = location.hash.slice(1).split('/');
  if (page === 'workout' && recordId) historyId = recordId;
  $('#error').textContent = '';
  const tab = page === 'workout' ? (recordId ? 'history' : 'home') : ['', 'home', 'plans', 'history'].includes(page) ? page || 'home' : 'data';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (page === 'home' || page === '') {
    view.innerHTML = `<h1>开始训练</h1>${!data.settings[0]?.last_backup_at || Date.now() - Date.parse(data.settings[0].last_backup_at) > 7 * 86400000 ? '<p class="notice">建议导出完整备份，保护本机数据。<a href="#data">前往数据页</a></p>' : ''}${active() ? button('恢复 ' + esc(active().name), 'resume') : button('空白训练', 'start')}<div class="cards">${data.plan_versions.filter(v => !data.plans.find(p => p.id === v.plan_id)?.archived && currentVersion(v.plan_id) === v).map(v => button(esc(v.name), 'start', `data-id="${esc(v.id)}"`)).join('')}</div><h2>最近训练</h2>${historyList(data.workouts.filter(w => w.status === 'finished').sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).slice(0, 5))}`;
  } else if (page === 'plans') {
    view.innerHTML = `<h1>训练计划</h1><p>导入 JSON 或编辑后保存为新版本。数据包格式见 examples/training_plan.json。</p>${data.plans.map(p => {
      const v = currentVersion(p.id);
      return `<article><h2>${esc(v?.name || p.id)}</h2><p>${v?.exercises.length || 0} 个动作 · ${p.archived ? '已归档' : '使用中'}</p>${button('导出', 'export-plan', `data-id="${esc(p.id)}"`)}${button('编辑', 'edit-plan', `data-id="${esc(v?.id)}"`)}${button('复制', 'copy-plan', `data-id="${esc(v?.id)}"`)}${button('归档/恢复', 'archive', `data-id="${esc(p.id)}"`)}</article>`;
    }).join('')}<label>上传计划 JSON 文件<input id="plan-file" type="file" accept=".json,application/json"></label><p>支持单个计划对象或导出的完整计划数据包。选择文件后校验并保存。</p><label>计划版本 JSON<textarea id="plan-json" rows="12">${esc(draft)}</textarea></label>${button('校验并保存计划', 'save-plan')}<p>全新计划填写 name、exercises，每个动作包含 exercise_id 和 target_sets。</p>`;
  } else if (page === 'workout') {
    const w = historyId ? data.workouts.find(w => w.id === historyId) : active();
    if (!w) {
      location.hash = 'home';
      return;
    }
    view.innerHTML = `<h1>${esc(w.name)}</h1>${planUpdateNotice(w)}${w.prefill_mode?`<p>本次预填：${w.prefill_mode==='history_first'?'上次表现优先':'计划目标优先'}</p>`:''}<p>${esc(workoutSummary(w))}${w.ended_at ? ' · ' + Math.max(0, Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60000)) + ' 分钟' : ''}</p>${w.status === 'finished' ? `<label>开始时间（带时区）<input id="started-at" value="${esc(w.started_at)}"></label><label>结束时间（带时区）<input id="ended-at" value="${esc(w.ended_at)}"></label>${button('保存训练时间', 'save-times')}` : ''}<p>${esc(when(w.started_at))}${w.ended_at ? ' → ' + esc(when(w.ended_at)) : ''}</p>${completionTimeline(w)}${w.exercises.map((e, ei) => `<article${e.skipped ? ' class="is-skipped"' : ''}><h2>${esc(exerciseLabel(e.snapshot))} ${e.skipped ? '（已跳过）' : ''}</h2><p>${e.snapshot.laterality === 'unilateral' ? (e.sets.some(s => s.rep_count_mode === 'unknown') ? '单侧动作 · 历史计数口径未知' : '每侧记录') : e.snapshot.laterality === 'unknown' ? '原始侧别未知' : '双侧'} · ${esc(e.snapshot.tracking_type)} · ${esc(activityTypeLabel(e.snapshot))}</p>${e.substitution?`<p class="notice">器械替代 · ${e.substitution.scope==='session'?'仅本次训练':'已单独更新计划'} · 原动作 ${esc(exerciseLabel(e.substitution.plan_snapshot))}</p>`:''}${w.status==='active'&&canSubstitute(e)&&alternativesFor(e.snapshot,data.exercises).length?button('器械占用 · 推荐替代','suggest-ex',`data-e="${ei}"`):''}${e.target ? `<p>${e.target.exercise_id && e.target.exercise_id!==e.exercise_id?'原计划目标':'目标'}：${e.target.target_sets} 组 · RIR ${esc(e.target.target_rir ?? '未知')} · ${esc(JSON.stringify(e.target.target_rep_range ?? ''))}</p>` : ''}<div class="sets">${e.sets.map((s, si) => setRow(e, s, ei, si)).join('')}</div>${button('添加组', 'add-set', `data-e="${ei}"`)}${button('上移', 'move-ex', `data-e="${ei}"`)}${button('下移', 'move-ex-down', `data-e="${ei}"`)}${button('在此后添加动作', 'insert-ex', `data-e="${ei}"`)}${button('替换动作', 'replace-ex', `data-e="${ei}"`)}${w.status==='finished'?button('修正动作归属（保留组）','correct-ex',`data-e="${ei}"`):''}${button('跳过/恢复', 'skip', `data-e="${ei}"`)}${button('删除动作', 'delete-ex', `data-e="${ei}"`)}</article>`).join('')}${button('添加动作', 'add-ex')}<label>训练备注<textarea id="notes">${esc(w.notes)}</textarea></label>${w.status === 'active' ? button('结束训练', 'finish')+button('放弃本次录入','discard')+(hasPlanChanges(data,w)?button('按本次编排更新计划','sync-plan'):'') : button('返回历史', 'history')} `;
  } else if (page === 'history') {
    view.innerHTML = `<h1>训练历史</h1>${button('补录训练', 'backfill')}<div class="range"><label>开始日期<input id="from" type="date"></label><label>结束日期<input id="to" type="date"></label></div><label>计划<select id="filter-plan"><option value="">全部</option>${data.plans.map(p => `<option value="${esc(p.id)}">${esc(data.plan_versions.find(v => v.plan_id === p.id)?.name || p.id)}</option>`).join('')}</select></label><label>动作<select id="filter-ex"><option value="">全部</option>${data.exercises.map(e => `<option value="${esc(e.id)}">${esc(exerciseLabel(e))}</option>`).join('')}</select></label>${button('筛选', 'filter')}<div id="history-list">${historyList(data.workouts.filter(w => w.status === 'finished').sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)))}</div>`;
  } else {
    view.innerHTML = `<h1>数据</h1><h2>个人资料</h2><textarea id="profile" rows="5">${esc(JSON.stringify(data.profile[0], null, 2))}</textarea>${button('保存资料', 'profile')}${restSettings()}<details id="exercise-library"><summary>动作库（${data.exercises.length} 个动作）</summary>${libraryFilters()}<div id="exercise-list">${data.exercises.map(e => `<p data-exercise-id="${esc(e.id)}"><strong>${esc(exerciseLabel(e))}</strong><small>${esc(equipmentLabel(e))} · ${esc(muscleLabel(e))}</small> ${button('编辑', 'edit-ex', `data-id="${esc(e.id)}"`)}${button(e.archived ? '恢复' : '归档', 'archive-ex', `data-id="${esc(e.id)}"`)}</p>`).join('')}</div><textarea id="exercise-json" placeholder='{"name":"新动作","tracking_type":"weight_reps","laterality":"bilateral"}'></textarea>${button('保存动作', 'save-ex')}</details><h2>交换与备份</h2><p>最近发起备份：${esc(data.settings[0]?.last_backup_at ? when(data.settings[0].last_backup_at) : '尚未备份')}</p><div class="range"><label>开始日期<input id="export-from" type="date"></label><label>结束日期<input id="export-to" type="date"></label></div>${button('导出分析数据', 'analysis')}${button('导出精简分析数据', 'compact-analysis')}${button('导出全部计划', 'plans-export')}${button('完整备份', 'backup')}${button('复制分析 JSON', 'copy-analysis')}${button('复制精简分析 JSON', 'copy-compact-analysis')}<label>JSON 文件<input id="file" type="file" accept=".json,application/json"></label><textarea id="json" rows="10">${esc(draft)}</textarea>${button('校验并预览', 'check')}${button('合并导入', 'import')}${button('完整替换恢复', 'restore')}<pre id="preview"></pre>`;
  }
  if($('#exercise-library')){if(libraryState){$('#exercise-library').open=libraryState.open;$('#exercise-search').value=libraryState.query;$('#exercise-equipment').value=libraryState.equipment;$('#exercise-muscle').value=libraryState.muscle;$('#exercise-status').value=libraryState.status;}filterLibrary();}
  restUi?.render();
}
function field(label, key, value) {
  return `<label>${label}<input type="number" min="0" inputmode="decimal" data-field="${key}" value="${esc(value)}"></label>`;
}
function activityTypeLabel(snapshot) {
  return ({strength:'力量',cardio:'有氧',mobility:'活动度',other:'其他'})[activityType(snapshot)] || '其他';
}
function workoutSummary(w) {
  const counts=workoutCounts(w);
  const parts=[`已完成 ${counts.strength_work_sets} 个力量工作组`];
  if(counts.strength_warmup_sets)parts.push(`力量热身 ${counts.strength_warmup_sets} 组`);
  for(const [type,label] of [['cardio','有氧'],['mobility','活动度']]) {
    if(counts[type+'_sets'])parts.push(`${label} ${counts[type+'_sets']} 组${counts[type+'_duration_seconds']>0?' · '+Math.round(counts[type+'_duration_seconds']/60*10)/10+' 分钟':''}`);
  }
  if(counts.other_sets)parts.push(`其他 ${counts.other_sets} 组`);
  return parts.join(' · ');
}
function completionTimeline(w) {
  const {known,unknown}=completionSequence(w);
  if(!known.length&&!unknown.length)return '';
  return `<details class="completion-timeline"><summary>完成确认时间线（${known.length} 组有时间）</summary><p>以下按完成确认时间排序，不代表动作开始时间；下方动作列表仍是可编辑编排。相同时间无法判断先后。</p>${known.map(item=>{const e=w.exercises.find(x=>x.id===item.exercise_instance_id);return `<p>${esc(when(item.completed_at))} · ${esc(exerciseLabel(e.snapshot))} · 第 ${item.set_number} 组${item.set_type==='warmup'?'（热身）':''}</p>`;}).join('')}${unknown.length?`<p>${unknown.length} 个已完成组缺少时间戳，未推测顺序。</p>`:''}</details>`;
}
function historyList(list) {
  return list.map(w => `<article><h3>${esc(w.name)}</h3><p>${esc(when(w.started_at))} · ${esc(workoutSummary(w))}</p>${button('查看/修正', 'open-history', `data-id="${esc(w.id)}"`)}${button('删除', 'delete-workout', `data-id="${esc(w.id)}"`)}</article>`).join('') || '<p>暂无训练记录</p>';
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
function download(value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {
    type: 'application/json;charset=utf-8'
  }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `lifelog-${value.type}${value.analysis_metadata?.compact?'-compact':''}-${Date.now()}.json`;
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
    const w = historyId ? data.workouts.find(w => w.id === historyId) : active();
    if (target.id === 'notes') {
      w.notes = target.value;
      await save();
    }
    const fs = target.closest('fieldset');
    if (fs && target.dataset.field) {
      const set = w.exercises[+fs.dataset.e].sets[+fs.dataset.s];
      const key = target.dataset.field;
      if (['weight', 'reps', 'duration_seconds', 'distance_meters'].includes(key) && target.value !== '' && (!Number.isFinite(Number(target.value)) || Number(target.value) < 0 || key === 'reps' && !Number.isInteger(Number(target.value)))) throw new Error('请输入非负数字，次数必须为整数');
      set[key] = ['weight', 'reps', 'duration_seconds', 'distance_meters'].includes(key) ? target.value === '' ? null : Number(target.value) : target.value || null;
      if (set.completed && completionErrors(w.exercises[+fs.dataset.e], set).length) {
        set.completed = false;
        set.completed_at = null;
      }
      await save();
    }
  } catch (e) {
    error(e);
  }
});
view.addEventListener('change', async event => {
  if(['rest-auto-setting','rest-sound-setting','rest-default-seconds'].includes(event.target.id)){
    try{const target=event.target,settings=data.settings[0];
      if(target.id==='rest-default-seconds'){const value=Number(target.value);if(!validRestSeconds(value))throw new Error('默认休息须大于 0 且不超过 86400 秒');settings.rest_default_seconds=value;}
      else settings[target.id==='rest-auto-setting'?'rest_auto_start':'rest_sound_enabled']=target.checked;
      await save();restUi?.render();
    }catch(e){error(e);}return;
  }

  if(['exercise-equipment','exercise-muscle','exercise-status'].includes(event.target.id)){filterLibrary();return;}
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
      w = historyId ? data.workouts.find(w => w.id === historyId) : active(),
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
      const record = startWorkout(data);
      record.name = '补录训练';
      record.status = 'finished';
      record.ended_at = record.started_at;
      data.workouts.push(record);
      historyId = record.id;
      await save();
      location.hash = 'workout/' + record.id;
    } else if (action === 'save-times') {
      const start = $('#started-at').value,
        end = $('#ended-at').value;
      const date = v => /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
      if (!date(start) || !date(end) || Date.parse(end) < Date.parse(start)) throw new Error('请输入有效的带时区起止时间，结束不得早于开始');
      w.started_at = start;
      w.ended_at = end;
      await save();
      render();
    } else if (action === 'resume') {
      historyId = null;
      location.hash = 'workout';
    } else if (action === 'history') {
      historyId = null;
      location.hash = 'history';
    } else if (action === 'open-history') {
      historyId = b.dataset.id;
      location.hash = 'workout/' + historyId;
    } else if (action === 'rir') {
      set.rir = b.dataset.rir === '' ? null : b.dataset.rir === '5+' ? '5+' : Number(b.dataset.rir);
      await save();
      render();
    } else if (action === 'test-rest-sound') {
      await restUi?.testSound();
    } else if (action === 'done') {
      restUi?.prepareSound();
      if (!set.completed) {
        const errs = completionErrors(ex, set);
        if (errs.length) throw new Error(errs.join('；'));
      }
      set.completed = !set.completed;
      set.completed_at = set.completed ? new Date().toISOString() : null;
      data.settings[0].rest_timer=timerAfterSetChange(data.settings[0],w,ex,set);
      await save();
      render();
    } else if (action === 'add-set') {
      ex.sets.push({
        ...makeSet(ex.sets.length),
        weight_unit: data.profile[0]?.weight_unit || 'lb',
        rep_count_mode: ex.snapshot.laterality === 'unilateral' ? 'per_side' : 'total'
      });
      await save();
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
      await save();
      render();
    } else if (action === 'delete-set') {
      ex.sets.splice(si, 1);
      ex.sets.forEach((s, i) => s.set_index = i);
      await save();
      render();
    } else if (action === 'delete-ex') {
      if (confirm('删除当前训练中的动作及其组？')) {
        w.exercises.splice(ei, 1);
        await save();
        render();
      }
    } else if (action === 'move-ex') {
      if (ei > 0) [w.exercises[ei - 1], w.exercises[ei]] = [w.exercises[ei], w.exercises[ei - 1]];
      await save();
      render();
    } else if (action === 'skip') {
      ex.skipped = !ex.skipped;
      await save();
      render();
    } else if (action === 'move-ex-down') {
      if(ei<w.exercises.length-1)[w.exercises[ei],w.exercises[ei+1]]=[w.exercises[ei+1],w.exercises[ei]];
      await save();render();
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
      await save();render();
    } else if (action === 'correct-ex') {
      if(w.status!=='finished')throw new Error('只能在历史训练中修正动作归属');
      const choice=await chooseExercise(data.exercises,w.exercises,{position:ei,replace:true});
      if(!choice||choice.exerciseId===ex.exercise_id)return;
      const exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
      if(!exercise)throw new Error('所选动作不存在或已归档');
      const corrected=reassignHistoricalExercise(ex,exercise);
      if(!confirm('将本次实际动作修正为 '+exerciseLabel(exercise)+'？重量、次数、RIR、时间戳、原计划及历史参考均保留。'))return;
      w.exercises[ei]=corrected;
      await save();render();
    } else if (['add-ex','insert-ex','replace-ex'].includes(action)) {
      const unfinished=w.exercises.findIndex(e=>!e.skipped&&e.sets.some(s=>!s.completed));
      const position=action==='insert-ex'?ei+1:unfinished>=0?unfinished+1:w.exercises.length;
      const choice=await chooseExercise(data.exercises,w.exercises,{position,replace:action==='replace-ex'});
      if(!choice)return;
      const exercise=data.exercises.find(e=>e.id===choice.exerciseId&&!e.archived);
      if(!exercise)throw new Error('所选动作不存在或已归档');
      if(action==='replace-ex'&&ex.sets.some(s=>s.completed||s.weight!==null||s.reps!==null||s.duration_seconds!==null||s.distance_meters!==null)&&!confirm('替换会清除当前动作已有的组录入，是否继续？'))return;
      const instance=makeInstance(exercise,action==='replace-ex'?Math.max(1,ex.sets.filter(s=>s.set_type==='working').length):1,data.profile[0]?.weight_unit||'lb');
      if(action==='replace-ex')w.exercises.splice(ei,1,instance);else w.exercises.splice(choice.position,0,instance);
      await save();render();
    } else if (action === 'dismiss-plan-update') {
      w.plan_update_dismissed_structure=workoutStructure(w);await save();render();
    } else if (action === 'sync-plan') {
      const version=await reviewPlanUpdate(w);if(!version)return;
      data.plan_versions.push(version);w.plan_sync_structure=workoutStructure(w);w.plan_sync_version_id=version.id;
      await save();render();
    } else if (action === 'finish') {
      const pending=pendingConfirmations(w);
      const choices=pending.length?[{value:null,label:'继续训练'}]:[];
      choices.push({value:'save',label:'保存并结束训练'});
      if(hasPlanChanges(data,w))choices.push({value:'save-plan',label:'保存训练并更新计划'});
      choices.push({value:'discard',label:'放弃本次录入',danger:true});
      if(!pending.length)choices.push({value:null,label:'继续训练'});
      const choice=await chooseAction({id:'finish-options',title:'结束训练',message:`${workoutSummary(w)}。未完成组保留草稿，但不计入实际结果。${pending.length?'\n\n发现 '+pending.length+' 个疑似漏确认组（也可能只是预填值），请检查：\n'+pending.map(s=>s.name+' · 第 '+s.set_number+' 组'+(s.set_type==='warmup'?'（热身）':'')+(s.has_rir?' · RIR '+s.rir:'')).join('\n')+'\n可返回逐组确认，或明确保存未完成草稿。':''}${shouldAskPlanUpdate(data,w)?'\n动作编排已变更，是否同时更新计划？':''}`,choices});
      if(!choice)return;
      if(choice==='discard'){await discardWorkout(w);return;}
      let version=null;
      if(choice==='save-plan'){version=await reviewPlanUpdate(w);if(!version)return;}
      if(version){data.plan_versions.push(version);w.plan_sync_structure=workoutStructure(w);w.plan_sync_version_id=version.id;}
      w.status='finished';w.ended_at=new Date().toISOString();await save();historyId=null;location.hash='history';
    } else if (action === 'discard') {
      await discardWorkout(w);
    } else if (action === 'delete-workout') {
      if (confirm('永久删除这次训练？')) {
        data.workouts = data.workouts.filter(w => w.id !== b.dataset.id);
        await save();
        render();
      }
    } else if (action === 'filter') {
      const from = $('#from').value,
        to = $('#to').value,
        exercise = $('#filter-ex').value,
        plan = $('#filter-plan').value;
      $('#history-list').innerHTML = historyList(data.workouts.filter(w => w.status === 'finished' && (!from || w.started_at.slice(0, 10) >= from) && (!to || w.started_at.slice(0, 10) <= to) && (!exercise || w.exercises.some(e => e.exercise_id === exercise)) && (!plan || data.plan_versions.find(v => v.id === w.plan_version_id)?.plan_id === plan)).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)));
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
    } else if (action === 'edit-plan') {
      draft = JSON.stringify(data.plan_versions.find(v => v.id === b.dataset.id), null, 2);
      render();
    } else if (action === 'copy-plan') {
      const v = structuredClone(data.plan_versions.find(v => v.id === b.dataset.id));
      delete v.id;
      delete v.plan_id;
      v.name += ' 副本';
      draft = JSON.stringify(v, null, 2);
      render();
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
      let selected = structuredClone(data);
      const isAnalysis=['analysis','copy-analysis','compact-analysis','copy-compact-analysis'].includes(action);
      const compact=['compact-analysis','copy-compact-analysis'].includes(action);
      if (isAnalysis) {
        const from = $('#export-from').value,
          to = $('#export-to').value;
        selected.workouts = selected.workouts.filter(w => w.status === 'finished' && (!from || w.started_at.slice(0, 10) >= from) && (!to || w.started_at.slice(0, 10) <= to));
        selected.settings = [];
        const versionIds = new Set(selected.workouts.flatMap(w => [w.plan_version_id,w.plan_sync_version_id]).filter(Boolean));
        selected.plan_versions = selected.plan_versions.filter(v => versionIds.has(v.id));
        const planIds = new Set(selected.plan_versions.map(v => v.plan_id));
        selected.plans = selected.plans.filter(p => planIds.has(p.id));
        const exerciseIds = new Set([...selected.workouts.flatMap(w => w.exercises.flatMap(e => [e.exercise_id,e.substitution?.plan_exercise_id,...(e.substitution?.events||[]).flatMap(x=>[x.from_exercise_id,x.to_exercise_id])].filter(Boolean))), ...selected.plan_versions.flatMap(v => v.exercises.map(e => e.exercise_id))]);
        selected.exercises = selected.exercises.filter(e => exerciseIds.has(e.id));
      }
      if (action === 'plans-export') {
        selected.workouts = [];
        selected.profile = [];
        selected.settings = [];
      }
      const output = packageData(action === 'backup' ? 'backup' : isAnalysis ? 'analysis' : 'plan', compact ? compactAnalysisData(selected) : selected);
      if(isAnalysis)output.analysis_metadata=analysisMetadata(output.data.workouts,compact);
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
window.addEventListener('hashchange', render);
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
  await setupUpdates({beforeReload:async()=>{await queue;if(active()&&!confirm('训练记录已保存。现在更新并恢复当前训练？'))throw new Error('已暂缓更新，可继续训练');},onError:error});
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
  const inputs = ['weight_reps', 'bodyweight_reps'].includes(type) ? `${type === 'weight_reps' ? field('重量 ' + s.weight_unit, 'weight', s.weight) : ''}${field(s.rep_count_mode === 'unknown' ? '次数（原始）' : e.snapshot.laterality === 'unilateral' ? '次数/侧' : '次数', 'reps', s.reps)}` : `${e.snapshot.record_weight ? field('每侧重量 '+s.weight_unit,'weight',s.weight) : ''}${field('时长 s', 'duration_seconds', s.duration_seconds)}${type === 'distance_duration' ? field('距离 m', 'distance_meters', s.distance_meters) : ''}`;
  return `<fieldset class="set-row${s.completed ? ' is-done' : ''}" data-e="${ei}" data-s="${si}"><legend>${s.set_type === 'warmup' ? '热身' : si + 1} · ${s.completed ? '✓ 已完成' : '未完成'}</legend>${s.last ? `<small>${e.exercise_corrections?.length?'原动作历史参考':'上次'} ${esc(s.last.weight ?? '—')} ${esc(s.last.weight_unit)} × ${esc(s.last.reps ?? '—')} · RIR ${esc(s.last.rir ?? '未知')}</small>` : ''}<div class="set-values">${inputs}${button(s.completed ? '撤销' : '完成', 'done', `aria-label="${s.completed ? '取消完成' : '确认完成'}"`)}</div>${activityType(e.snapshot)==='strength'?`<div class="rir" role="group" aria-label="RIR">${[0, 1, 2, 3, 4, '5+', null].map(r => button(r ?? '未知', 'rir', `data-rir="${r ?? ''}" aria-pressed="${s.rir === r}"`)).join('')}</div>`:''}<details><summary>更多设置</summary><label>组类型<select data-field="set_type"><option value="working" ${s.set_type === 'working' ? 'selected' : ''}>工作组</option><option value="warmup" ${s.set_type === 'warmup' ? 'selected' : ''}>热身组</option></select></label><label>重量单位<select data-field="weight_unit"><option ${s.weight_unit === 'lb' ? 'selected' : ''}>lb</option><option ${s.weight_unit === 'kg' ? 'selected' : ''}>kg</option></select></label><label>侧别<select data-field="side">${[['', '双侧/两侧同值'], ['left', '左侧'], ['right', '右侧']].map(([v, l]) => `<option value="${v}" ${s.side === v || !s.side && !v ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>组备注<input data-field="notes" value="${esc(s.notes)}"></label>${button('复制到下一组', 'copy-set')}${button('删除组', 'delete-set')}</details></fieldset>`;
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
function planUpdateNotice(workout){
 if(workout.status!=='active'||!shouldAskPlanUpdate(data,workout))return '';
 return `<aside class="notice plan-update" aria-label="训练计划更新"><p>本次动作编排已变更，是否更新训练计划？</p>${button('更新计划','sync-plan')}${button('仅本次训练','dismiss-plan-update')}</aside>`;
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
 return `<details id="rest-settings"><summary>休息计时器设置</summary><label class="rest-check"><input id="rest-auto-setting" type="checkbox" ${settings.rest_auto_start!==false?'checked':''}>完成力量工作组后自动计时</label><label>默认休息时长（秒）<input id="rest-default-seconds" type="number" min="1" max="86400" inputmode="numeric" value="${esc(settings.rest_default_seconds||DEFAULT_REST_SECONDS)}"></label><label class="rest-check"><input id="rest-sound-setting" type="checkbox" ${settings.rest_sound_enabled!==false?'checked':''}>到时播放提醒音</label>${button('试播提醒音','test-rest-sound')}<p>计划 rest_seconds 优先；未指定时使用默认值。设为 0 的计划动作不自动计时，热身组、有氧和活动度组也不自动启动。暂停、调整与手动计时均不影响训练录入。</p><p>iPhone 首次使用可试播以启用声音。锁屏及后台提醒取决于系统；回到页面后按真实时间校准。</p></details>`;
}
