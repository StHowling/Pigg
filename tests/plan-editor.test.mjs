import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../js/catalog.js';
import {targetFields,updateTarget,revisedPlanVersion,revisedPlanStructure} from '../js/plan-editor.js';
const press=catalog.find(e=>e.name==='Chest Press (Machine)'),carry=catalog.find(e=>e.name==='Suitcase Carry (Kettlebell)');
test('edit only selected fields and create a new immutable plan version',()=>{
 const target={exercise_id:press.id,target_sets:2,target_weight:45,weight_unit:'lb',target_reps:12,target_rep_range:[8,12],rest_seconds:90,notes:'keep',custom:{a:1}};
 const version={id:'v',plan_id:'p',name:'Day A',created_at:'2026-12-14T00:00:00Z',exercises:[target,{exercise_id:'row',target_sets:3}],notes:'plan'};
 const before=structuredClone(version);
 const updated=updateTarget(target,press,{target_weight:'40',rest_seconds:'150'});
 const result=revisedPlanVersion(version,0,updated,Date.parse(version.created_at));
 assert.equal(result.exercises[0].target_weight,40);assert.equal(result.exercises[0].rest_seconds,150);
 assert.deepEqual(result.exercises[0].custom,{a:1});assert.equal(result.exercises[0].notes,'keep');
 assert.deepEqual(result.exercises[1],version.exercises[1]);assert.notEqual(result.id,version.id);assert.ok(Date.parse(result.created_at)>Date.parse(version.created_at));assert.deepEqual(version,before);
 assert.equal(revisedPlanVersion(version,0,updateTarget(target,press,{})),null);
});
test('blank targets, zero rest, paired rep range and timed reserve semantics',()=>{
 const t={exercise_id:press.id,target_sets:2,target_weight:40,weight_unit:'lb',target_rep_range:[8,12],target_reps:10};
 const v=updateTarget(t,press,{target_weight:'',target_reps:'',range_min:'',range_max:'',rest_seconds:'0'});
 assert.equal(v.target_weight,null);assert.equal(v.target_reps,null);assert.equal(v.target_rep_range,null);assert.equal(v.rest_seconds,0);
 assert.throws(()=>updateTarget(t,press,{range_min:'12',range_max:'8'}),/次数范围/);
 assert.throws(()=>updateTarget(t,press,{target_sets:'0'}),/工作组/);
 const timed={exercise_id:carry.id,target_sets:2,target_duration:30};
 assert.ok(targetFields(carry,timed).some(f=>f.key==='target_time_in_reserve_seconds'));assert.ok(!targetFields(carry,timed).some(f=>f.key==='target_rir'));
 assert.equal(updateTarget(timed,carry,{target_time_in_reserve_seconds:'5'}).target_time_in_reserve_seconds,5);
 assert.throws(()=>updateTarget(timed,carry,{target_time_in_reserve_seconds:'2.5'}),/TIR/);
});

test('insert, reorder and delete planned exercises without mutating prior versions',()=>{
 const a={exercise_id:press.id,target_sets:2,target_weight:45,weight_unit:'lb',order:0,custom:{a:1}},b={exercise_id:'row',target_sets:3,order:1,rest_seconds:120};
 const base={id:'base',plan_id:'p',name:'Day A',created_at:'2026-12-14T00:00:00Z',exercises:[a,b],notes:'keep'};
 const before=structuredClone(base);
 const target={exercise_id:carry.id,target_sets:2,target_duration:30};
 const added=revisedPlanStructure(base,'insert',1,target);
 assert.deepEqual(added.exercises.map(e=>[e.exercise_id,e.order]),[[a.exercise_id,0],[carry.id,1],[b.exercise_id,2]]);
 assert.equal(added.exercises[1].target_duration,30);assert.equal(added.exercises[1].target_weight,undefined);assert.equal(added.notes,'keep');
 assert.deepEqual(added.exercises[0],a);assert.deepEqual(added.exercises[2],{...b,order:2});
 const moved=revisedPlanStructure(added,'up',1);
 assert.deepEqual(moved.exercises.map(e=>e.exercise_id),[carry.id,a.exercise_id,b.exercise_id]);
 assert.equal(revisedPlanStructure(moved,'up',0),null);
 const deleted=revisedPlanStructure(moved,'delete',0);
 assert.deepEqual(deleted.exercises,base.exercises);assert.deepEqual(base,before);
 assert.ok(Date.parse(deleted.created_at)>Date.parse(moved.created_at));
 const empty=revisedPlanStructure(revisedPlanStructure(base,'delete',1),'delete',0);
 assert.deepEqual(empty.exercises,[]);assert.equal(revisedPlanStructure(empty,'insert',0,target).exercises.length,1);
 assert.throws(()=>revisedPlanStructure(base,'insert',1,{exercise_id:carry.id,target_sets:0}),/工作组数/);
});
