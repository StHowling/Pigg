import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateSchema } from '../js/schema.js';
import { businessErrors } from '../js/business.js';
import { seedData, startWorkout } from '../js/workout.js';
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
