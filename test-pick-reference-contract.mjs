import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {sequenceKey,sequenceRaceNumbers} from './src/pick-sequence-legs.js';
import {verifyReferenceFreeShape,forbidOfflineQualification} from './src/pick-reference-contract.js';
import {normalizePickTickets} from './src/pick-tickets.js';
import {publicPick} from './src/product-tab-content.js';
const rr=[1,3,5],p={name:'Synthetic Pick 3',start_race:1,end_race:5,leg_races:rr,pool_id:'synthetic-a',reference_state:'NO_REFERENCE',play_status:'PASS',unit_cents:50,minimum_total_cents:100,currency:'USD',tickets:[],race_fields:rr.map(race_number=>({race_number,programs:['1','2']})),review_probabilities:Object.fromEntries(rr.map(r=>[r,{'1':60,'2':40}])),builder:{enabled:true,minimum_verified:true,preview_only:false}};
verifyReferenceFreeShape(p,sequenceRaceNumbers(p));
const legacy={name:p.name,start_race:1,end_race:5,leg_races:rr,tickets:[{unit_cents:50}]};
assert.equal(sequenceKey(legacy),JSON.stringify([p.name,1,5,50,rr]));
assert.equal(sequenceKey(p),sequenceKey({...p,reference_state:'RECTANGLE',tickets:[{unit_cents:50}]}));
assert.notEqual(sequenceKey(p),sequenceKey({...p,pool_id:'synthetic-b'}));
assert.notEqual(sequenceKey(p),sequenceKey({...p,unit_cents:100}));
const faults=[x=>x.play_status='PLAY',x=>x.tickets=[{}],x=>x.hit_rate_display='0.0%',x=>x.minimum_total_cents=75,x=>x.unit_cents=0,x=>x.builder.preview_only=true,x=>x.builder.minimum_verified=false,x=>x.race_fields[0].programs=['1','1'],x=>x.review_probabilities['1']['1']=61,x=>x.reference_rebuilt=true,x=>x.pool_id='',x=>delete x.review_probabilities['3']];
for(const f of faults){const x=structuredClone(p);f(x);assert.throws(()=>verifyReferenceFreeShape(x,rr));}
for(const x of [{qualification_only:true},{release_eligible:false},{schema:'RR-PICK-Q2-WIRE'}])assert.throws(()=>forbidOfflineQualification(x));
assert.throws(()=>normalizePickTickets({schema_version:1,sequences:[p]}),/approved v2 receiver/);
assert.equal(publicPick({date:'2026-12-12',sequences:[p]}),null);
assert.equal(publicPick({date:'2026-12-12',sequences:[],qualification_only:true}),null);
// Exercise the actual browser script with minimal DOM; no network or production data.
class Element{
 constructor(){this.children=[];this.dataset={};this.attrs={};this.style={setProperty(){}};this.value='';}
 append(...x){this.children.push(...x)} replaceChildren(...x){this.children=x}
 setAttribute(k,v){this.attrs[k]=v} getAttribute(k){return this.attrs[k]} addEventListener(){}
}
const elements=new Map(),doc={createElement:()=>new Element(),querySelector:k=>{if(!elements.has(k))elements.set(k,new Element());return elements.get(k);}};
let js=fs.readFileSync(new URL('./public/assets/pick-tickets-dashboard.js',import.meta.url),'utf8');
assert.ok(js.includes(' load();\n})();'));
js=js.replace(' load();\n})();',` globalThis.testHooks={set(s,pending=false,locked=false){activeSeq=s;activeMode='rail';activeTier=0;E.date.value='2026-12-12';E.track.value='Synthetic';entries=[{card:{date:E.date.value,track:E.track.value,...(locked?{locked_history_keys:[sequenceKey(s)]}:{}),...(pending?{last_published_reference:{status:'UPDATE_PENDING'}}:{})}}];resetBuilder();},builderAllowed,resetBuilder,builderTotals,matchingSourceTicket,renderActive,build(){activeMode='builder';renderActive()},choose(){builderLegs.forEach(l=>l.programs=['1'])},sequenceKey};\n})();`);
const sandbox={document:doc,Intl,URLSearchParams,console};vm.createContext(sandbox);vm.runInContext(js,sandbox);
const hooks=sandbox.testHooks;
hooks.set(p);assert.equal(hooks.builderAllowed(),true);assert.equal(hooks.sequenceKey(p),sequenceKey(p));
assert.equal(hooks.builderTotals().combinations,0);assert.equal(hooks.builderTotals().unit_cents,50);assert.equal(hooks.matchingSourceTicket(),null);
hooks.renderActive();hooks.build();hooks.choose();assert.equal(hooks.builderTotals().total_cents,50);hooks.build();
const walk=e=>[e.textContent,...e.children.flatMap(walk)].filter(Boolean).join(' ');
assert.match(walk(elements.get('#rr-pt-current')),/Below the official ticket minimum/);
hooks.set({...p,currency:null});assert.equal(hooks.builderAllowed(),false);hooks.renderActive();
hooks.set({...p,builder:{...p.builder,preview_only:true}});assert.equal(hooks.builderAllowed(),false);hooks.renderActive();
hooks.set(p,true);hooks.build();assert.match(walk(elements.get('#rr-pt-current')),/Selections are being updated/);
hooks.set(p,false,true);assert.equal(hooks.builderAllowed(),false);hooks.build();assert.match(walk(elements.get('#rr-pt-current')),/Previously issued sequence/);assert.match(walk(elements.get('#rr-pt-current')),/No Rail & Rye reference was issued/);
console.log('REFERENCE_FREE_CONTRACT_AND_DASHBOARD_PASS');
