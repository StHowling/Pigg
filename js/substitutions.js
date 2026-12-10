import {substitutionGroups} from './substitution-groups.js';
import {id,startWorkout} from './workout.js';
import {activityType,reserveKind} from './workout-review.js';

const isReps = e => ['weight_reps','bodyweight_reps'].includes(e.tracking_type);
const isTimed = e => ['duration','distance_duration'].includes(e.tracking_type);

export function alternativesFor(exercise, exercises) {
  const groups = substitutionGroups.filter(g => g.exercise_ids.includes(exercise.id));
  const result = new Map();
  for (const g of groups) for (const candidateId of g.exercise_ids) {
    if (candidateId === exercise.id || result.has(candidateId)) continue;
    const candidate = exercises.find(e=>e.id===candidateId&&!e.archived);
    if (!candidate || activityType(candidate)!==activityType(exercise)) continue;
    result.set(candidateId,{exercise:candidate,group:g.label});
  }
  // When equipment is occupied, different equipment is generally more useful.
  // Within a group keep curated order; same equipment is still a valid option.
  return [...result.values()].sort((a,b)=>Number(a.exercise.equipment===exercise.equipment)-Number(b.exercise.equipment===exercise.equipment));
}
export function canSubstitute(instance) {
  return !instance.skipped && instance.sets.some(s=>s.set_type==='working') && !instance.sets.some(s=>s.completed || s.side);
}
// Plan projection hides temporary substitutions from generic plan synchronization.
// Preserve the original slot's set layout, target and skip state; edits to the
// substitute's sets are session-specific, while reordering the slot still counts.
export function planProjection(instance) {
  const sub=instance.substitution;
  if(!sub || sub.scope!=='session')return instance;
  return {...instance,exercise_id:sub.plan_exercise_id,target:sub.plan_target,sets:sub.plan_sets,skipped:false,snapshot:sub.plan_snapshot};
}
// Translate intent, not load. No weight, notes from the old machine, or actual RIR.
export function substituteTarget(target, source, dest, counts) {
  const out={exercise_id:dest.id,target_sets:counts.target_sets,warmup_sets:counts.warmup_sets||0};
  if(target?.target_rir != null && reserveKind(source)==='rir' && reserveKind(dest)==='rir')out.target_rir=target.target_rir;
  if(target?.target_time_in_reserve_seconds != null && reserveKind(source)==='tir' && reserveKind(dest)==='tir' && source.laterality===dest.laterality)out.target_time_in_reserve_seconds=target.target_time_in_reserve_seconds;
  if(target?.rest_seconds != null)out.rest_seconds=target.rest_seconds;
  if(target?.weight_unit)out.weight_unit=target.weight_unit;
  if(isReps(source)&&isReps(dest)&&source.laterality===dest.laterality){
    if(target?.target_rep_range)out.target_rep_range=structuredClone(target.target_rep_range);
    if(target?.target_reps != null)out.target_reps=target.target_reps;
  }else if(isTimed(source)&&isTimed(dest)&&source.laterality===dest.laterality){
    if(target?.target_duration != null)out.target_duration=target.target_duration;
  }
  return out;
}
const countsFor = instance => ({target_sets:instance.sets.filter(s=>s.set_type==='working').length,warmup_sets:instance.sets.filter(s=>s.set_type==='warmup').length});
export function makeSubstitute(data,instance,dest,{now=new Date().toISOString(),scope='session'}={}) {
  if(!canSubstitute(instance))throw new Error('已完成组或分侧组不能整体替代；可先保留已完成记录，再添加其他动作');
  if(!alternativesFor(instance.snapshot,data.exercises).some(x=>x.exercise.id===dest.id))throw new Error('所选动作不在可用替代集合中');
  const projected=planProjection(instance);
  const target=substituteTarget(instance.target,instance.snapshot,dest,countsFor(instance));
  // Reuse normal prefill, using only the destination's own compatible history.
  const syntheticId='substitution-prefill';
  const synthetic={...data,plan_versions:[{id:syntheticId,name:'substitution',exercises:[target]}]};
  const replacement=startWorkout(synthetic,syntheticId,{inheritHistory:true}).exercises[0];
  replacement.substitution={
    scope,reason:'equipment_unavailable',
    plan_exercise_id:projected.exercise_id,
    plan_snapshot:structuredClone(projected.snapshot),
    plan_target:structuredClone(projected.target ?? null),
    plan_sets:projected.sets.map(s=>({set_type:s.set_type,side:s.side||null})),
    events:[...(instance.substitution?.events||[]),{from_exercise_id:instance.exercise_id,to_exercise_id:dest.id,selected_at:now,scope}]
  };
  return replacement;
}
// Permanent substitution is an independent edit of exactly one plan slot.
// Do not absorb unrelated session changes or overwrite a concurrently edited plan.
export function substitutionPlanSlot(data,workout,instance) {
  const base=data.plan_versions.find(v=>v.id===workout.plan_version_id);
  if(!base)return null;
  const expectedId=workout.plan_sync_version_id||base.id;
  const latest=data.plan_versions.filter(v=>v.plan_id===base.plan_id).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||a.id.localeCompare(b.id)).at(-1);
  if(!latest || latest.id!==expectedId)return null;
  const projected=planProjection(instance);
  const matches=latest.exercises.map((e,i)=>e.exercise_id===projected.exercise_id?i:-1).filter(i=>i>=0);
  if(matches.length!==1 || !projected.target || projected.target.exercise_id!==projected.exercise_id)return null;
  // A duplicate slot in the current session is ambiguous as well.
  if(workout.exercises.filter(e=>planProjection(e).exercise_id===projected.exercise_id).length!==1)return null;
  return {version:latest,index:matches[0]};
}
export function permanentSubstitutionVersion(data,workout,instance,dest) {
  const slot=substitutionPlanSlot(data,workout,instance);
  if(!slot)throw new Error('计划动作归属不明确或计划已有新版本，请在计划页单独修改');
  const projected=planProjection(instance),old=slot.version.exercises[slot.index];
  const target=substituteTarget(old,projected.snapshot,dest,old);
  if(Object.hasOwn(old,'order'))target.order=old.order;
  const version=structuredClone(slot.version);
  version.id=id();
  version.created_at=new Date(Math.max(Date.now(),Date.parse(slot.version.created_at)+1)).toISOString();
  version.exercises[slot.index]=target;
  return version;
}
