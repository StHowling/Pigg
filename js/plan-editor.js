import {id} from './workout.js';
import {reserveKind} from './workout-review.js';
import {exerciseLabel} from './catalog.js';
import {canonical} from './validation.js';

// The editor exposes common parameters only. Unexposed metadata and unchanged
// optional properties retain their original representation.
export function targetFields(exercise, target, defaultUnit='lb') {
  const fields=[
    {key:'target_sets',label:'工作组数',type:'number',min:1,step:1,required:true,value:target.target_sets},
    {key:'warmup_sets',label:'热身组数',type:'number',min:0,step:1,value:target.warmup_sets}
  ];
  if(exercise.tracking_type==='weight_reps'||exercise.record_weight){
    fields.push({key:'target_weight',label:'目标重量'+(exercise.weight_basis==='plates_total_excluding_sled'?'（挂片总重，不含滑架）':exercise.weight_basis==='selected_stack'?'（配重刻度）':['dumbbell','kettlebell'].includes(exercise.equipment)?'（单只）':''),type:'number',min:0,step:'any',value:target.target_weight});
    fields.push({key:'weight_unit',label:'重量单位',type:'select',options:[['lb','lb'],['kg','kg']],value:target.weight_unit||defaultUnit});
  }
  if(['weight_reps','bodyweight_reps'].includes(exercise.tracking_type)){
    const per=exercise.laterality==='unilateral'?'（每侧）':'';
    fields.push({key:'target_reps',label:'预填次数'+per,type:'number',min:1,step:1,value:target.target_reps},
      {key:'range_min',label:'次数下限'+per,type:'number',min:1,step:1,value:target.target_rep_range?.[0]},
      {key:'range_max',label:'次数上限'+per,type:'number',min:1,step:1,value:target.target_rep_range?.[1]});
  }else{
    fields.push({key:'target_duration',label:'目标时长（秒）'+(exercise.laterality==='unilateral'?' / 侧':''),type:'number',min:1,step:'any',value:target.target_duration});
  }
  const kind=reserveKind(exercise);
  if(kind==='rir')fields.push({key:'target_rir',label:'目标 RIR',type:'select',options:[['','未指定'],...['0','1','2','3','4','5+'].map(x=>[x,x])],value:target.target_rir});
  if(kind==='tir')fields.push({key:'target_time_in_reserve_seconds',label:'目标 TIR（剩余秒数）',type:'number',min:0,step:1,value:target.target_time_in_reserve_seconds});
  fields.push({key:'rest_seconds',label:'组间休息（秒）',type:'number',min:0,max:86400,step:'any',value:target.rest_seconds},
    {key:'notes',label:'动作备注',type:'textarea',value:target.notes});
  return fields;
}
const asText=v=>v==null?'':String(v);
export function updateTarget(target, exercise, values, defaultUnit='lb'){
  const fields=targetFields(exercise,target,defaultUnit);
  const next=structuredClone(target);
  for(const field of fields){
    const k=field.key;
    if(!Object.hasOwn(values,k)||k==='range_min'||k==='range_max')continue;
    const raw=String(values[k]).trim();
    if(field.type==='number'){
      if(!raw){if(field.required)throw Error(field.label+'必填');}
      else{
        const n=Number(raw);
        if(!Number.isFinite(n)||n<field.min||field.max!=null&&n>field.max||field.step===1&&!Number.isInteger(n))throw Error(field.label+'无效');
      }
    }
    if(field.type==='select'&&!field.options.some(([v])=>v===raw))throw Error(field.label+'无效');
    if(raw===asText(field.value).trim())continue;
    if(k==='notes')next[k]=String(values[k]);
    else if(!raw){if(k==='warmup_sets')delete next[k];else next[k]=null;}
    else if(k==='weight_unit')next[k]=raw;
    else if(k==='target_rir')next[k]=raw==='5+'?raw:Number(raw);
    else next[k]=Number(raw);
  }
  const min=String(values.range_min??asText(target.target_rep_range?.[0])).trim(),max=String(values.range_max??asText(target.target_rep_range?.[1])).trim();
  if(fields.some(f=>f.key==='range_min')&&(min!==asText(target.target_rep_range?.[0])||max!==asText(target.target_rep_range?.[1]))){
    if(!min&&!max)next.target_rep_range=null;
    else if(!min||!max||!Number.isInteger(Number(min))||!Number.isInteger(Number(max))||Number(min)<1||Number(max)<Number(min))throw Error('次数范围必须同时填写有效的上下限，且下限不得高于上限');
    else next.target_rep_range=[Number(min),Number(max)];
  }
  if(next.target_weight!=null&&!next.weight_unit)next.weight_unit=values.weight_unit||defaultUnit;
  return next;
}
export function revisedPlanVersion(base,index,target,now=Date.now()){
  if(!Number.isInteger(index)||index<0||index>=base.exercises.length)throw Error('计划动作不存在');
  if(canonical(base.exercises[index])===canonical(target))return null;
  const next=structuredClone(base);
  next.id=id();
  next.created_at=new Date(Math.max(now,Date.parse(base.created_at)+1)).toISOString();
  next.exercises[index]=structuredClone(target);
  return next;
}

