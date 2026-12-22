import {workoutTime} from './workout-time.js';
import { catalog } from './catalog.js';
import { completionErrors } from './workout.js';

// Snapshot metadata takes precedence. The stable catalog ID supplies a classification
// for older snapshots that predate activity_type. Timed strength work is not cardio.
export function activityType(snapshot) {
  return snapshot.activity_type || catalog.find(e => e.id === snapshot.id)?.activity_type || 'strength';
}
// Reserve units follow the measurement, not whether an exercise uses weights.
export function reserveKind(snapshot) {
  if(activityType(snapshot)!=='strength')return null;
  return ['duration','distance_duration'].includes(snapshot.tracking_type)?'tir':'rir';
}
export function workoutCounts(workout) {
  const result = {strength_work_sets:0,strength_warmup_sets:0,cardio_sets:0,cardio_duration_seconds:0,mobility_sets:0,mobility_duration_seconds:0,other_sets:0};
  for (const e of workout.exercises) for (const s of e.sets) {
    if (!s.completed) continue;
    const type = activityType(e.snapshot);
    if (type === 'strength') result[s.set_type === 'warmup' ? 'strength_warmup_sets' : 'strength_work_sets']++;
    else if (type === 'cardio' || type === 'mobility') {
      result[type+'_sets']++;
      if (Number.isFinite(s.duration_seconds) && s.duration_seconds > 0) result[type+'_duration_seconds'] += s.duration_seconds;
    } else result.other_sets++;
  }
  return result;
}
// A valid draft can be a forgotten confirmation OR an untouched plan/history prefill.
// Return candidates only; never promote a draft or fabricate a completion time.
export function pendingConfirmations(workout) {
  return workout.exercises.flatMap(e => e.skipped ? [] : e.sets.flatMap((s,i) =>
    !s.completed && completionErrors(e,s).length === 0
      ? [{exercise_instance_id:e.id,exercise_id:e.exercise_id,name:e.snapshot.name_zh || e.snapshot.name,set_id:s.id,set_number:i+1,set_type:s.set_type,rir:reserveKind(e.snapshot)==='rir'?s.rir:null,has_rir:reserveKind(e.snapshot)==='rir'&&s.rir!=null,time_in_reserve_seconds:reserveKind(e.snapshot)==='tir'?s.time_in_reserve_seconds??null:null}]
      : []));
}
// Completion timestamps are confirmation times, not observed exercise start times.
// Do not mutate plan or list order, guess missing times, or imply ordering of ties.
export function completionSequence(workout) {
  const known=[], unknown=[];
  for (const e of workout.exercises) for (const s of e.sets) {
    if (!s.completed) continue;
    const item={exercise_instance_id:e.id,exercise_id:e.exercise_id,set_id:s.id,set_number:s.set_index+1,set_type:s.set_type,completed_at:s.completed_at ?? null};
    if (s.completed_at != null && Number.isFinite(Date.parse(s.completed_at))) known.push(item);
    else unknown.push(item);
  }
  known.sort((a,b)=>Date.parse(a.completed_at)-Date.parse(b.completed_at));
  return {known,unknown};
}
// An explicit history correction keeps all actual set observations and plan provenance.
export function reassignHistoricalExercise(instance, exercise, now = new Date().toISOString()) {
  if (instance.exercise_id === exercise.id) return instance;
  if (instance.snapshot.tracking_type !== exercise.tracking_type ||
      instance.snapshot.laterality !== exercise.laterality ||
      !!instance.snapshot.record_weight !== !!exercise.record_weight ||
      activityType(instance.snapshot) !== activityType(exercise)) {
    throw new Error('记录类型、侧别、负重字段或活动分类不同，不能直接保留组数据修正动作');
  }
  const previous = {exercise_id:instance.exercise_id,snapshot:structuredClone(instance.snapshot),corrected_at:now};
  return {...instance,exercise_id:exercise.id,snapshot:structuredClone(exercise),exercise_corrections:[...(instance.exercise_corrections || []),previous]};
}
// Analysis annotations live outside data so that the full export remains merge-compatible.
// Compact copies omit duplicated historical reference payloads, never current observations.
export function analysisMetadata(workouts, compact = false) {
  return {compact, completion_time_semantics:'confirmation_time_not_execution_start',exercise_array_semantics:'editable_list_order',workouts:workouts.map(w=>({workout_id:w.id,timing:workoutTime(w),counts:workoutCounts(w),completion_sequence:completionSequence(w)}))};
}
export function compactAnalysisData(data) {
  const copy=structuredClone(data);
  for(const w of copy.workouts) for(const e of w.exercises) for(const s of e.sets) {
    if(!s.last || typeof s.last !== 'object') continue;
    // Keep immediate prior values, not recursively embedded older references.
    delete s.last.last;
    if(s.last.source && typeof s.last.source==='object') {
      const raw=s.last.source.raw;
      if(raw && typeof raw==='object') {
        const context={};
        for(const k of ['title','start_time','end_time','exercise_title']) if(Object.hasOwn(raw,k)) context[k]=raw[k];
        if(Object.keys(context).length) s.last.source.workout_context_raw=context;
      }
      delete s.last.source.raw;
    }
  }
  return copy;
}
