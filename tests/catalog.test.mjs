import {readFileSync} from 'node:fs';
import {validateSchema} from '../js/schema.js';
import {businessErrors} from '../js/business.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,exerciseLabel} from '../js/catalog.js';
import {mergeData} from '../js/validation.js';
import {seedData} from '../js/workout.js';
test('catalog has stable unique IDs and bilingual names',()=>{assert.equal(catalog.length,121);assert.equal(new Set(catalog.map(e=>e.id)).size,catalog.length);for(const e of catalog){assert.ok(e.name_zh);assert.ok(e.name_en);assert.ok(exerciseLabel(e).includes(' / '));}assert.equal(catalog.find(e=>e.name==='Dumbbell Row').id,'row');});
test('older minimal exercise definitions do not conflict with enriched catalog',()=>{const old=seedData();const incoming=structuredClone(old);incoming.exercises=[{id:'row',name:'Dumbbell Row',tracking_type:'weight_reps',laterality:'unilateral',archived:false}];assert.deepEqual(mergeData(old,incoming).exercises,old.exercises);incoming.exercises[0].tracking_type='duration';assert.throws(()=>mergeData(old,incoming),/冲突/);});
test('old snapshots gain bilingual display without mutation',()=>{const snapshot={id:'row',name:'Dumbbell Row'};assert.ok(exerciseLabel(snapshot).includes('单臂哑铃划船'));assert.deepEqual(snapshot,{id:'row',name:'Dumbbell Row'});});

test('exported exercise library matches catalog and validates',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../examples/exercise_library.json',import.meta.url),'utf8'));
  const schema=JSON.parse(readFileSync(new URL('../schemas/data.schema.json',import.meta.url),'utf8'));
  assert.deepEqual(pkg.data.exercises,catalog);
  assert.deepEqual(validateSchema(pkg,schema),[]);
  assert.deepEqual(businessErrors(pkg.data),[]);
});
test('catalog aliases identify only one exercise and new entries are recordable',()=>{
  const names=new Map();
  for(const e of catalog){
    for(const a of [e.name,e.name_en,e.name_zh,...e.aliases]){
      const key=a.trim().toLowerCase();
      assert.ok(!names.has(key)||names.get(key)===e.id,key);
      names.set(key,e.id);
    }
  }
  for(const [name,type,laterality,weighted] of [
    ['Ab Wheel Rollout','bodyweight_reps','bilateral',false],
    ['Swiss Ball Rollout','bodyweight_reps','bilateral',false],
    ['Converging Chest Press (Machine)','weight_reps','bilateral',false],
    ['Pallof Hold (Cable)','duration','unilateral',true],
    ["Farmer's Carry (Dumbbell)",'duration','bilateral',true],
    ['Chest Press (Machine)','weight_reps','bilateral',false],
    ['Incline Treadmill Walk','distance_duration','bilateral',false]
  ]){
    const e=catalog.find(e=>e.name===name);
    assert.ok(e,name);
    assert.equal(e.tracking_type,type);
    assert.equal(e.laterality,laterality);
    assert.equal(!!e.record_weight,weighted);
  }
});
