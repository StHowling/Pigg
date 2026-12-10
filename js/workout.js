import {catalog} from './catalog.js';
export const id = () => crypto.randomUUID();
export const emptyData = () => Object.fromEntries(['profile', 'exercises', 'plans', 'plan_versions', 'workouts', 'settings'].map(k => [k, []]));
export function seedData() {
  const data = emptyData();
  data.profile = [{
    id: 'profile',
    weight_unit: 'lb',
    goals: '',
    notes: ''
  }];
  data.exercises = structuredClone(catalog);
  data.settings = [{
    id: 'settings',
    weight_unit: 'lb',
    last_backup_at: null,
    rest_auto_start: true,
    rest_default_seconds: 90,
    rest_sound_enabled: true,
    rest_keep_awake: true,
    rest_timer: null
  }];
  return data;
}
export function makeSet(index, type = 'working') {
  return {
    id: id(),
    set_index: index,
    set_type: type,
    weight: null,
    weight_unit: 'lb',
    reps: null,
    rep_count_mode: 'total',
    rir: null,
    time_in_reserve_seconds: null,
    duration_seconds: null,
    distance_meters: null,
    side: null,
    completed: false,
    completed_at: null,
    notes: null
  };
}
export function startWorkout(data, versionId = null, {inheritHistory = false} = {}) {
  const version = data.plan_versions.find(v => v.id === versionId);
  const workout = {
    id: id(),
    name: version?.name || '空白训练',
    plan_version_id: versionId,
    prefill_mode: inheritHistory ? 'history_first' : 'plan_first',
    started_at: new Date().toISOString(),
    ended_at: null,
    status: 'active',
    notes: '',
    exercises: []
  };
  for (const planned of version?.exercises || []) {
    const ex = data.exercises.find(e => e.id === planned.exercise_id);
    const instance = makeInstance(ex, planned.target_sets, planned.weight_unit || data.profile[0]?.weight_unit || 'lb');
    if (planned.warmup_sets) instance.sets.unshift(...Array.from({
      length: planned.warmup_sets
    }, (_, i) => ({
      ...makeSet(i, 'warmup'),
      weight_unit: data.profile[0]?.weight_unit || 'lb',
      rep_count_mode: ex.laterality === 'unilateral' ? 'per_side' : 'total'
    })));
    instance.sets.forEach((s, i) => s.set_index = i);
    instance.target = structuredClone(planned);
    const last = data.workouts.filter(w => w.status === 'finished').sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).flatMap(w => w.exercises).find(e => e.exercise_id === ex.id && e.snapshot.tracking_type === ex.tracking_type && e.snapshot.laterality === ex.laterality && e.sets.some(s => s.completed));
    instance.sets.forEach((s, i) => {
      const index = instance.sets.slice(0, i).filter(x => x.set_type === s.set_type).length;
      const prior = last?.sets.filter(x => x.completed && x.set_type === s.set_type && (x.rep_count_mode === s.rep_count_mode || (ex.laterality === 'bilateral' && x.rep_count_mode === 'unknown')) && x.side === s.side)[index];
      const planWeight = s.set_type === 'working' ? planned.target_weight : null;
      const planReps = s.set_type === 'working' ? planned.target_reps : null;
      const planDuration = s.set_type === 'working' ? planned.target_duration : null;
      const historicalWeight = prior?.weight_unit === s.weight_unit ? prior.weight : null;
      s.weight = inheritHistory ? historicalWeight ?? planWeight ?? null : planWeight ?? historicalWeight ?? null;
      s.reps = inheritHistory ? prior?.reps ?? planReps ?? null : planReps ?? prior?.reps ?? null;
      s.duration_seconds = inheritHistory ? prior?.duration_seconds ?? planDuration ?? null : planDuration ?? prior?.duration_seconds ?? null;
      s.distance_meters = prior?.distance_meters ?? null;
      // Prior is reference data, not a recursive copy of the whole training history.
      if (prior) { const {last: olderReference, ...reference} = prior; s.last = structuredClone(reference); }
      else s.last = null;
    });
    workout.exercises.push(instance);
  }
  return workout;
}
export function makeInstance(ex, count = 1, unit = 'lb') {
  return {
    id: id(),
    exercise_id: ex.id,
    snapshot: structuredClone(ex),
    target: null,
    skipped: false,
    sets: Array.from({
      length: count
    }, (_, i) => ({
      ...makeSet(i),
      weight_unit: unit,
      rep_count_mode: ex.laterality === 'unilateral' ? 'per_side' : 'total'
    }))
  };
}
// Cardio and mobility durations are typed as mm:ss but stored as duration_seconds.
// Accepts "25:30", "1:05:00", a full-width colon, or bare minutes ("30", "12.5").
// Returns seconds, null for an empty field, or NaN when the text is not a duration.
export function parseClock(text) {
  const value = String(text ?? '').trim().replace(/：/g, ':');
  if (value === '') return null;
  if (/^\d+(\.\d+)?$/.test(value)) return Math.round(Number(value) * 60);
  const match = value.match(/^(?:(\d+):)?(\d+):(\d{1,2})$/);
  if (!match || Number(match[3]) > 59 || match[1] !== undefined && Number(match[2]) > 59) return NaN;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}
export function formatClock(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '';
  const total = Math.round(seconds);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
export function completionErrors(instance, set) {
  const type = instance.snapshot.tracking_type;
  const errors = [];
  if (type === 'weight_reps' && (set.weight === null || set.weight < 0)) errors.push('请输入有效重量');
  if (['weight_reps', 'bodyweight_reps'].includes(type) && (!Number.isInteger(set.reps) || set.reps < 1)) errors.push('请输入正整数次数');
  if (['duration', 'distance_duration'].includes(type) && !(set.duration_seconds > 0)) errors.push('请输入持续秒数');
  if (type === 'distance_duration' && !(set.distance_meters > 0)) errors.push('请输入距离');
  return errors;
}
