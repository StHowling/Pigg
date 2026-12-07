import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedData, startWorkout, makeInstance, completionErrors, parseClock, formatClock } from '../js/workout.js';
import { businessErrors } from '../js/business.js';
test('cardio durations are typed as mm:ss and stored as seconds', () => {
  assert.equal(parseClock('25:30'), 1530);
  assert.equal(parseClock('0:45'), 45);
  assert.equal(parseClock('1:05:00'), 3900);
  assert.equal(parseClock('25：30'), 1530);
  assert.equal(parseClock(' 30 '), 1800, 'a bare number means minutes');
  assert.equal(parseClock('12.5'), 750);
  assert.equal(parseClock(''), null);
  for (const bad of ['25:', '25:60', '1:60:00', 'abc', '-5', '1:2:3:4']) assert.ok(Number.isNaN(parseClock(bad)), bad);
  assert.equal(formatClock(1530), '25:30');
  assert.equal(formatClock(45), '00:45');
  assert.equal(formatClock(3900), '65:00');
  assert.equal(formatClock(null), '');
  for (const seconds of [0, 59, 60, 1530, 3600, 5432]) assert.equal(parseClock(formatClock(seconds)), seconds);
});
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
test('history-first overrides plan values without mutating plan or completing sets',()=>{
 const d=seedData();const v={id:'v',plan_id:'p',created_at:'2026-12-01T00:00:00Z',name:'Day',exercises:[{exercise_id:'squat',target_sets:2,target_weight:90,weight_unit:'lb',target_reps:8,target_rir:2}]};d.plans.push({id:'p'});d.plan_versions.push(v);
 const old=startWorkout(d,'v');old.status='finished';old.ended_at=old.started_at;old.exercises[0].sets.forEach((s,i)=>Object.assign(s,{weight:110+i*5,reps:12-i,rir:1,completed:true,completed_at:old.started_at}));d.workouts.push(old);
 const original=structuredClone(v),history=startWorkout(d,'v',{inheritHistory:true}),plan=startWorkout(d,'v',{inheritHistory:false});
 assert.equal(history.prefill_mode,'history_first');assert.equal(history.exercises[0].sets[0].weight,110);assert.equal(history.exercises[0].sets[1].reps,11);assert.equal(plan.exercises[0].sets[0].weight,90);assert.equal(plan.exercises[0].sets[0].reps,8);assert.deepEqual(v,original);
 for(const s of history.exercises[0].sets){assert.equal(s.completed,false);assert.equal(s.completed_at,null);assert.equal(s.rir,null);}assert.equal(history.exercises[0].target.target_weight,90);
});
test('history-first falls back per field and does not mix units or unknown unilateral counts',()=>{
 const d=seedData();d.plans.push({id:'p'});d.plan_versions.push({id:'v',plan_id:'p',created_at:'2026-12-01T00:00:00Z',name:'Day',exercises:[{exercise_id:'row',target_sets:1,target_weight:25,weight_unit:'lb',target_reps:10}]});
 const old=startWorkout(d,'v');old.status='finished';old.ended_at=old.started_at;Object.assign(old.exercises[0].sets[0],{weight:40,weight_unit:'kg',reps:12,completed:true,completed_at:old.started_at});d.workouts.push(old);
 let s=startWorkout(d,'v',{inheritHistory:true}).exercises[0].sets[0];assert.equal(s.weight,25);assert.equal(s.reps,12);
 old.exercises[0].sets[0].rep_count_mode='unknown';s=startWorkout(d,'v',{inheritHistory:true}).exercises[0].sets[0];assert.equal(s.weight,25);assert.equal(s.reps,10);
});
