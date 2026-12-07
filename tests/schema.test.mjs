import {createRestTimer} from '../js/rest-timer.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateSchema } from '../js/schema.js';
import { businessErrors } from '../js/business.js';
import { seedData, startWorkout, makeInstance } from '../js/workout.js';
const schema = JSON.parse(readFileSync(new URL('../schemas/data.schema.json', import.meta.url), 'utf8'));
const example = JSON.parse(readFileSync(new URL('../examples/training_plan.json', import.meta.url), 'utf8'));
test('documented plan example passes structure and reference checks', () => {
  assert.deepEqual(validateSchema(example, schema), []);
  assert.deepEqual(businessErrors(example.data), []);
});
test('full backup with unfinished workout survives JSON round trip', () => {
  const data = seedData();
  data.workouts.push(startWorkout(data));
  const value = {
    schema_version: '1.0',
    type: 'backup',
    data
  };
  const copy = JSON.parse(JSON.stringify(value));
  assert.deepEqual(copy, value);
  assert.deepEqual(validateSchema(copy, schema), []);
});
test('invalid RIR, absent set fields and malformed collections are rejected', () => {
  const data = seedData(),
    w = startWorkout(data);
  data.workouts.push(w);
  w.exercises = [{
    id: 'i',
    exercise_id: 'squat',
    snapshot: data.exercises[0],
    sets: [{
      id: 'bad',
      rir: 6
    }]
  }];
  const errors = validateSchema({
    schema_version: '1.0',
    type: 'backup',
    data
  }, schema);
  assert.ok(errors.some(e => e.includes('.rir')));
  assert.ok(errors.some(e => e.includes('completed')));
  data.workouts = {};
  assert.ok(validateSchema({
    schema_version: '1.0',
    type: 'backup',
    data
  }, schema).some(e => e.includes('workouts')));
});

test('backup timer validation rejects dangling sources, contradictory states and excessive durations',()=>{
 const data=seedData(),workout=startWorkout(data),instance=makeInstance(data.exercises.find(e=>e.id==='squat'));
 workout.exercises.push(instance);data.workouts.push(workout);Object.assign(instance.sets[0],{weight:90,reps:10,completed:true,completed_at:workout.started_at});
 const timer=createRestTimer({workoutId:workout.id,setId:instance.sets[0].id,seconds:90});data.settings[0].rest_timer=timer;
 const pkg={schema_version:'1.0',type:'backup',data};assert.deepEqual(validateSchema(pkg,schema),[]);assert.deepEqual(businessErrors(data),[]);
 timer.workout_id='missing';assert.ok(businessErrors(data).some(e=>e.includes('计时器必须关联')));timer.workout_id=workout.id;
 timer.status='paused';assert.ok(businessErrors(data).some(e=>e.includes('运行时间与暂停状态')));timer.status='running';
 data.settings[0].rest_default_seconds=86401;assert.ok(validateSchema(pkg,schema).some(e=>e.includes('rest_default_seconds')));
 timer.notified_at=workout.started_at;assert.ok(businessErrors(data).some(e=>e.includes('未结束计时器')));
});
