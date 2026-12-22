import {validPauses} from './workout-time.js';
import {restTimerIsLinked} from './rest-timer.js';
import { collections } from './validation.js';
import {reserveKind} from './workout-review.js';
export function businessErrors(data) {
  const errors = [];
  const check = (condition, path, message) => {
    if (!condition) errors.push(`${path}: ${message}`);
  };
  const exercises = new Set(data.exercises.map(e => e.id)),
    plans = new Set(data.plans.map(p => p.id)),
    versions = new Set(data.plan_versions.map(v => v.id));
  const date = v => typeof v === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
  data.exercises.forEach((e, i) => {
    check(typeof e.name === 'string' && e.name.trim(), `exercises[${i}].name`, '必填');
    check(['weight_reps', 'bodyweight_reps', 'duration', 'distance_duration'].includes(e.tracking_type), `exercises[${i}].tracking_type`, '无效类型');
    check(['bilateral', 'unilateral', 'unknown'].includes(e.laterality), `exercises[${i}].laterality`, '无效侧别');
  });
  data.plan_versions.forEach((v, i) => {
    check(date(v.created_at), `plan_versions[${i}].created_at`, '需要带时区的版本创建时间');
    check(plans.has(v.plan_id), `plan_versions[${i}].plan_id`, '引用不存在');
    check(Array.isArray(v.exercises), `plan_versions[${i}].exercises`, '必须为数组');
    for (const [j, e] of (v.exercises || []).entries()) {
      check(exercises.has(e.exercise_id), `plan_versions[${i}].exercises[${j}]`, '动作引用不存在');
      const exercise=data.exercises.find(x=>x.id===e.exercise_id);
      check(e.target_time_in_reserve_seconds==null || exercise && reserveKind(exercise)==='tir' && Number.isInteger(e.target_time_in_reserve_seconds) && e.target_time_in_reserve_seconds>=0, `plan_versions[${i}].exercises[${j}].target_time_in_reserve_seconds`, '仅计时力量动作可使用非负整数秒 TIR');
      check(e.target_weight == null || ['lb', 'kg'].includes(e.weight_unit), `plan_versions[${i}].exercises[${j}].weight_unit`, '目标重量必须包含单位');
      check(!e.target_rep_range || e.target_rep_range[0] <= e.target_rep_range[1], `plan_versions[${i}].exercises[${j}].target_rep_range`, '次数下限不得高于上限');
      check(Number.isInteger(e.target_sets) && e.target_sets > 0, `plan_versions[${i}].exercises[${j}].target_sets`, '必须为正整数');
    }
  });
  data.workouts.forEach((w, i) => {
    const p = `workouts[${i}]`;
    check(validPauses(w),p+'.pause_intervals','暂停须按时间排列、不重叠且位于训练内，仅进行中训练的最后一次可未结束');
    check(!w.plan_version_id || versions.has(w.plan_version_id), p + '.plan_version_id', '引用不存在');
    check(!w.plan_sync_version_id || versions.has(w.plan_sync_version_id), p + '.plan_sync_version_id', '计划更新版本引用不存在');
    check(date(w.started_at), p + '.started_at', '需要带时区的时间');
    check(['active', 'finished'].includes(w.status), p + '.status', '无效状态');
    check(w.status !== 'finished' || date(w.ended_at) && (Date.parse(w.ended_at) >= Date.parse(w.started_at) || w.source?.time_anomaly === true), p + '.ended_at', '结束时间必填且不得早于开始');
    check(Array.isArray(w.exercises), p + '.exercises', '必须为数组');
    for (const [j, e] of (w.exercises || []).entries()) {
      check(exercises.has(e.exercise_id), `${p}.exercises[${j}]`, '动作引用不存在');
      check(e.snapshot && typeof e.snapshot.name === 'string', `${p}.exercises[${j}].snapshot`, '动作快照必填');
      check(Array.isArray(e.sets), `${p}.exercises[${j}].sets`, '必须为数组');
      for (const [k, s] of (e.sets || []).entries()) {
        const q = `${p}.exercises[${j}].sets[${k}]`;
        check(typeof s.id === 'string' && s.id.length > 0, q + '.id', '必填');
        check([null, 0, 1, 2, 3, 4, '5+'].includes(s.rir), q + '.rir', '无效 RIR');
        check(s.time_in_reserve_seconds==null || e.snapshot && reserveKind(e.snapshot)==='tir' && Number.isInteger(s.time_in_reserve_seconds) && s.time_in_reserve_seconds>=0, q + '.time_in_reserve_seconds', '仅计时力量动作可使用非负整数秒 TIR');
        check(['warmup', 'working'].includes(s.set_type), q + '.set_type', '无效组类型');
        check(typeof s.completed === 'boolean', q + '.completed', '必须为布尔值');
        check(s.completed ? date(s.completed_at) || s.completed_at === null && s.source?.completion_time_unknown === true : s.completed_at === null, q + '.completed_at', '完成标记和时间不一致');
        for (const key of ['weight', 'reps', 'duration_seconds', 'distance_meters']) check(s[key] === null || typeof s[key] === 'number' && Number.isFinite(s[key]) && s[key] >= 0, q + '.' + key, '必须为空或非负数字');
        check(s.reps === null || Number.isInteger(s.reps), q + '.reps', '必须为整数');
        check(['lb', 'kg'].includes(s.weight_unit), q + '.weight_unit', '单位必填');
        check(['total', 'per_side', 'unknown'].includes(s.rep_count_mode), q + '.rep_count_mode', '计数规则必填');
      }
    }
  });
  const nestedIds = new Set();
  for (const w of data.workouts) for (const e of w.exercises || []) {
    check(!nestedIds.has(e.id), 'instance.id', '重复 ID');
    nestedIds.add(e.id);
    for (const set of e.sets || []) {
      check(!nestedIds.has(set.id), 'set.id', '重复 ID');
      nestedIds.add(set.id);
    }
  }
  const timer=data.settings[0]?.rest_timer;
  if(timer){
    check(restTimerIsLinked(timer,data),'settings.rest_timer','计时器必须关联活动训练及已完成的力量组');
    check(timer.status==='running'?date(timer.end_at)&&timer.remaining_ms===null:timer.end_at===null&&Number.isFinite(timer.remaining_ms),'settings.rest_timer','运行时间与暂停状态不一致');
    check(timer.status!=='finished'||timer.remaining_ms===0,'settings.rest_timer.remaining_ms','已结束计时器剩余时长须为 0');
    check(timer.notified_at===null||date(timer.notified_at),'settings.rest_timer.notified_at','提醒时间格式错误');
    check(timer.status==='finished'||timer.notified_at===null,'settings.rest_timer.notified_at','未结束计时器不能标记已提醒');
  }
  check(data.profile.length <= 1, 'profile', '最多一个用户资料');
  check(data.settings.length <= 1, 'settings', '最多一个设置对象');
  check(data.workouts.filter(w => w.status === 'active').length <= 1, 'workouts', '只能有一场未结束训练');
  return errors;
}
