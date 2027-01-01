"""Synthetic regression checks; no live service or private card data."""
import json,subprocess,unittest
from complete_native_pick_menus import fields
def e(p,h,prob,trainer='T',ml='2/1'):
    return {'program_number':p,'horse_name':h,'win_probability_exact':prob,'trainer':trainer,'morning_line':ml}
def card(entries):
    return {'track_name':'Example Track','race_date':'2027-01-01','races':[{'race_number':r,'entries':entries if r==2 else [e('2','Two',60),e('3','Three',40)],'timeform_wagers':'$1 Pick 3 (Races 1-3)' if r==1 else '', 'post_time_et':'1:00 PM'} for r in range(1,4)]}
class Test(unittest.TestCase):
    def test_coupled_and_unrelated_fields(self):
        c=card([e('1','A',30),e('1A','B',30),e('3','C',40)])
        self.assertEqual(fields(c,c)['2'],{'1':'60','3':'40'})
        self.assertEqual(fields(c,c)['3'],{'2':'60','3':'40'})
    def test_scratched_root(self):
        o=card([e('1','A',30),e('1A','B',30),e('3','C',40)])
        c=card([e('1A','B',60),e('3','C',40)])
        self.assertEqual(fields(c,o)['2'],{'1':'60','3':'40'})
    def test_unverified_suffix_never_invented(self):
        c=card([e('1','A',30),e('1A','B',30,'Other'),e('3','C',40)])
        self.assertIn('1A',fields(c,c)['2'])
        self.assertEqual(fields(c,c)['1'],{'2':'60','3':'40'})
    def test_nonconsecutive_renderer(self):
        c=card([e('1','A',30),e('1A','B',30),e('3','C',40)])
        c['races'][0]['timeform_wagers']='$3 Tropical Turf Pick 3 (Races 1, 3, 5)'
        c['races'][1]['race_number']=3;c['races'][2]['race_number']=5
        row={'name':'Tropical Turf Pick 3','races':[1,3,5],'unit_cents':300,'unit_basis':'PRINTED_EXPLICIT','minimum_total_cents':300,'minimum_verified':False,'play_status':'PASS','printed_span':c['races'][0]['timeform_wagers'],'explicit_nonconsecutive':True,'ticket':{'legs':[{'race':r,'programs':[p],'coverage':'0.6'} for r,p in [(1,'2'),(3,'1'),(5,'2')]],'combinations':1,'cost_cents':300,'projected_hit_rate':'0.216'}}
        p={'status':'VERIFIED_NATIVE_MENU_COMPLETION_V1','date':c['race_date'],'track':c['track_name'],'rows':[row],'counts':{'recovered_sequences':1}}
        subprocess.run(['node','--input-type=module','-e',"""import {validateMenuCompletion} from './src/native-menu-completion.js';import {customerReference} from './src/native-minimum-pick.js';const a=[];for await(const v of process.stdin)a.push(v);const q=JSON.parse(Buffer.concat(a));const v=validateMenuCompletion(q.p,q.c,q.c,[],customerReference);if(v.sequences[0].leg_races.join(',')!=='1,3,5')throw Error('Incorrect explicit legs');q.p.rows[0].races=[1,3,4];let rejected=false;try{validateMenuCompletion(q.p,q.c,q.c,[],customerReference)}catch{rejected=true}if(!rejected)throw Error('Unprinted legs accepted');"""],input=json.dumps({'p':p,'c':c}).encode(),check=True)
    def test_actual_customer_reader(self):
        c=card([e('1','A',30),e('1A','B',30),e('3','C',40)])
        row={'name':'Pick 3','races':[1,2,3],'unit_cents':100,'unit_basis':'PRINTED_EXPLICIT','minimum_total_cents':100,'minimum_verified':False,'play_status':'PASS','printed_span':'$1 Pick 3 (Races 1-3)','ticket':{'legs':[{'race':r,'programs':[p],'coverage':'0.6'} for r,p in [(1,'2'),(2,'1'),(3,'2')]],'combinations':1,'cost_cents':100,'projected_hit_rate':'0.216'}}
        p={'status':'VERIFIED_NATIVE_MENU_COMPLETION_V1','date':c['race_date'],'track':c['track_name'],'rows':[row],'counts':{'recovered_sequences':1}}
        subprocess.run(['node','--input-type=module','-e',"""import {validateMenuCompletion} from './src/native-menu-completion.js';import {customerReference} from './src/native-minimum-pick.js';const a=[];for await(const v of process.stdin)a.push(v);const q=JSON.parse(Buffer.concat(a));const v=validateMenuCompletion(q.p,q.c,q.c,[],customerReference);if(v.sequences.length!==1||v.sequences[0].tickets[0].legs[1].programs[0]!=='1')throw Error('Bad coupled result');let fail=false;try{validateMenuCompletion(q.p,q.c,q.c,q.p.rows,customerReference)}catch{fail=true}if(!fail)throw Error('Duplicate accepted');"""],input=json.dumps({'p':p,'c':c}).encode(),check=True)
if __name__=='__main__':unittest.main()
