import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seedData,startWorkout} from '../js/workout.js';
import {changePause,paused,workoutTime,validPauses} from '../js/workout-time.js';
import {createRestTimer} from '../js/rest-timer.js';
import {analysisMetadata,compactAnalysisData} from '../js/workout-review.js';
import {businessErrors} from '../js/business.js';
import {validateSchema} from '../js/schema.js';
const at = min => new Date(1700000000000+min*60000).toISOString();
const schema = JSON.parse(readFileSync(new URL('../schemas/data.schema.json',import.meta.url)));
test('pause cancels rest, survives JSON recovery and closes at finish',()=>{
  let data=seedData(), w=startWorkout(data);
  data.workouts.push(w);
  w.started_at=at(0);
  const rest=createRestTimer({workoutId:w.id,seconds:60});
  data.settings[0].rest_timer=rest;
  changePause(w,data.settings[0],true,at(48));
  assert.equal(data.settings[0].rest_timer,null);
  w.pause_intervals[0].notes='回家';
  data=JSON.parse(JSON.stringify(data));
  w=data.workouts[0];
  assert.ok(paused(w));
  assert.deepEqual(validateSchema({type:'backup',schema_version:'1.0',data},schema),[]);
  assert.deepEqual(businessErrors(data),[]);
  const settings=data.settings[0];
  settings.rest_timer=rest;
  assert.ok(businessErrors(data).length);
  settings.rest_timer=null;
  assert.equal(workoutTime(w,Date.parse(at(70))).training_seconds,48*60);
  changePause(w,settings,false,at(75));
  changePause(w,settings,true,at(83));
  changePause(w,settings,true,at(84));
  assert.equal(w.pause_intervals.length,2);
  changePause(w,settings,false,at(85));
  w.status='finished';
  w.ended_at=at(85);
  assert.deepEqual(businessErrors(data),[]);
  const copy=compactAnalysisData(data);
  assert.equal(copy.workouts[0].pause_intervals[0].notes,'回家');
  for(const d of [data,copy])assert.deepEqual(analysisMetadata(d.workouts).workouts[0].timing,
    {training_seconds:56*60,elapsed_seconds:85*60,paused_seconds:29*60});
});
test('legacy, invalid and overlapping intervals',()=>{
  const w={status:'finished',started_at:at(0),ended_at:at(30)};
  assert.equal(workoutTime(w).training_seconds,1800);
  for(const pairs of [[[-1,2]],[[3,2]],[[5,31]],[[1,7],[6,8]],[[3,null]]]){
    w.pause_intervals=pairs.map(([a,b])=>({started_at:at(a),ended_at:b===null?null:at(b)}));
    assert.equal(validPauses(w),false);
  }
});
