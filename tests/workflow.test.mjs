import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedData, startWorkout, makeInstance } from '../js/workout.js';
import { matchesExercise } from '../js/exercises.js';
import { hasPlanChanges, shouldAskPlanUpdate, workoutStructure, planVersionFromWorkout } from '../js/workout-plan.js';
function fixture() {
  const d = seedData();
  d.plans.push({
    id: 'p'
  });
  d.plan_versions.push({
    id: 'v',
    plan_id: 'p',
    created_at: '2026-12-01T00:00:00Z',
    name: 'Day',
    exercises: [{
      exercise_id: 'squat',
      target_sets: 2,
      target_weight: 90,
      weight_unit: 'lb',
      target_reps: 8,
      target_rir: 2,
      notes: 'keep this target'
    }, {
      exercise_id: 'row',
      target_sets: 1,
      warmup_sets: 1
    }]
  });
  return {
    d,
    w: startWorkout(d, 'v')
  };
}
test('exercise search supports bilingual aliases, AND keywords and category filters', () => {
  const d = seedData(),
    row = d.exercises.find(e => e.name === 'Seated Cable Row - V Grip (Cable)');
  assert.equal(matchesExercise(row, {
    query: 'cable row',
    equipment: 'cable'
  }), true);
  assert.equal(matchesExercise(row, {
    query: '坐姿 绳索'
  }), true);
  assert.equal(matchesExercise(row, {
    equipment: 'barbell'
  }), false);
  assert.equal(matchesExercise({
    ...row,
    archived: true
  }, {
    query: 'row'
  }), false);
  assert.equal(matchesExercise({
    ...row,
    archived: true
  }, {
    status: 'archived',
    query: 'row'
  }), true);
  assert.equal(matchesExercise(row, {
    muscle: 'chest'
  }), false);
});
test('actual performance does not trigger plan update; structure edits do', () => {
  const {
    d,
    w
  } = fixture();
  assert.equal(hasPlanChanges(d, w), false);
  w.exercises[0].sets[0].weight = 200;
  w.exercises[0].sets[0].rir = 0;
  assert.equal(hasPlanChanges(d, w), false);
  w.exercises.reverse();
  assert.equal(shouldAskPlanUpdate(d, w), true);
  w.plan_update_dismissed_structure = workoutStructure(w);
  assert.equal(shouldAskPlanUpdate(d, w), false);
  w.exercises.pop();
  assert.equal(shouldAskPlanUpdate(d, w), true);
});
test('saving structure creates a new immutable version and preserves targets, not actual measurements', () => {
  const {
      d,
      w
    } = fixture(),
    original = structuredClone(d.plan_versions[0]);
  w.exercises[0].sets[0].weight = 200;
  w.exercises[0].sets[0].rir = 0;
  w.exercises[1].skipped = true;
  w.exercises.unshift(makeInstance(d.exercises.find(e => e.id === 'plank')));
  const version = planVersionFromWorkout(d, w);
  assert.notEqual(version.id, 'v');
  assert.equal(version.plan_id, 'p');
  assert.equal(version.exercises[0].exercise_id, 'plank');
  assert.equal(version.exercises.length, 2);
  assert.equal(version.exercises[1].target_weight, 90);
  assert.equal(version.exercises[1].target_rir, 2);
  assert.equal(version.exercises[1].notes, 'keep this target');
  assert.equal(version.exercises[0].target_weight, undefined);
  assert.deepEqual(d.plan_versions[0], original);
  assert.equal(w.plan_version_id, 'v');
  w.plan_sync_structure = workoutStructure(w);
  assert.equal(hasPlanChanges(d, w), false);
});
test('plan update refuses zero working sets and ambiguous asymmetric side counts', () => {
  const {
    d,
    w
  } = fixture();
  w.exercises[0].sets = [];
  assert.throws(() => planVersionFromWorkout(d, w), /没有工作组/);
  const second = fixture();
  second.w.exercises[1].sets.filter(s => s.set_type === 'working')[0].side = 'left';
  assert.throws(() => planVersionFromWorkout(second.d, second.w), /左右侧组数不同/);
});
