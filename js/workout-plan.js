import { id } from './workout.js';
import {planProjection} from './substitutions.js';
function setCount(instance, type) {
  const sets = instance.sets.filter(s => s.set_type === type);
  if (!sets.some(s => s.side)) return sets.length;
  if (sets.some(s => !s.side)) throw new Error(`${instance.snapshot.name}: 共用与分侧记录混合，请在计划页明确组数`);
  const left = sets.filter(s => s.side === 'left').length,
    right = sets.filter(s => s.side === 'right').length;
  if (left !== right) throw new Error(`${instance.snapshot.name}: 左右侧组数不同，请在计划页明确目标组数`);
  return left;
}
export function workoutStructure(workout) {
  return JSON.stringify(workout.exercises.map(planProjection).filter(e => !e.skipped).map(e => ({
    exercise_id: e.exercise_id,
    sets: e.sets.map(s => ({
      type: s.set_type,
      side: s.side || null
    }))
  })));
}
export function originalStructure(version) {
  return JSON.stringify(version.exercises.map(e => ({
    exercise_id: e.exercise_id,
    sets: [...Array.from({
      length: e.warmup_sets || 0
    }, () => ({
      type: 'warmup',
      side: null
    })), ...Array.from({
      length: e.target_sets
    }, () => ({
      type: 'working',
      side: null
    }))]
  })));
}
export function hasPlanChanges(data, workout) {
  const base = data.plan_versions.find(v => v.id === workout.plan_version_id);
  if (!base) return false;
  return workoutStructure(workout) !== (workout.plan_sync_structure || originalStructure(base));
}
export function shouldAskPlanUpdate(data, workout) {
  return hasPlanChanges(data, workout) && workout.plan_update_dismissed_structure !== workoutStructure(workout);
}
export function planVersionFromWorkout(data, workout) {
  const base = data.plan_versions.find(v => v.id === workout.plan_version_id);
  if (!base) throw new Error('当前训练没有关联计划');
  const exercises = workout.exercises.map(planProjection).filter(e => !e.skipped).map((instance, index) => {
    const target_sets = setCount(instance, 'working'),
      warmup_sets = setCount(instance, 'warmup');
    if (!target_sets) throw new Error(`${instance.snapshot.name}: 没有工作组，请先调整组数或在计划页编辑`);
    return {
      ...structuredClone(instance.target || {}),
      exercise_id: instance.exercise_id,
      order: index,
      target_sets,
      warmup_sets
    };
  });
  if (!exercises.length) throw new Error('不能把空的动作编排保存为计划');
  const latest = data.plan_versions.filter(v => v.plan_id === base.plan_id).reduce((time, v) => Math.max(time, Date.parse(v.created_at) || 0), 0);
  return {
    ...structuredClone(base),
    id: id(),
    created_at: new Date(Math.max(Date.now(), latest + 1)).toISOString(),
    exercises
  };
}

// Only propagate unambiguous corrections. A historical workout can have a
// different order, set counts and temporary substitutions from today's plan.
export function historyCorrections(workout, latest) {
  if (!latest) return [];
  const changes = [];
  for (const instance of workout.exercises) {
    const prior = instance.exercise_corrections;
    if (!prior?.length || instance.substitution?.scope === 'session') continue;
    const to = instance.exercise_id;
    const matches = latest.exercises.filter(t => prior.some(p => p.exercise_id === t.exercise_id));
    if (matches.length !== 1 || latest.exercises.some(t => t.exercise_id === to)) continue;
    const from = matches[0].exercise_id;
    if (workout.exercises.some(e => e !== instance && (e.exercise_id === from || e.exercise_id === to ||
        e.exercise_corrections?.some(p => p.exercise_id === from)))) continue;
    changes.push({from, to});
  }
  return changes;
}

export function correctedPlanVersion(latest, changes) {
  const version = structuredClone(latest);
  version.id = id();
  version.created_at = new Date(Math.max(Date.now(), Date.parse(latest.created_at) + 1)).toISOString();
  for (const {from, to} of changes) {
    const target = version.exercises.find(t => t.exercise_id === from);
    target.exercise_id = to;
    // A different machine may have a different load convention.
    delete target.target_weight;
  }
  return version;
}
