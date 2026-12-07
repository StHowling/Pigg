import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../js/catalog.js';
import {seedData,startWorkout,makeInstance} from '../js/workout.js';
import {substitutionGroups} from '../js/substitution-groups.js';
import {alternativesFor,makeSubstitute,canSubstitute,substitutionPlanSlot,permanentSubstitutionVersion,planProjection} from '../js/substitutions.js';
import {hasPlanChanges,originalStructure,planVersionFromWorkout} from '../js/workout-plan.js';
const byName=n=>catalog.find(e=>e.name===n);
function fixture(){
 const d=seedData(),press=byName('Chest Press (Machine)'),row=byName('Seated Cable Row - V Grip (Cable)');
 d.plans.push({id:'p',archived:false});
 d.plan_versions.push({id:'v',plan_id:'p',name:'Day A',created_at:'2026-12-01T00:00:00Z',exercises:[{exercise_id:press.id,target_sets:2,warmup_sets:1,target_weight:60,weight_unit:'lb',target_reps:10,target_rep_range:[8,12],target_rir:2,rest_seconds:90},{exercise_id:row.id,target_sets:3,target_weight:80,weight_unit:'lb'}]});
 const w=startWorkout(d,'v');d.workouts.push(w);return {d,w,press,row};
}
test('curated group IDs exist; no fly as press alternative; archived excluded and equipment varied first',()=>{
 for(const g of substitutionGroups){assert.equal(new Set(g.exercise_ids).size,g.exercise_ids.length);for(const id of g.exercise_ids)assert.ok(catalog.some(e=>e.id===id),id);}
 const {d,press}=fixture(),list=alternativesFor(press,d.exercises);
 assert.equal(list[0].exercise.name,'Bench Press (Dumbbell)');
 assert.ok(list.some(x=>x.exercise.id==='pushup'));
 assert.ok(!list.some(x=>x.exercise.name.includes('Fly')));
 d.exercises.find(e=>e.id==='pushup').archived=true;
 assert.ok(!alternativesFor(press,d.exercises).some(x=>x.exercise.id==='pushup'));
});
test('session substitution preserves slot for generic sync, keeps actual ID and does not carry old weight',()=>{
 const {d,w,press}=fixture(),dest=byName('Bench Press (Dumbbell)'),original=structuredClone(d.plan_versions[0]);
 w.exercises[0]=makeSubstitute(d,w.exercises[0],dest);
 assert.equal(w.exercises[0].exercise_id,dest.id);
 assert.equal(w.exercises[0].sets.length,3);
 assert.equal(w.exercises[0].sets[1].weight,null);
 assert.equal(w.exercises[0].sets[1].rir,null);
 assert.equal(hasPlanChanges(d,w),false);
 w.exercises[0].sets.pop();
 assert.equal(hasPlanChanges(d,w),false);
 w.exercises.reverse();
 assert.equal(hasPlanChanges(d,w),true);
 const v=planVersionFromWorkout(d,w);
 assert.equal(v.exercises[1].exercise_id,press.id);
 assert.equal(v.exercises[1].target_weight,60);
 assert.equal(v.exercises[1].target_sets,2);
 assert.deepEqual(d.plan_versions[0],original);
});
test('permanent scope patches only matching plan slot, leaving unrelated edits independent',()=>{
 const {d,w,press,row}=fixture(),dest=byName('Bench Press (Dumbbell)'),original=structuredClone(d.plan_versions[0]);
 const first=w.exercises[0];w.exercises[1].sets.pop();
 const v=permanentSubstitutionVersion(d,w,first,dest);
 assert.equal(v.exercises[0].exercise_id,dest.id);
 assert.equal(v.exercises[0].target_weight,undefined);
 assert.deepEqual(v.exercises[1],original.exercises[1]);
 w.exercises[0]=makeSubstitute(d,first,dest,{scope:'plan'});
 d.plan_versions.push(v);w.plan_sync_version_id=v.id;w.plan_sync_structure=originalStructure(v);
 assert.equal(hasPlanChanges(d,w),true);
 assert.equal(w.plan_version_id,'v');
 assert.deepEqual(d.plan_versions[0],original);
});
test('second temporary substitution projects original slot; only destination history is reused',()=>{
 const {d,w,press}=fixture(),dest=byName('Bench Press (Dumbbell)'),next=byName('Converging Chest Press (Machine)');
 const historic=startWorkout(d);historic.status='finished';historic.started_at='2026-12-02T00:00:00Z';
 const e=makeInstance(dest,2);Object.assign(e.sets[0],{weight:25,reps:9,rir:1,completed:true});historic.exercises.push(e);d.workouts.push(historic);
 const a=makeSubstitute(d,w.exercises[0],dest);
 assert.equal(a.sets[1].weight,25);assert.equal(a.sets[1].rir,null);
 const b=makeSubstitute(d,a,next);
 assert.equal(b.sets[1].weight,null);assert.equal(b.substitution.events.length,2);
 assert.equal(planProjection(b).exercise_id,press.id);
});
test('partial completion and ambiguous or changed plans cannot be silently rewritten',()=>{
 const {d,w}=fixture(),dest=byName('Bench Press (Dumbbell)');
 w.exercises[0].sets[0].completed=true;assert.equal(canSubstitute(w.exercises[0]),false);
 assert.throws(()=>makeSubstitute(d,w.exercises[0],dest),/不能整体替代/);
 w.exercises[0].sets[0].completed=false;
 d.plan_versions[0].exercises.push(structuredClone(d.plan_versions[0].exercises[0]));
 assert.equal(substitutionPlanSlot(d,w,w.exercises[0]),null);
 d.plan_versions[0].exercises.pop();
 d.plan_versions.push({...structuredClone(d.plan_versions[0]),id:'v2',created_at:'2026-12-02T00:00:00Z'});
 assert.equal(substitutionPlanSlot(d,w,w.exercises[0]),null);
});
test('changing tracking type or laterality never transfers incompatible targets',()=>{
 const {d,w}=fixture(),ab=byName('Ab Wheel Rollout'),plank=byName('Plank');
 const e=makeInstance(ab,2);e.target={exercise_id:ab.id,target_sets:2,target_reps:10,target_rir:3};
 const result=makeSubstitute(d,e,plank);
 assert.equal(result.target.target_reps,undefined);
 assert.equal(result.sets[0].duration_seconds,null);
 assert.equal(result.sets[0].reps,null);
});
