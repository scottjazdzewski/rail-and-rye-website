import fs from 'node:fs';import assert from 'node:assert/strict';
import {readPublishedPickTicketCards} from '../src/pick-tickets.js';
import {publicPick} from '../src/product-tab-content.js';
const {date,objects}=JSON.parse(fs.readFileSync(0,'utf8'));
const env=o=>({CARDS_BUCKET:{get:async k=>o[k]?{customMetadata:o[k].md,text:async()=>o[k].raw}:null,list:async({prefix})=>({objects:Object.keys(o).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})}});
const current=(await readPublishedPickTicketCards(env(objects),date)).map(publicPick).filter(Boolean);
assert.equal(current.length,4);assert.equal(current.reduce((n,c)=>n+c.sequences.length,0),32);
const pending=structuredClone(objects);
for(const [k,v] of Object.entries(pending))if(k.startsWith('projections/qa/'+date+'/final-fields/')){v.raw=JSON.stringify({...JSON.parse(v.raw),status:'PENDING',latest_notice_sha256:'0'.repeat(64)});v.md.customer_publish_approved='false';}
const retained=(await readPublishedPickTicketCards(env(pending),date)).map(publicPick).filter(Boolean);
assert.equal(retained.length,4);assert.equal(retained.reduce((n,c)=>n+c.sequences.length,0),32);
for(const c of retained){const key='racing-intelligence/product-tabs/pick-tickets/'+date+'/'+c.track.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.json';if(JSON.parse(objects[key].raw).status==='scratch_updated')assert.equal(c.last_published_reference?.status,'UPDATE_PENDING');}
const k=Object.keys(pending).find(k=>k.startsWith('racing-intelligence/product-tabs/pick-tickets/'+date+'/')&&JSON.parse(pending[k].raw).status==='scratch_updated');assert.ok(k);
const damaged=structuredClone(pending);damaged[k].md.content_sha256='0'.repeat(64);
assert.equal((await readPublishedPickTicketCards(env(damaged),date)).length,3);
console.log('PICK_CONTINUITY_PASS current 32/32 pending 32/32 corrupt edition rejected');
