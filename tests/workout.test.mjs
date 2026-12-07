import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedData, startWorkout, makeInstance, completionErrors } from '../js/workout.js';
import { businessErrors } from '../js/business.js';
test('prefill is not completed and never copies actual RIR', () => {
  const d = seedData();
  d.plans.push({
    id: 'p'
  });
  d.plan_versions.push({
    id: 'v',
    plan_id: 'p',
    created_at: '2026-12-01T00:00:00Z',
    name: 'Day A',
    exercises: [{
      exercise_id: 'squat',
      target_sets: 3,
      target_weight: 90,
      weight_unit: 'lb',
      target_rir: 2
    }]
  });
  const w = startWorkout(d, 'v');
  assert.equal(w.exercises[0].sets.length, 3);
  for (const s of w.exercises[0].sets) {
    assert.equal(s.completed, false);
    assert.equal(s.rir, null);
    assert.equal(s.weight, 90);
  }
  d.workouts.push(w);
  assert.deepEqual(businessErrors(d), []);
});
test('unilateral counts are per side and snapshots survive rename', () => {
  const d = seedData(),
    ex = d.exercises.find(e => e.id === 'row'),
    instance = makeInstance(ex);
  ex.name = 'Renamed';
  assert.equal(instance.snapshot.name, 'Dumbbell Row');
  assert.equal(instance.sets[0].rep_count_mode, 'per_side');
});
test('each tracking type has meaningful completion rules', () => {
  const d = seedData();
  for (const ex of d.exercises) {
    const instance = makeInstance(ex),
      s = instance.sets[0];
    assert.ok(completionErrors(instance, s).length);
    s.weight = 0;
    s.reps = 12;
    s.duration_seconds = 30;
    s.distance_meters = 100;
    assert.deepEqual(completionErrors(instance, s), []);
  }
});
test('invalid references and completion times rejected', () => {
  const d = seedData(),
    w = startWorkout(d);
  w.exercises.push(makeInstance(d.exercises[0]));
  w.exercises[0].exercise_id = 'missing';
  w.exercises[0].sets[0].completed = true;
  d.workouts.push(w);
  const errors = businessErrors(d);
  assert.ok(errors.some(e => e.includes('动作引用不存在')));
  assert.ok(errors.some(e => e.includes('完成标记')));
});
test('plan changes and warmups do not alter previous workouts', () => {
  const d = seedData();
  d.plans.push({
    id: 'p'
  });
  const v = {
    id: 'v1',
    plan_id: 'p',
    created_at: '2026-12-01T00:00:00Z',
    name: 'First',
    exercises: [{
      exercise_id: 'squat',
      target_sets: 2,
      warmup_sets: 1,
      target_weight: 90,
      weight_unit: 'lb'
    }]
  };
  d.plan_versions.push(v);
  const w = startWorkout(d, 'v1');
  assert.equal(w.exercises[0].sets.length, 3);
  assert.equal(w.exercises[0].sets[0].set_type, 'warmup');
  assert.equal(w.exercises[0].sets[0].weight, null);
  assert.equal(w.exercises[0].sets[1].weight, 90);
  v.exercises[0].target_weight = 200;
  assert.equal(w.exercises[0].target.target_weight, 90);
  assert.equal(w.plan_version_id, 'v1');
});
