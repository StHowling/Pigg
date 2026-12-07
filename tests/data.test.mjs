import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collections, validatePackage, mergeData } from '../js/validation.js';
const empty = () => Object.fromEntries(collections.map(name => [name, []]));
test('reject unknown format and duplicate IDs', () => {
  const data = empty();
  data.exercises = [{
    id: 'x'
  }, {
    id: 'x'
  }];
  assert.equal(validatePackage({
    schema_version: '2',
    type: 'backup',
    data
  }).length, 2);
});
test('idempotent merge compares content independent of property order', () => {
  const a = empty(),
    b = empty();
  a.exercises = [{
    id: 'x',
    name: 'Row'
  }];
  b.exercises = [{
    name: 'Row',
    id: 'x'
  }];
  assert.equal(mergeData(a, b).exercises.length, 1);
});
test('conflicts do not mutate input', () => {
  const a = empty(),
    b = empty();
  a.exercises = [{
    id: 'x',
    name: 'Row'
  }];
  b.exercises = [{
    id: 'x',
    name: 'Press'
  }];
  assert.throws(() => mergeData(a, b), /冲突/);
  assert.equal(a.exercises[0].name, 'Row');
});
