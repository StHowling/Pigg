import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRestTimer, remainingRestMs, pauseRestTimer, resumeRestTimer, adjustRestTimer, finishExpiredRest, timerAfterSetChange, restTimerIsLinked, restSeconds, formatRestTime } from '../js/rest-timer.js';
import { seedData, startWorkout, makeInstance } from '../js/workout.js';
const now = Date.parse('2026-12-07T12:00:00Z');
test('rest clock uses wall time across suspension and expiry notification is idempotent', () => {
  const timer = createRestTimer({
    workoutId: 'w',
    seconds: 120
  }, now);
  assert.equal(remainingRestMs(timer, now + 75000), 45000);
  assert.equal(remainingRestMs(timer, now + 180000), 0);
  const expired = finishExpiredRest(timer, now + 180000);
  assert.equal(expired.status, 'finished');
  assert.ok(expired.notified_at);
  assert.equal(finishExpiredRest(expired, now + 200000), expired);
  assert.equal(formatRestTime(1001), '00:02');
});
test('pause freezes remaining time and resume starts from the paused remainder', () => {
  let timer = createRestTimer({
    workoutId: 'w',
    seconds: 120
  }, now);
  timer = pauseRestTimer(timer, now + 30000);
  assert.equal(remainingRestMs(timer, now + 300000), 90000);
  assert.equal(finishExpiredRest(timer, now + 300000), timer);
  timer = resumeRestTimer(timer, now + 300000);
  assert.equal(remainingRestMs(timer, now + 330000), 60000);
});
test('adjustment preserves pause, clamps at zero and can restart an expired timer', () => {
  let timer = createRestTimer({
    workoutId: 'w',
    seconds: 60
  }, now);
  timer = pauseRestTimer(timer, now + 10000);
  timer = adjustRestTimer(timer, 30, now + 30000);
  assert.equal(timer.status, 'paused');
  assert.equal(timer.remaining_ms, 80000);
  timer = adjustRestTimer(timer, -120, now + 30000);
  assert.equal(timer.status, 'finished');
  assert.equal(remainingRestMs(timer), 0);
  timer = finishExpiredRest(timer, now + 30000);
  timer = adjustRestTimer(timer, 30, now + 40000);
  assert.equal(timer.status, 'running');
  assert.equal(timer.notified_at, null);
  assert.equal(remainingRestMs(timer, now + 40000), 30000);
});
test('every completed strength set restarts planned rest; history edits and disabled auto do not', () => {
  const data = seedData(),
    workout = startWorkout(data),
    instance = makeInstance(data.exercises.find(e => e.id === 'squat'));
  workout.exercises.push(instance);
  data.workouts.push(workout);
  instance.target = {
    rest_seconds: 180
  };
  const set = instance.sets[0];
  set.completed = true;
  set.completed_at = new Date(now).toISOString();
  const settings = data.settings[0];
  settings.rest_timer = timerAfterSetChange(settings, workout, instance, set, now);
  assert.equal(settings.rest_timer.duration_seconds, 180);
  assert.equal(restTimerIsLinked(settings.rest_timer, data), true);
  // A warm-up resets the clock too, with the same planned duration, and stays linked.
  set.set_type = 'warmup';
  const warmup = timerAfterSetChange(settings, workout, instance, set, now + 5000);
  assert.notEqual(warmup.id, settings.rest_timer.id);
  assert.equal(warmup.duration_seconds, 180);
  assert.equal(restTimerIsLinked(warmup, data), true);
  const prior = settings.rest_timer;
  set.set_type = 'working';
  workout.status = 'finished';
  assert.equal(timerAfterSetChange(settings, workout, instance, set, now), prior);
  workout.status = 'active';
  settings.rest_auto_start = false;
  assert.equal(timerAfterSetChange(settings, workout, instance, set, now), prior);
  settings.rest_auto_start = true;
  instance.target.rest_seconds = 0;
  assert.equal(timerAfterSetChange(settings, workout, instance, set, now), null);
});
test('undo and deleted sources invalidate the matching clock but do not cancel a later group timer', () => {
  const data = seedData(),
    workout = startWorkout(data),
    instance = makeInstance(data.exercises.find(e => e.id === 'squat'), 2);
  workout.exercises.push(instance);
  data.workouts.push(workout);
  const [first, second] = instance.sets;
  first.completed = true;
  second.completed = true;
  data.settings[0].rest_timer = timerAfterSetChange(data.settings[0], workout, instance, second, now);
  first.completed = false;
  assert.equal(timerAfterSetChange(data.settings[0], workout, instance, first, now), data.settings[0].rest_timer);
  second.completed = false;
  assert.equal(timerAfterSetChange(data.settings[0], workout, instance, second, now), null);
  assert.equal(restTimerIsLinked(data.settings[0].rest_timer, data), false);
});
test('a completed cardio set ends the current rest without starting another', () => {
  const data = seedData(),
    workout = startWorkout(data),
    squat = makeInstance(data.exercises.find(e => e.id === 'squat')),
    cardio = makeInstance(data.exercises.find(e => e.activity_type === 'cardio'));
  workout.exercises.push(squat, cardio);
  data.workouts.push(workout);
  const settings = data.settings[0];
  squat.sets[0].completed = true;
  settings.rest_timer = timerAfterSetChange(settings, workout, squat, squat.sets[0], now);
  cardio.sets[0].completed = true;
  assert.equal(timerAfterSetChange(settings, workout, cardio, cardio.sets[0], now + 1000), null);
  settings.rest_auto_start = false;
  assert.equal(timerAfterSetChange(settings, workout, cardio, cardio.sets[0], now + 1000), settings.rest_timer);
});
test('undoing an accidental completion restores the rest that was still counting', () => {
  const data = seedData(),
    workout = startWorkout(data),
    instance = makeInstance(data.exercises.find(e => e.id === 'squat'), 2);
  workout.exercises.push(instance);
  data.workouts.push(workout);
  const settings = data.settings[0],
    [first, second] = instance.sets;
  first.completed = true;
  const rest = settings.rest_timer = timerAfterSetChange(settings, workout, instance, first, now);
  second.completed = true;
  settings.rest_timer = timerAfterSetChange(settings, workout, instance, second, now + 20000);
  assert.equal(settings.rest_timer.set_id, second.id);
  assert.equal(settings.rest_timer.previous.id, rest.id);
  second.completed = false;
  const restored = timerAfterSetChange(settings, workout, instance, second, now + 30000);
  assert.equal(restored.id, rest.id);
  assert.equal(restored.previous, null);
  assert.equal(remainingRestMs(restored, now + 30000), 60000);
  assert.equal(restTimerIsLinked(restored, data), true);
  // Once the earlier rest would have run out, undo simply ends the rest.
  settings.rest_timer = restored;
  second.completed = true;
  settings.rest_timer = timerAfterSetChange(settings, workout, instance, second, now + 30000);
  second.completed = false;
  assert.equal(timerAfterSetChange(settings, workout, instance, second, now + 200000), null);
  assert.equal(JSON.parse(JSON.stringify(settings.rest_timer)).previous.id, rest.id);
});
test('default rest and persisted pause survive a JSON round trip', () => {
  assert.equal(restSeconds({}), 90);
  assert.equal(restSeconds({
    rest_default_seconds: 150
  }), 150);
  assert.equal(restSeconds({
    rest_default_seconds: 150
  }, 0), 0);
  const timer = pauseRestTimer(createRestTimer({
    workoutId: 'w',
    seconds: 60
  }, now), now + 10000);
  assert.equal(remainingRestMs(JSON.parse(JSON.stringify(timer)), now + 999999), 50000);
  assert.throws(() => createRestTimer({
    workoutId: 'w',
    seconds: 0
  }, now));
});
