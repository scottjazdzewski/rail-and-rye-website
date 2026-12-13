// Generic independent wire/source/revision preflight. No private constructor or publication authority.
// This is deliberately NOT wired to a production write path. Caller must obtain the control hash
// from the existing authenticated controller; never from the submitted candidate or its metadata.
import {explicitPoolIdentity,verifyReferenceFreeShape,forbidOfflineQualification} from './pick-reference-contract.js';
import {sequenceRaceNumbers} from './pick-sequence-legs.js';
const need=(ok,m)=>{if(!ok)throw Error('Pick V2 preflight: '+m)};
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const same=(a,b)=>stable(a)===stable(b);
const ranks={PASS:0,CONDITIONAL:1,PLAY:2};
const key=s=>JSON.stringify(explicitPoolIdentity(s,sequenceRaceNumbers(s)));
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const instant=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const easternDate=x=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(x)).map(z=>[z.type,z.value]));return p.year+'-'+p.month+'-'+p.day;};
const scope=(c,e)=>c.date===e.date&&c.track===e.track&&c.revision===e.revision;
function checkFields(s,rr){
 need(Array.isArray(s.race_fields)&&s.race_fields.length===rr.length&&s.review_probabilities&&Object.keys(s.review_probabilities).length===rr.length,'field inventory');
 for(const [i,r] of rr.entries()){
  const f=s.race_fields[i],p=s.review_probabilities[String(r)];
  need(f?.race_number===r&&Array.isArray(f.programs)&&f.programs.length>0&&new Set(f.programs).size===f.programs.length&&p&&Object.keys(p).length===f.programs.length,'field identity');
  need(f.programs.every(k=>typeof k==='string'&&k.length&&Object.hasOwn(p,k)&&typeof p[k]==='number'&&Number.isFinite(p[k])&&p[k]>=0&&p[k]<=100),'runner probability');
  // Qualification uses the measured representation bound; individual PWIN is never normalized.
  const sum=f.programs.reduce((a,k)=>a+p[k],0),slack=2*(f.programs.length+3)*2**-46;
  need(Math.abs(sum-100)<=slack,'probability mass');
 }
}
function checkSequence(s,e){
 const rr=sequenceRaceNumbers(s);
 need(key(s)===key(e)&&same(s.race_fields,e.race_fields)&&same(s.review_probabilities,e.review_probabilities),'independent menu/field mismatch');
 need(s.currency===e.currency&&['USD','CAD'].includes(s.currency)&&s.minimum_total_cents===e.minimum_total_cents&&Number.isSafeInteger(s.minimum_total_cents)&&s.minimum_total_cents>=s.unit_cents&&s.minimum_total_cents%s.unit_cents===0,'denomination/minimum/currency');
 need(s.post_time_utc===e.post_time_utc&&instant(s.post_time_utc),'official post');
 need(Object.hasOwn(ranks,s.play_status)&&Object.hasOwn(ranks,e.maximum_status)&&ranks[s.play_status]<=ranks[e.maximum_status],'status ceiling');
 need(!s.reference_rebuilt&&!s.historical_reference,'unauthorized reference fallback');
 checkFields(s,rr);
 need(s.builder?.enabled===true&&s.builder?.minimum_verified===true&&s.builder?.preview_only===false,'builder authority');
 if(s.reference_state==='NO_REFERENCE'){verifyReferenceFreeShape(s,rr);return;}
 need(s.reference_state==='RECTANGLE'&&s.play_status!=='PASS'&&Array.isArray(s.tickets)&&s.tickets.length===1,'reference state');
 const t=s.tickets[0];need(t.role==='BEST_POSSIBLE'&&t.unit_cents===s.unit_cents&&Array.isArray(t.legs)&&t.legs.length===rr.length,'rectangle');
 let n=1,h=1,joint=1,all=true;
 for(const [i,l] of t.legs.entries()){
  const f=s.race_fields[i],p=s.review_probabilities[String(rr[i])];
  const ranked=Object.keys(p).sort((a,b)=>p[b]-p[a]||(a<b?-1:a>b?1:0));
  need(l.race_number===rr[i]&&Array.isArray(l.programs)&&l.programs.length>0&&l.programs.length<=ranked.length&&l.programs.every((k,q)=>k===ranked[q]&&p[k]>0),'ranked positive selections');
  const full=l.programs.length===ranked.length,m=full?100:l.programs.reduce((a,k)=>a+p[k],0);
  need(m>=40&&m<=100&&!(rr.length>=5&&l.programs.length>1&&m<50),'coverage floor');
  if(l.programs.length===1&&!full){const [min,gap]={3:[40,12],4:[45,15],5:[50,20],6:[50,20]}[rr.length];need(m>=min&&m-p[ranked[1]]>=gap,'single eligibility');joint*=m/100;}
  all=all&&full;n*=l.programs.length;h*=m/100;
 }
 need(!all&&(rr.length<5||joint>=.4),'all-field or joint-single restriction');
 need(Number.isSafeInteger(n)&&Number.isSafeInteger(n*s.unit_cents)&&t.combinations===n&&t.total_cents===n*s.unit_cents&&t.total_cents>=s.minimum_total_cents,'ticket cost');
 need(typeof t.hit_rate_display==='string'&&/^\d{1,3}\.\d%$/.test(t.hit_rate_display)&&s.hit_rate_display===t.hit_rate_display&&Math.abs(parseFloat(t.hit_rate_display)-100*h)<=.050000001,'hit display');
}
// Only an independently supplied source/control object may specify expected fields, pool menu,
// policy version, notice and parent. This generic validator is not independent construction replay.
export async function preflightReferenceEdition(raw,control,{date,track,revision,now=Date.now()}){
 need(typeof raw==='string'&&control&&validDate(date)&&typeof track==='string'&&track.length&&Number.isSafeInteger(revision)&&revision>0,'context');
 const c=forbidOfflineQualification(JSON.parse(raw));
 need(c.schema_version===2&&c.product_type==='pick_tickets'&&scope(c,{date,track,revision})&&scope(control,c),'edition scope');
 need(control.kind==='RR_PICK_V2_PREFLIGHT_CONTROL'&&control.publication_qualified===true&&control.private_replay_verified===true&&control.policy===c.formula_version&&isHash(control.policy_sha256)&&control.policy_sha256===c.policy_sha256,'policy/replay');
 for(const k of ['source_sha256','notice_sha256','tri_sha256','f4_sha256','private_audit_sha256'])need(isHash(control[k])&&c[k]===control[k],'binding '+k);
 need(isHash(control.candidate_sha256)&&await sha(raw)===control.candidate_sha256,'candidate bytes');
 need(instant(control.checked_at)&&instant(control.valid_until)&&Date.parse(control.checked_at)<=now&&now-Date.parse(control.checked_at)<=60000&&now<Date.parse(control.valid_until),'fresh external control');
 need(['morning','scratch','correction'].includes(c.mode)&&c.mode===control.mode,'mode');
 if(c.mode==='morning')need(c.parent_sha256===null&&control.parent_sha256===null&&control.unissued_morning_verified===true,'unissued morning');
 else need(isHash(c.parent_sha256)&&c.parent_sha256===control.parent_sha256&&control.parent_revision===revision-1,'issued parent');
 need(Array.isArray(c.sequences)&&Array.isArray(control.expected_sequences)&&c.sequences.length>0&&c.sequences.length===control.expected_sequences.length,'complete menu');
 const expected=new Map(control.expected_sequences.map(s=>[key(s),s]));need(expected.size===control.expected_sequences.length,'duplicate expected menu');
 const seen=new Set(),shared=new Map();
 for(const s of c.sequences){
  const k=key(s),e=expected.get(k);need(e&&!seen.has(k),'duplicate or unknown pool');seen.add(k);
  checkSequence(s,e);need(easternDate(s.post_time_utc)===date,'post date');
  if(c.mode==='morning')need(Date.parse(s.post_time_utc)-now>=60000,'morning post guard');
  else if(e.change_allowed!==true)need(isHash(e.prior_sequence_sha256)&&await sha(stable(s))===e.prior_sequence_sha256,'locked sequence changed');
  else need(Date.parse(s.post_time_utc)-now>=60000,'started sequence change');
  for(const f of s.race_fields){const p=s.review_probabilities[String(f.race_number)];if(shared.has(f.race_number))need(same(shared.get(f.race_number),p),'shared field drift');else shared.set(f.race_number,p);}
 }
 return {preflight_only:true,publication_eligible:false,date,track,revision,menu_count:seen.size,reference_count:c.sequences.filter(s=>s.reference_state==='RECTANGLE').length,candidate_sha256:control.candidate_sha256};
}
// Existing protected storage only; the trusted pin is not derived from this request's packet.
// Do not call from a customer endpoint. No writes, no key generation, no activation.
export async function readReferencePreflightControl(env,{controlKey,expectedControlSha256,date,track,revision}){
 need(isHash(expectedControlSha256)&&validDate(date)&&typeof track==='string'&&track.length&&Number.isSafeInteger(revision)&&revision>0,'trusted control context');
 const slug=track.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
 need(slug&&controlKey==='pick-tickets/v2-preflight/'+date+'/'+slug+'/r'+String(revision).padStart(5,'0')+'.json','control key scope');
 const obj=await env?.CARDS_BUCKET?.get(controlKey);need(obj?.customMetadata?.control_only==='true'&&obj.customMetadata.sha256===expectedControlSha256,'protected control missing');
 const raw=await obj.text();need(await sha(raw)===expectedControlSha256,'control bytes');
 const c=JSON.parse(raw);need(scope(c,{date,track,revision}),'control identity');return c;
}
