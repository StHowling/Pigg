// Reference check for a native import followed by an unedited legacy backup export.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {seedData, startWorkout} from '../js/workout.js';
import {reassignHistoricalExercise} from '../js/workout-review.js';
import {correctedPlanVersion, historyCorrections, originalStructure} from '../js/workout-plan.js';
import {pauseRestTimer, timerAfterSetChange} from '../js/rest-timer.js';
import {validatePackage, collections} from '../js/validation.js';
import {validateSchema} from '../js/schema.js';
import {businessErrors} from '../js/business.js';

const schema = JSON.parse(readFileSync(new URL('../schemas/data.schema.json', import.meta.url)));
function sample() {
  const data = seedData();
  const [db, kb] = ['Dumbbell','Kettlebell'].map(tool =>
    data.exercises.find(e => e.name === 'Suitcase Carry (' + tool + ')'));
  const base = {id:'v1', plan_id:'demo', name:'迁移测试', created_at:'2025-01-01T10:00:00Z',
    exercises:[{exercise_id:'squat',target_sets:2}, {exercise_id:db.id,target_sets:1}]};
  data.plans.push({id:'demo', archived:false});
  data.plan_versions.push(base);
  const past = startWorkout(data, base.id);
  data.workouts.push(past);
  Object.assign(past, {status:'finished', started_at:'2025-01-02T09:00:00-05:00',
    ended_at:'2025-01-02T09:30:00-05:00', notes:'器械备注：实际用壶铃'});
  const [squat, carry] = past.exercises;
  const done = {completed:true, completed_at:'2025-01-02T09:15:00-05:00'};
  Object.assign(squat.sets[0], done, {weight:20, reps:8, rir:0});
  Object.assign(squat.sets[1], done, {weight:20, reps:6, rir:null, completed_at:null,
    source:{completion_time_unknown:true}});
  Object.assign(carry.sets[0], done, {weight:12, weight_unit:'kg', duration_seconds:25,
    side:'left', time_in_reserve_seconds:0});
  carry.sets.push({...carry.sets[0], id:'right-set', set_index:1, side:'right', time_in_reserve_seconds:4});
  past.exercises[1] = reassignHistoricalExercise(carry, kb);
  const version = correctedPlanVersion(base, historyCorrections(past,base));
  data.plan_versions.push(version);
  past.plan_sync_version_id = version.id;
  past.plan_sync_structure = originalStructure(version);

  const active = startWorkout(data, version.id, {inheritHistory:true});
  data.workouts.push(active);
  const first = active.exercises[0], set = first.sets[0], now = Date.now();
  Object.assign(set, {completed:true, completed_at:new Date(now).toISOString(), rir:'5+'});
  const settings = data.settings[0];
  settings.rest_timer = pauseRestTimer(timerAfterSetChange(settings,active,first,set,now),now+5000);
  active.exercises.reverse();
  return {type:'backup', schema_version:'1.0', exported_at:new Date(now+5000).toISOString(), data};
}

function check(pkg) {
  if (pkg?.type !== 'backup' || validatePackage(pkg).length || validateSchema(pkg,schema).length ||
      businessErrors(pkg.data).length) throw Error('需要符合 1.0 格式与业务规则的完整备份');
  // Only top-level collection order is insignificant. Never sort exercises within a plan or sets.
  for (const key of collections) pkg.data[key].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  delete pkg.exported_at;
  return pkg;
}

const [command, ...paths] = process.argv.slice(2);
try {
  if (command === 'sample' && !paths.length) {
    const pkg = sample();
    check(structuredClone(pkg));
    console.log(JSON.stringify(pkg,null,2));
  } else if (command === 'compare' && paths.length === 2) {
    const [before, after] = paths.map(path => check(JSON.parse(readFileSync(path,'utf8'))));
    for (const key of collections) {
      if (!isDeepStrictEqual(before.data[key],after.data[key])) throw Error('往返不一致：' + key);
    }
    if (!isDeepStrictEqual(before,after)) throw Error('往返不一致：附加字段');
    console.log('PASS: backup round trip');
  } else throw Error('node scripts/migration-check.mjs sample | compare before.json after.json');
} catch (error) {
  console.error(error instanceof SyntaxError ? '无效 JSON' : error.message);
  process.exitCode = 1;
}