// Structural edits use array position as the source of truth. If an existing
// plan carries explicit order metadata, keep it consistent with that position.
export function revisedPlanStructure(base,operation,index,target=null,now=Date.now()){
  const exercises=structuredClone(base.exercises),length=exercises.length;
  if(!Number.isInteger(index)||index<0||index>(operation==='insert'?length:length-1))throw Error('计划动作位置无效');
  if(operation==='insert'){
    if(!target||typeof target.exercise_id!=='string'||!target.exercise_id||!Number.isInteger(target.target_sets)||target.target_sets<1)throw Error('新增动作必须指定动作和工作组数');
    exercises.splice(index,0,structuredClone(target));
  }else if(operation==='delete'){
    exercises.splice(index,1);
  }else if(operation==='up'||operation==='down'){
    const to=index+(operation==='up'?-1:1);
    if(to<0||to>=length)return null;
    [exercises[index],exercises[to]]=[exercises[to],exercises[index]];
  }else throw Error('未知计划编排操作');
  if(base.exercises.some(e=>Object.hasOwn(e,'order')))exercises.forEach((e,i)=>{e.order=i;});
  if(canonical(exercises)===canonical(base.exercises))return null;
  return {...structuredClone(base),id:id(),created_at:new Date(Math.max(now,Date.parse(base.created_at)+1)).toISOString(),exercises};
}

// Form is deliberately local to the dialog: no workout is created or mutated,
// and no writes occur before Save. Validation errors leave the form intact.
export function editPlannedExercise(exercise,target,{defaultUnit='lb',onSave,title='修改动作目标'}={}){
  if(document.getElementById('plan-target-editor'))return Promise.resolve(false);
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.id='plan-target-editor';dialog.setAttribute('aria-labelledby','plan-target-title');
    const h=document.createElement('h2');h.id='plan-target-title';h.textContent=title;
    const name=document.createElement('p');name.textContent=exerciseLabel(exercise);
    const hint=document.createElement('p');hint.textContent='留空表示未指定；次数范围只作参考，预填次数可单独设置。休息留空使用默认值，0 表示不自动计时。改单位不会自动换算重量。';
    const form=document.createElement('form'),grid=document.createElement('div');grid.className='plan-target-grid';
    for(const field of targetFields(exercise,target,defaultUnit)){
      const label=document.createElement('label');label.textContent=field.label;
      const input=document.createElement(field.type==='select'?'select':field.type==='textarea'?'textarea':'input');input.name=field.key;
      if(field.type==='number'){input.type='number';input.min=field.min;input.step=field.step;input.inputMode=field.step===1?'numeric':'decimal';if(field.max!=null)input.max=field.max;if(field.required)input.required=true;}
      if(field.type==='select')for(const [value,text] of field.options)input.add(new Option(text,value));
      if(field.type==='textarea'){input.rows=3;label.className='plan-target-notes';}
      input.value=asText(field.value);
      label.append(input);grid.append(label);
    }
    const feedback=document.createElement('p');feedback.setAttribute('role','alert');feedback.className='plan-target-error';
    const save=document.createElement('button');save.type='submit';save.className='primary';save.textContent='保存计划新版本';
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';
    form.append(grid,feedback,save,cancel);dialog.append(h,name,hint,form);
    let busy=false,settled=false;
    const finish=value=>{if(settled)return;settled=true;dialog.close();dialog.remove();resolve(value);};
    cancel.onclick=()=>{if(!busy)finish(false);};
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)finish(false);});
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy)return;
      try{
        feedback.textContent='';const values=Object.fromEntries(new FormData(form));
        const updated=updateTarget(target,exercise,values,defaultUnit);
        busy=true;save.disabled=true;cancel.disabled=true;
        await onSave(updated);finish(true);
      }catch(e){feedback.textContent=e.message||String(e);}
      finally{busy=false;save.disabled=false;cancel.disabled=false;}
    });
    document.body.append(dialog);dialog.showModal();
  });
}
