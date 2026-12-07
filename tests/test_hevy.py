import csv
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('hevy',Path(__file__).parents[1]/'scripts/import_hevy.py')
hevy=importlib.util.module_from_spec(spec);spec.loader.exec_module(hevy)
class MigrationTests(unittest.TestCase):
 def fixture(self,root):
  path=Path(root)/'synthetic.csv'
  columns=['name','start','end','exercise','weight','reps','duration','rpe']
  with path.open('w',newline='',encoding='utf-8') as f:
   writer=csv.DictWriter(f,fieldnames=columns);writer.writeheader();writer.writerow(dict(name='Synthetic workout',start='2026-12-01T10:00:00',end='2026-12-01T11:00:00',exercise='Row',weight=25,reps=12,duration=-30,rpe=8))
  mapping={'name':'name','started_at':'start','ended_at':'end','exercise':'exercise','weight':'weight','reps':'reps','duration_seconds':'duration','rpe':'rpe','weight_unit':{'constant':'lb'}}
  return path,mapping
 def test_preserves_unknowns_raw_rpe_and_is_deterministic(self):
  with tempfile.TemporaryDirectory() as root:
   path,mapping=self.fixture(root);a,report=hevy.convert(path,mapping,'-05:00');b,_=hevy.convert(path,mapping,'-05:00')
   self.assertEqual(a,b);self.assertEqual(report['failed'],0);s=a['data']['workouts'][0]['exercises'][0]['sets'][0]
   self.assertIsNone(s['rir']);self.assertIsNone(s['completed_at']);self.assertIsNone(s['duration_seconds']);self.assertEqual(s['source']['raw']['duration'],'-30');self.assertEqual(s['source']['rpe'],8);self.assertEqual(s['rep_count_mode'],'unknown');self.assertEqual(a['data']['exercises'][0]['laterality'],'unknown')
 def test_missing_timezone_is_reported_not_guessed(self):
  with tempfile.TemporaryDirectory() as root:
   path,mapping=self.fixture(root);_,report=hevy.convert(path,mapping,None);self.assertEqual(report['failed'],1)
 def test_named_timezone_applies_daylight_saving(self):
  with tempfile.TemporaryDirectory() as root:
   path,mapping=self.fixture(root)
   for month,offset in [('01','-05:00'),('07','-04:00')]:
    source=path.read_text(encoding='utf-8').replace('2026-12-01',f'2026-{month}-01')
    path.write_text(source,encoding='utf-8')
    package,report=hevy.convert(path,mapping,None,timezone_name='America/Indiana/Indianapolis')
    self.assertEqual(report['failed'],0);self.assertTrue(package['data']['workouts'][0]['started_at'].endswith(offset))
    path,mapping=self.fixture(root)
if __name__=='__main__':unittest.main()
