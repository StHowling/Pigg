import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('../scripts/migration-check.mjs',import.meta.url));
const run = (...args) => spawnSync(process.execPath,[script,...args],{encoding:'utf8'});
test('legacy migration comparator preserves meaningful order and nullable values', t => {
  const dir = mkdtempSync(join(tmpdir(),'pigg-check-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const before = join(dir,'before.json'), after = join(dir,'after.json');
  const sample = run('sample');
  assert.equal(sample.status,0,sample.stderr);
  writeFileSync(before,sample.stdout);
  function compare(change, expected) {
    const pkg = JSON.parse(sample.stdout);
    change(pkg);
    writeFileSync(after,JSON.stringify(pkg));
    const result = run('compare',before,after);
    assert.equal(result.status,expected,result.stderr);
  }
  compare(pkg => {
    delete pkg.exported_at;
    pkg.data.workouts.reverse();
    pkg.data.exercises.reverse();
  },0);
  compare(pkg => pkg.data.workouts[0].exercises.reverse(),1);
  compare(pkg => { pkg.data.workouts.find(w => w.status === 'finished').exercises[0].sets[0].rir = null; },1);
  compare(pkg => { pkg.data.settings[0].rest_timer.set_id = 'missing'; },1);
  compare(pkg => { pkg.type = 'analysis'; },1);
});
