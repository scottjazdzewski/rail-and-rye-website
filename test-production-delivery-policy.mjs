import assert from 'node:assert/strict';
import {requiresFinishedDelivery,LEGACY_FORWARD_HOLD} from './src/production-delivery-policy.js';
import {handleAdminPickTickets} from './src/pick-tickets.js';
assert.equal(requiresFinishedDelivery('2026-12-03'),false);
for(const d of ['2026-12-04','2026-12-31','2027-01-01'])assert.equal(requiresFinishedDelivery(d),true);
assert.equal(requiresFinishedDelivery(null),false);
// A real legacy endpoint must reject a forward edition before touching storage.
const date='2026-12-04',field=[1,2,3].map(race_number=>({race_number,programs:['1','2']}));
const card={schema_version:1,product_type:'pick_tickets',date,track:'Synthetic QA Track',revision:1,status:'initial_current',formula_version:'V3.4-TRI-ONLY-LENGTH-SENSITIVE-TRIAL-A',source_input_sha256:'a'.repeat(64),sequences:[{name:'Pick 3',start_race:1,end_race:3,play_status:'PASS',hit_rate_display:'21.6%',race_fields:field,review_probabilities:Object.fromEntries(field.map(f=>[String(f.race_number),{'1':60,'2':40}])),tickets:[{role:'BEST_POSSIBLE',title:'Test',unit_cents:50,combinations:1,total_cents:50,hit_rate_display:'21.6%',legs:field.map(f=>({race_number:f.race_number,programs:['1']}))}]}]};
const noStorage=new Proxy({}, {get(){throw Error('Storage must not be called');}});
const response=await handleAdminPickTickets(new Request('https://internal.invalid/api/admin/pick-tickets',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(card)}),{CARDS_BUCKET:noStorage});
assert.equal(response.status,409);assert.equal((await response.json()).error,LEGACY_FORWARD_HOLD);
console.log('FORWARD_LEGACY_WRITE_GATE_PASS');
