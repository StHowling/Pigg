import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seedData,startWorkout,makeInstance} from '../js/workout.js';
import {activityType,workoutCounts,pendingConfirmations,completionSequence,reassignHistoricalExercise,analysisMetadata,compactAnalysisData} from '../js/workout-review.js';
import {timerAfterSetChange} from '../js/rest-timer.js';
function fixture(){
  const data=seedData(),w=startWorkout(data);
  const add=(name,n=1)=>{const e=makeInstance(data.exercises.find(e=>e.name===name),n);w.exercises.push(e);return e;};
  const row=add('Dumbbell Row',3),cardio=add('Elliptical'),plank=add('Plank'),ab=add('Ab Wheel Rollout',2);
  Object.assign(row.sets[0],{weight:25,reps:12,rir:2,completed:true,completed_at:'2026-12-07T20:10:00Z'});
  Object.assign(row.sets[1],{weight:25,reps:12,rir:1});
  Object.assign(cardio.sets[0],{duration_seconds:360,completed:true,completed_at:'2026-12-07T20:01:00Z'});
  Object.assign(plank.sets[0],{duration_seconds:30,completed:true,completed_at:null});
  Object.assign(ab.sets[0],{reps:12});
  Object.assign(ab.sets[1],{reps:15,rir:2,completed:true,completed_at:'2026-12-07T20:20:00Z'});
  data.workouts.push(w);
  return {data,w,row,cardio,plank,ab};
}
test('review lists valid unconfirmed sets without converting prefill into actual observations',()=>{
  const {w,row,ab}=fixture(),before=structuredClone(w);
  assert.deepEqual(pendingConfirmations(w).map(x=>[x.set_id,x.has_rir]),[[row.sets[1].id,true],[ab.sets[0].id,false]]);
  assert.deepEqual(w,before);
  ab.skipped=true;
  assert.equal(pendingConfirmations(w).length,1);
});
test('cardio excluded from strength groups, timed strength remains, legacy snapshots classified',()=>{
  const {data,w,cardio,plank}=fixture();
  delete cardio.snapshot.activity_type;
  assert.equal(activityType(cardio.snapshot),'cardio');
  assert.equal(activityType(plank.snapshot),'strength');
  assert.deepEqual(workoutCounts(w),{strength_work_sets:3,strength_warmup_sets:0,cardio_sets:1,cardio_duration_seconds:360,mobility_sets:0,mobility_duration_seconds:0,other_sets:0});
  assert.equal(timerAfterSetChange(data.settings[0],w,cardio,cardio.sets[0]),null);
});
test('chronology is nonmutating, ignores drafts and does not invent missing timestamps',()=>{
  const {w,row,cardio,plank,ab}=fixture(),before=structuredClone(w);
  const timeline=completionSequence(w);
  assert.deepEqual(timeline.known.map(x=>x.set_id),[cardio.sets[0].id,row.sets[0].id,ab.sets[1].id]);
  assert.deepEqual(timeline.unknown.map(x=>x.set_id),[plank.sets[0].id]);
  assert.deepEqual(w,before);
  assert.equal(analysisMetadata([w]).workouts[0].counts.cardio_duration_seconds,360);
});
test('history correction preserves all sets and original target, rejects incompatible exercises',()=>{
  const {data,ab}=fixture();
  ab.target={exercise_id:ab.exercise_id,target_sets:2};
  const before=structuredClone(ab);
  const corrected=reassignHistoricalExercise(ab,data.exercises.find(e=>e.name==='Swiss Ball Rollout'),'2026-12-07T21:00:00Z');
  assert.equal(corrected.snapshot.name,'Swiss Ball Rollout');
  assert.deepEqual(corrected.sets,before.sets);
  assert.deepEqual(corrected.target,before.target);
  assert.deepEqual(corrected.exercise_corrections[0].snapshot,before.snapshot);
  assert.deepEqual(ab,before);
  assert.throws(()=>reassignHistoricalExercise(ab,data.exercises.find(e=>e.name==='Elliptical')),/不能直接/);
});
test('compact export removes duplicated prior raw data and nested last only, never live data',()=>{
  const {data,row}=fixture();
  row.sets[0].source={raw:{weight:'25'}};
  row.sets[0].last={weight:20,reps:12,source:{provider:'hevy',raw:{title:'Day A',start_time:'23 Nov 2026, 15:52',weight_lbs:'20'}},last:{weight:15}};
  const before=structuredClone(data),out=compactAnalysisData(data),s=out.workouts[0].exercises[0].sets[0];
  assert.deepEqual(s.source,{raw:{weight:'25'}});
  assert.equal(s.last.weight,20);
  assert.equal(s.last.source.raw,undefined);
  assert.equal(s.last.source.workout_context_raw.start_time,'23 Nov 2026, 15:52');
  assert.equal(s.last.last,undefined);
  assert.deepEqual(data,before);
});
