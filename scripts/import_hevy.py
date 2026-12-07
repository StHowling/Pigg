"""Convert a reviewed Hevy CSV mapping to LifeLog JSON. No network access."""
import argparse
import csv
import hashlib
import json
import math
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

def stable(prefix, value):
    return prefix + '_' + hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]

def convert(path, mapping, offset, date_format=None, timezone_name=None, catalog=None):
    data = {key: [] for key in ['profile','exercises','plans','plan_versions','workouts','settings']}
    report = {'success': 0, 'skipped': 0, 'conflicts': 0, 'failed': 0, 'warnings': []}
    sessions, exercises = {}, {}
    def stamp(raw):
        dt = datetime.strptime(raw, date_format) if date_format else datetime.fromisoformat(raw.replace('Z','+00:00'))
        if dt.tzinfo is None:
            if timezone_name:
                return dt.replace(tzinfo=ZoneInfo(timezone_name)).isoformat()
            if not offset: raise ValueError('naive timestamp requires --timezone-offset')
            sign = -1 if offset[0] == '-' else 1
            hours, minutes = map(int, offset[1:].split(':'))
            dt = dt.replace(tzinfo=timezone(sign * timedelta(hours=hours, minutes=minutes)))
        return dt.isoformat()
    with open(path, encoding='utf-8-sig', newline='') as handle:
        reader = csv.DictReader(handle)
        for field in ['name','started_at','ended_at','exercise']:
            if (mapping.get(field, {}).get('column') if isinstance(mapping.get(field), dict) else mapping.get(field)) not in (reader.fieldnames or []):
                raise ValueError(f'missing mapped column: {field}')
        for rownum, raw in enumerate(reader, 2):
            try:
                def get(key):
                    spec = mapping.get(key, '')
                    if isinstance(spec, dict):
                        if 'constant' in spec: return str(spec['constant'])
                        value = raw.get(spec.get('column', ''), '').strip()
                        if 'values' in spec: return str(spec['values'].get(value, value))
                        return str(float(value) * spec.get('scale', 1)) if value else ''
                    return raw.get(spec, '').strip()
                def number(key):
                    value = float(get(key)) if get(key) else None
                    if value is not None and not math.isfinite(value): raise ValueError(f'nonfinite {key}')
                    return value
                start, end = stamp(get('started_at')), stamp(get('ended_at'))
                workout_id = stable('hevy',get('workout_id') or [get('name'),start,end])
                if workout_id not in sessions:
                    sessions[workout_id]={'id':workout_id,'name':get('name'),'plan_version_id':None,'started_at':start,'ended_at':end,'status':'finished','notes':get('workout_notes'),'exercises':[],'source':{'provider':'hevy','original_id':get('workout_id') or None,'time_anomaly':datetime.fromisoformat(end)<datetime.fromisoformat(start),'timezone':timezone_name}}
                workout=sessions[workout_id]
                if (workout['started_at'],workout['ended_at'],workout['name'])!=(start,end,get('name')):
                    report['conflicts']+=1
                    raise ValueError('same source workout ID has conflicting metadata')
                name=get('exercise')
                if not name: raise ValueError('empty exercise name')
                weight,reps,duration,distance=number('weight'),number('reps'),number('duration_seconds'),number('distance_meters')
                if reps is not None and (not reps.is_integer() or reps < 0): raise ValueError('invalid reps')
                known=next((e for e in (catalog or []) if name in [e['name'],e.get('name_en'),*e.get('aliases',[])]),None)
                tracking=(known['tracking_type'] if known else get('tracking_type')) or ('distance_duration' if distance is not None and distance>0 else 'duration' if duration is not None and duration>0 and not reps else 'weight_reps' if weight is not None else 'bodyweight_reps')
                if tracking not in ('weight_reps','bodyweight_reps','duration','distance_duration'):raise ValueError('invalid explicit tracking_type')
                eid=known['id'] if known else stable('exercise',name)
                if eid in exercises and exercises[eid]['tracking_type']!=tracking: raise ValueError('conflicting tracking types; review source rows')
                exercises[eid]=known.copy() if known else {'id':eid,'name':name,'tracking_type':tracking,'laterality':'unknown','source':{'provider':'hevy','laterality_unknown':True}}
                if not workout['exercises'] or workout['exercises'][-1]['exercise_id']!=eid:
                    workout['exercises'].append({'id':stable('instance',[workout_id,len(workout['exercises']),eid]),'exercise_id':eid,'snapshot':exercises[eid].copy(),'sets':[],'skipped':False,'target':None})
                instance=workout['exercises'][-1]
                index=len(instance['sets'])
                if get('weight_unit') not in ('lb','kg'): raise ValueError('mapped weight_unit must be lb or kg')
                source={'provider':'hevy','row':rownum,'raw':raw,'rpe':number('rpe'),'original_id':get('set_id') or None}
                if duration is not None and duration<0:
                    report['warnings'].append(f'row {rownum}: negative duration retained in source.raw');duration=None
                if any(v is not None and v<0 for v in [weight,distance]):raise ValueError('negative weight/distance')
                set_type=get('set_type').lower()
                if set_type not in ('warmup','working','normal','w',''):raise ValueError('unrecognized set type; normalize mapping/source first')
                instance['sets'].append({'id':stable('set',[workout_id,instance['id'],index,raw]),'set_index':index,'set_type':'warmup' if set_type in ('warmup','w') else 'working','weight':weight,'weight_unit':get('weight_unit'),'reps':int(reps) if reps is not None else None,'rep_count_mode':'unknown','rir':None,'duration_seconds':duration,'distance_meters':distance,'side':None,'completed':True,'completed_at':None,'notes':get('set_notes') or None,'source':source})
                # Hevy may not provide per-set completion times. Session end is not an observed set time.
                instance['sets'][-1]['completed_at']=None
                instance['sets'][-1]['source']['completion_time_unknown']=True
                report['success']+=1
            except (ValueError,TypeError) as error:
                report['failed']+=1;report['warnings'].append(f'row {rownum}: {error}')
    data['exercises']=list(exercises.values());data['workouts']=list(sessions.values())
    return {'schema_version':'1.0','type':'analysis','data':data},report

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv');parser.add_argument('--mapping',required=True,help='JSON object mapping canonical fields to reviewed CSV headers')
    parser.add_argument('--timezone-offset',help='Explicit historical offset, e.g. -05:00 (use = for negative values)')
    parser.add_argument('--timezone');parser.add_argument('--catalog');parser.add_argument('--report');
    parser.add_argument('--date-format');parser.add_argument('--output',required=True)
    args=parser.parse_args()
    try:
        package,report=convert(args.csv,json.loads(Path(args.mapping).read_text(encoding='utf-8-sig')),args.timezone_offset,args.date_format,args.timezone,json.loads(Path(args.catalog).read_text(encoding='utf-8-sig'))['data']['exercises'] if args.catalog else None)
        print(json.dumps(report,ensure_ascii=False,indent=2))
        if args.report:Path(args.report).write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        if report['failed'] or report['conflicts']:return 1
        Path(args.output).write_text(json.dumps(package,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
        return 0
    except (ValueError,OSError) as error:
        print(str(error),file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
