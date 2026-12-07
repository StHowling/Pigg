import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,exerciseLabel} from '../js/catalog.js';
import {mergeData} from '../js/validation.js';
import {seedData} from '../js/workout.js';
test('catalog has stable unique IDs and bilingual names',()=>{assert.equal(catalog.length,37);assert.equal(new Set(catalog.map(e=>e.id)).size,37);for(const e of catalog){assert.ok(e.name_zh);assert.ok(e.name_en);assert.ok(exerciseLabel(e).includes(' / '));}assert.equal(catalog.find(e=>e.name==='Dumbbell Row').id,'row');});
test('older minimal exercise definitions do not conflict with enriched catalog',()=>{const old=seedData();const incoming=structuredClone(old);incoming.exercises=[{id:'row',name:'Dumbbell Row',tracking_type:'weight_reps',laterality:'unilateral',archived:false}];assert.deepEqual(mergeData(old,incoming).exercises,old.exercises);incoming.exercises[0].tracking_type='duration';assert.throws(()=>mergeData(old,incoming),/冲突/);});
test('old snapshots gain bilingual display without mutation',()=>{const snapshot={id:'row',name:'Dumbbell Row'};assert.ok(exerciseLabel(snapshot).includes('单臂哑铃划船'));assert.deepEqual(snapshot,{id:'row',name:'Dumbbell Row'});});
