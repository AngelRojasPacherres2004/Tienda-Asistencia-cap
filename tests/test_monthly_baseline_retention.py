import json,sys,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'piplines'))
import publicar_web_local as p
class MonthlyRetentionTest(unittest.TestCase):
 def test_keeps_latest_cutoff_per_month_and_current(self):
  def m(id,cutoff):return {'id':id,'cutoff':cutoff,'createdAt':cutoff,'files':{'ventas':{'parts':[{'path':f'local-processing-base/{id}/ventas/part-1'}]}}}
  items=[m('a','2026-11-10'),m('b','2026-11-30'),m('c','2026-12-01'),m('d','2026-12-21')]
  def load(url,key,path):return items[-1] if path.endswith('current.json') else next(x for x in items if path.endswith('/'+x['id']+'.json'))
  with patch.object(p,'load_json_object',side_effect=load),patch.object(p,'request',return_value=json.dumps([{'name':x['id']+'.json'} for x in items]).encode()),patch.object(p,'delete_object') as delete:
   self.assertEqual(p.cleanup_monthly_baselines('url','key'),2)
   paths=[call.args[2] for call in delete.call_args_list]
   self.assertTrue(any('/a/' in x for x in paths));self.assertFalse(any('/b/' in x or '/d/' in x for x in paths))
 def test_missing_current_stops_all_deletes(self):
  with patch.object(p,'load_json_object',return_value={'id':'missing'}),patch.object(p,'request',return_value=b'[]'),patch.object(p,'delete_object') as delete:
   with self.assertRaises(p.PublishLocalError):p.cleanup_monthly_baselines('url','key')
   delete.assert_not_called()
if __name__=='__main__':unittest.main()
