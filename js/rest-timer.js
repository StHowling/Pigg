import {paused} from './workout-time.js';
import { activityType } from './workout-review.js';
export const DEFAULT_REST_SECONDS = 90;
export const MAX_REST_SECONDS = 86400;
export function validRestSeconds(value, {
  allowZero = false
} = {}) {
  return typeof value === 'number' && Number.isFinite(value) && (value >= 0.001 || allowZero && value === 0) && value <= MAX_REST_SECONDS;
}
export function restSeconds(settings, plannedSeconds) {
  if (validRestSeconds(plannedSeconds, {
    allowZero: true
  })) return plannedSeconds;
  return validRestSeconds(settings?.rest_default_seconds) ? settings.rest_default_seconds : DEFAULT_REST_SECONDS;
}
export function createRestTimer({
  workoutId,
  setId = null,
  label = '手动休息',
  seconds
}, now = Date.now()) {
  if (!validRestSeconds(seconds)) throw new Error('休息时长须大于 0 且不超过 86400 秒');
  return {
    id: crypto.randomUUID(),
    workout_id: workoutId,
    set_id: setId,
    label,
    duration_seconds: seconds,
    status: 'running',
    end_at: new Date(now + Math.round(seconds * 1000)).toISOString(),
    remaining_ms: null,
    notified_at: null
  };
}
export function remainingRestMs(timer, now = Date.now()) {
  if (!timer || timer.status === 'finished') return 0;
  const value = timer.status === 'paused' ? timer.remaining_ms : Date.parse(timer.end_at) - now;
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}
export function pauseRestTimer(timer, now = Date.now()) {
  if (!timer || timer.status !== 'running') return timer;
  const remaining = remainingRestMs(timer, now);
  return {
    ...timer,
    status: remaining > 0 ? 'paused' : 'finished',
    end_at: null,
    remaining_ms: remaining
  };
}
export function resumeRestTimer(timer, now = Date.now()) {
  if (!timer || timer.status !== 'paused') return timer;
  return {
    ...timer,
    status: timer.remaining_ms > 0 ? 'running' : 'finished',
    end_at: timer.remaining_ms > 0 ? new Date(now + timer.remaining_ms).toISOString() : null,
    remaining_ms: timer.remaining_ms > 0 ? null : 0
  };
}
export function adjustRestTimer(timer, seconds, now = Date.now()) {
  if (!timer || !Number.isFinite(seconds)) return timer;
  const remaining = Math.min(MAX_REST_SECONDS * 1000, Math.max(0, remainingRestMs(timer, now) + seconds * 1000));
  if (timer.status === 'finished' && remaining === 0) return timer;
  const paused = timer.status === 'paused' && remaining > 0;
  return {
    ...timer,
    status: remaining === 0 ? 'finished' : paused ? 'paused' : 'running',
    end_at: remaining > 0 && !paused ? new Date(now + remaining).toISOString() : null,
    remaining_ms: paused ? remaining : remaining === 0 ? 0 : null,
    notified_at: null
  };
}
export function finishExpiredRest(timer, now = Date.now()) {
  if (!timer || timer.status === 'paused' || remainingRestMs(timer, now) > 0 || timer.notified_at) return timer;
  return {
    ...timer,
    status: 'finished',
    end_at: null,
    remaining_ms: 0,
    notified_at: new Date(now).toISOString()
  };
}
// A one-level copy of a rest that is still counting, so undoing an accidental completion
// can return to it instead of losing the rest altogether.
function stillCounting(timer, now) {
  if (!timer || timer.status === 'finished' || remainingRestMs(timer, now) <= 0) return null;
  const {previous, ...rest} = timer;
  return rest;
}
export function timerAfterSetChange(settings, workout, instance, set, now = Date.now()) {
  const current = settings.rest_timer || null;
  if (workout.status !== 'active') return current;
  if (paused(workout)) return null;
  const own = current?.workout_id === workout.id;
  if (!set.completed) {
    if (!own || current.set_id !== set.id) return current;
    const previous = stillCounting(current.previous, now);
    return previous ? {...previous, notified_at: null, previous: null} : null;
  }
  if (settings.rest_auto_start === false) return current;
  // Completing any set ends the rest before it; every strength set, warm-up included, starts a new one.
  if (activityType(instance.snapshot) !== 'strength') return null;
  const seconds = restSeconds(settings, instance.target?.rest_seconds);
  if (seconds === 0) return null;
  return {
    ...createRestTimer({
      workoutId: workout.id,
      setId: set.id,
      label: instance.snapshot.name_zh || instance.snapshot.name,
      seconds
    }, now),
    previous: own ? stillCounting(current, now) : null
  };
}
export function formatRestTime(milliseconds) {
  const seconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
export function restTimerIsLinked(timer, data) {
  if (!timer) return true;
  const workout = data.workouts.find(w => w.id === timer.workout_id && w.status === 'active');
  if (!workout || paused(workout)) return false;
  return timer.set_id === null || workout.exercises.some(e => activityType(e.snapshot)==='strength' && e.sets.some(s => s.id === timer.set_id && s.completed));
}
