import {isCanceledTrack,isCanceledRace} from './official-track-cancellations.js';
import '../public/assets/rr-race-titles.js';
import {verifyFinalFieldReceipt,digest} from './pick-final-field-gate.js';
import {requireSSRERelease,SSRE_VERSION,approvedSourceRosterAuthority} from './ssre-release-gate.js';
import {requireSSRERelease as verifyPriorEdition,SSRE_VERSION as PRIOR_VERSION} from './pulse-prior-edition-gate.js';
// Race-Day Pulse: release-safe public insights derived from private, certified
// prescratch / scratch-final TRI + F4 cards. NO scoring engine or private API.
const BASE_PREFIX='race-day-pulse/prescratch/';
const DASH_PREFIX='projections/dashboard/';
const PUBLIC_ARCHIVE_PREFIX='race-day-pulse/public/';
const HEADERS={'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age=45, must-revalidate','X-Content-Type-Options':'nosniff'};
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const HASH=/^[a-f0-9]{64}$/i;
const clean=(s,max=120)=>String(s||'').replace(/[\u0000-\u001f\u007f<>]/g,'').trim().slice(0,max);
const slug=s=>clean(s,120).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80);
const result=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:HEADERS});
const cardValid=c=>c&&c.schema_version===1&&DATE.test(c.race_date||'')&&typeof c.track_name==='string'&&Array.isArray(c.races);
const verifiedFinal=c=>cardValid(c)&&c.projection_status==='scratch_final'&&c.factor_basis==='verified_scratch_final'&&['tri_sha256','f4_sha256','prescratch_parent_sha256','official_changes_sha256'].every(k=>HASH.test(c.model_receipts?.[k]||''));
const baseKey=c=>BASE_PREFIX+c.race_date+'/'+slug(c.track_name)+'.json';
const trackKey=c=>DASH_PREFIX+c.race_date+'/'+slug(c.track_name)+'.json';
// Owner-authorized 1.4.1 cutover. Old archives remain private audit evidence,
// but are no longer reachable through public pages or social image routes.
const PULSE_SSRE_CUTOVER='2026-11-28';
const PULSE_REQUIRED_SSRE='1.4.1';
const priorEditionDay='2026-11-28';
// Owner-supplied Nov 28 late changes: pending full SSRE 1.4.1 publication.
const pendingNewNoticeTracks=new Set(['turf-paradise','del-mar']);
const priorEditionHeld=(date,track,race)=>date===priorEditionDay&&(pendingNewNoticeTracks.has(slug(track))||(slug(track)==='laurel-park'&&Number(race)===6));
const correctedBelmont=(date,track,race)=>date===priorEditionDay&&['belmont','belmont-park','belmont-at-the-big-a','belmont-at-aqueduct'].includes(slug(track))&&[2,4].includes(Number(race));
const PULSE_REQUIRED_RELEASE='8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a';
const PULSE_REQUIRED_GUARD='2452c8e45dd67538a12c95e49f5ecc612410cfad818e1f63fc3a1b1949b590d8';
const sameStateKey=c=>'race-day-pulse/same-state/'+c.race_date+'/'+slug(c.track_name)+'.json';
const archiveKey=date=>PUBLIC_ARCHIVE_PREFIX+date+(date>=PULSE_SSRE_CUTOVER?'-ssre141':'')+'.json';
const pct=n=>n.toFixed(1)+'%';
function stakesIdentity(race){
  const d=globalThis.RRRaceTitles.describe(race);
  return d.stakes&&!d.missingStakesName&&d.title!=='Race projections'?{stakes_title:clean(d.title,110),...(d.grade?{stakes_grade:d.grade}:{})}:{};
}
// Documented incomplete historical roster: CD Nov 27 R9 omitted confirmed AE #13.
// No later reconstruction may masquerade as a contemporaneous forecast.
const historicalRosterHolds=new Set(['2026-11-27|churchill-downs|9']);
const rosterHeld=(date,track,race)=>historicalRosterHolds.has(date+'|'+slug(track)+'|'+race.race_number)||race.final_field_roster_status==='UNRESOLVED'||race.retrospective===true;
function newYorkCutoff(now){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(now)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  return Number(parts.hour)>=3?day:new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10);
}
// Owner-approved first racing day. The optional start-date gate is evaluated
// at the same Eastern 3AM cutoff as the feed, never the server's UTC date.
export function pulseReleaseEnabled(env,now=Date.now()){
  if(env?.PULSE_PUBLICATION_ENABLED!=='true')return false;
  const start=env.PULSE_PUBLICATION_START_DATE;
  return start===undefined||start===''||(DATE.test(start)&&newYorkCutoff(now)>=start);
}
function runners(race){
  const map=new Map();
  if(!Array.isArray(race?.entries))return null;
  for(const item of race.entries){
    const n=clean(item?.program_number,8).toUpperCase(),w=item?.win_probability_exact;
    if(!n||map.has(n)||w==null||!Number.isFinite(Number(w))||Number(w)<0||Number(w)>100)return null;
    map.set(n,{program:n,horse:clean(item.horse_name,95),win:Number(w),f4:item.f4_probabilities||{},rank:Number.isInteger(item.rank)&&item.rank>0?item.rank:null});
  }
  return map.size?map:null;
}
function publicSummary(runner,field){
  // Rank is optional and comes from the certified scorer, not the PWIN sort.
  const rank=runner.rank&&runner.rank<=field.size?runner.rank:null;
  return {projected_rank:rank,win_probability:runner.win};
}
function winner(map){return [...map.values()].sort((a,b)=>b.win-a.win||a.program.localeCompare(b.program))[0];}
function compareRaces(previous,current,certifiedField=false){
  if(!current?.scratches?.length||current.scratch_count!==current.scratches.length)return null;
  const before=runners(previous),after=runners(current);
  if(!before||!after||after.size<2)return null;
  const listed=current.scratches.map(s=>clean(s.program_number,8).toUpperCase());
  if(new Set(listed).size!==listed.length)return null;
  // Certified scratch lists may also contain AEs that were never in the
  // original active field. They must NOT be credited with changing race pace
  // or projections. Only removed original starters count as change drivers.
  const activeScratches=current.scratches.filter(x=>before.has(clean(x.program_number,8).toUpperCase()));
  const removed=new Set(activeScratches.map(s=>clean(s.program_number,8).toUpperCase()));
  if(!removed.size||[...removed].some(p=>after.has(p)))return null;
  if((!certifiedField&&[...after.keys()].some(p=>!before.has(p)))||
     [...before.keys()].some(p=>!removed.has(p)&&!after.has(p)))return null;
  if(current.scratches.some(x=>after.has(clean(x.program_number,8).toUpperCase())))return null;
  // Names matter for customer-facing chip identity. Suppress any race where
  // scorer/card source identity drifted, rather than printing the wrong horse.
  if([...after].some(([program,runner])=>before.has(program)&&runner.horse.toLocaleLowerCase('en')!==before.get(program)?.horse.toLocaleLowerCase('en')))return null;
  if(activeScratches.some(x=>{
    const program=clean(x.program_number,8).toUpperCase(),previous=before.get(program);
    return !previous?.horse||!clean(x.horse_name,95)||
      clean(x.horse_name,95).toLocaleLowerCase('en')!==previous.horse.toLocaleLowerCase('en');
  }))return null;
  if([before,after].some(m=>Math.abs([...m.values()].reduce((s,r)=>s+r.win,0)-100)>0.00001))return null;
  return {before,after,activeScratches};
}
// Write only what the certified before/after cards establish. No invented
// form, running styles, pace pressure, value claims or post-hoc performance.
function lead(scratches){
  if(scratches.length===1)return 'With #'+clean(scratches[0].program_number,8)+' '+clean(scratches[0].horse_name,95)+' out, ';
  if(scratches.length===2)return 'With #'+clean(scratches[0].program_number,8)+' and #'+clean(scratches[1].program_number,8)+' out, ';
  return 'After '+scratches.length+' scratches, ';
}
function revisionToken(source){
  // Public-safe short label of a certified revision's source fingerprint.
  // Do not reveal raw internal hash, model coefficients or score receipts.
  if(!source)return '';
  let value=2166136261;
  for(const ch of String(source))value=Math.imul(value^ch.charCodeAt(0),16777619);
  return '-rev-'+(value>>>0).toString(16).padStart(8,'0');
}
// Rank and probability are independent. Compare at displayed precision.
function movementPhrase(before,after){
  const a=Number(before.toFixed(1)),b=Number(after.toFixed(1));
  return b===a?' (unchanged at the displayed precision).':', '+(b>a?'up':'down')+' from '+pct(before)+' on the original card.';
}
export function correctPulseNarrative(item){
  if(!['NEW_FAVORITE','FAVORITE_SCRATCHED'].includes(item.kind)||item.metric?.label!=='WIN'||!Number.isFinite(item.metric.before)||!Number.isFinite(item.metric.after))return item;
  const message=String(item.message||'').replace(/, (?:up|down) from \d+(?:\.\d+)?% on the original card\./,movementPhrase(item.metric.before,item.metric.after));
  return {...item,message};
}
export function insightForRace(date,track,initial,revised,updatedAt,sourceVersion='',certifiedField=false){
  const pair=compareRaces(initial,revised,certifiedField);
  if(!pair)return null;
  const {before,after,activeScratches}=pair,oldLead=winner(before),newLead=winner(after);
  const initialSurface=clean(initial?.surface,28),finalSurface=clean(revised?.surface,28);
  const surfaceChanged=!!initialSurface&&!!finalSurface&&
    initialSurface.toLowerCase()!==finalSurface.toLowerCase();
  const raceName=ordinalRace(revised.race_number);
  const context=surfaceChanged?'Following the confirmed surface change from '+initialSurface+' to '+finalSurface+' and the scratches, ':lead(activeScratches);
  const beforeSurface=initialSurface.toLowerCase(),afterSurface=finalSurface.toLowerCase();
  const scratches=activeScratches.map(x=>({
    program:clean(x.program_number,8).toUpperCase(),
    horse:clean(x.horse_name||before.get(clean(x.program_number,8).toUpperCase())?.horse,95)
  }));
  // Publish only the confirmed scratch identities and the explicitly selected
  // active horse. Never leak the complete runner field or private score vector.
  const common={id:slug(track)+'-race-'+revised.race_number+revisionToken(sourceVersion),
    date,track:clean(track,90),race_number:revised.race_number,
    updated_at:updatedAt,post_time_et:clean(revised.post_time_et,38),...stakesIdentity(revised),
    hub_url:'/intelligence/race-cards/?date='+encodeURIComponent(date)+
      '&track='+encodeURIComponent(track)+'&race='+encodeURIComponent(String(revised.race_number)),
    chip:newLead.program,scratches};
  // Hold mixed surface/scratch changes pending validated condition modeling.
  if(surfaceChanged&&!certifiedField)return null;
  if(oldLead.program!==newLead.program){
    const earlier=before.get(newLead.program);
    const stayed=after.has(oldLead.program);
    if(!earlier&&!certifiedField)return null;
    const moved=earlier?newLead.win-earlier.win:0;
    // A scratched top choice creates an obvious new favorite by elimination.
    // Rank that routine change below genuine survivor-vs-survivor reversals.
    // Do not force publication of trivial elimination effects.
    if(stayed||!after.has(oldLead.program)){
      return {...common,kind:stayed?'NEW_FAVORITE':'FAVORITE_SCRATCHED',
        headline:stayed?'New Projected Favorite':'New Leader After Favorite Scratched',
        chip:newLead.program,horse:newLead.horse,
        priority:(stayed?100:120)+Math.max(0,moved),
        metric:{label:'WIN',before:earlier?.win??null,after:newLead.win},summary:publicSummary(newLead,after),
        short_message:stayed?'#'+newLead.program+' '+newLead.horse+' moves to the top of our projections.':'Projected favorite '+oldLead.horse+' scratched; '+newLead.horse+' now leads.',
        message:context+'#'+newLead.program+' '+newLead.horse+
          ' moves to the top of our projections for the '+raceName+'. '+
          'The revised win chance is '+pct(newLead.win)+
          (earlier?movementPhrase(earlier.win,newLead.win):'. Newly active runner; no original active-field projection.')};
    }
  }
  if(surfaceChanged)return null; // Mixed change is not a scratch-only fair odds alert.
  const changed=[...after.values()].filter(h=>before.has(h.program)).map(h=>({h,old:before.get(h.program),delta:h.win-before.get(h.program).win}))
    .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  if(changed[0]&&Math.abs(changed[0].delta)>=4){
    const x=changed[0];
    return {...common,kind:'WIN_SHIFT',headline:'Projected Fair Odds Shift',chip:x.h.program,horse:x.h.horse,
      priority:50+Math.abs(x.delta),
      metric:{label:'WIN',before:x.old.win,after:x.h.win},summary:publicSummary(x.h,after),
      short_message:'Projected fair odds '+(x.delta>0?'shorten':'lengthen')+' after the scratches.',
      message:context+'#'+x.h.program+' '+x.h.horse+
        (x.h.program===newLead.program?' remains our top choice in the '+raceName+'.':' sees a change in the '+raceName+'.')+
        ' The win chance moves from '+pct(x.old.win)+' to '+pct(x.h.win)+
        '. '+(Math.abs(x.delta)<7?'A modest change, but enough to notice.':'That is a substantial change to the original projection.')};
  }
  return null; // No forced posts, no unverified pace-causality claims.
}
// Pace Advantage is a factual change in the TRI Pace Fit output after a
// certified scratch rerun, not an assertion that pace caused the PWIN change.
export function paceInsightsForRace(date,track,initial,revised,updatedAt,sourceVersion=''){
  const pair=compareRaces(initial,revised);
  if(!pair)return [];
  const norm=v=>String(v??'').trim().toLowerCase();
  if(!norm(initial.surface)||norm(initial.surface)!==norm(revised.surface))return [];
  for(const field of ['track_condition','distance','temporary_rail_feet'])if(norm(initial[field])!==norm(revised[field]))return [];
  const oldEntries=new Map(initial.entries.map(e=>[norm(e.program_number),e]));
  const currentEntries=new Map(revised.entries.map(e=>[norm(e.program_number),e]));
  const levels={red:0,gray:1,green:2};
  const names={red:'negative',gray:'neutral',green:'positive'};
  function fit(e){
    const a=Array.isArray(e?.metrics)?e.metrics.filter(m=>m?.label==='Pace Fit'):[];
    return a.length===1&&Object.hasOwn(levels,a[0].value)?a[0].value:null;
  }
  const {before,after,activeScratches}=pair;
  // Mixed rider/trainer changes are not a scratch-only pace comparison.
  for(const [key] of after){
    const a=oldEntries.get(norm(key)),b=currentEntries.get(norm(key));
    if(['jockey','trainer'].some(f=>norm(a?.[f])!==norm(b?.[f])))return [];
  }
  const paceNames={weak:'Weak',moderate:'Moderate',strong:'Strong'};
  // The dashboard's Moderate label may be an Insufficient-evidence fallback.
  // Require the frozen evaluator's original race metadata, not display labels.
  function verifiedPace(r){
    const m=r?.pace_meta,shape=paceNames[norm(m?.pace_shape)];
    if(!shape||norm(r.pace)!==norm(shape)||!Number.isInteger(m.field_size)||
      m.field_size!==r.entries.length||!Number.isInteger(m.early_evidence_n)||
      m.early_evidence_n<3||m.early_evidence_n>m.field_size||
      !Number.isFinite(m.early_coverage)||m.early_coverage<0.60||
      Math.abs(m.early_coverage-m.early_evidence_n/m.field_size)>1e-6||
      !Number.isInteger(m.fast_early_n)||m.fast_early_n<0||m.fast_early_n>m.early_evidence_n)return null;
    return shape;
  }
  const oldPace=verifiedPace(initial),newPace=verifiedPace(revised);
  if(!oldPace||!newPace)return [];
  const racePaceChanged=oldPace!==newPace;
  const candidates=[];
  for(const [key,runner] of after){
    const prev=before.get(key),a=fit(oldEntries.get(norm(key))),b=fit(currentEntries.get(norm(key)));
    if(a===null||b===null)continue;
    const fitChanged=levels[b]!==levels[a];
    if(!racePaceChanged&&!fitChanged)continue;
    // No arbitrary probability-point threshold or Gold dependency.
    // Describe the actual Pace Fit change and show the actual PWIN comparison.
    const horse=runner.horse;
    const label=racePaceChanged?'Projected race pace: '+oldPace+' → '+newPace+'.':'Pace Fit '+(levels[b]>levels[a]?'improves':'weakens')+' from '+names[a]+' to '+names[b]+'.';
    candidates.push({
      id:slug(track)+'-race-'+revised.race_number+'-pace-'+slug(key)+revisionToken(sourceVersion),
      date,track:clean(track,90),race_number:revised.race_number,updated_at:updatedAt,
      post_time_et:clean(revised.post_time_et,38),...stakesIdentity(revised),
      hub_url:'/intelligence/race-cards/?date='+encodeURIComponent(date)+'&track='+encodeURIComponent(track)+'&race='+encodeURIComponent(String(revised.race_number)),
      kind:'PACE_ADVANTAGE',headline:racePaceChanged?'Projected Pace Change':'Pace Fit Change',chip:key,horse,
      metric:{label:'WIN',before:prev.win,after:runner.win},pace_fit:{before:a,after:b},...(racePaceChanged?{race_pace:{before:oldPace,after:newPace}}:{}),
      summary:publicSummary(runner,after),short_message:label,
      message:racePaceChanged?lead(activeScratches)+'projected race pace changes from '+oldPace.toLowerCase()+' to '+newPace.toLowerCase()+'. '+horse+' has revised win probability '+pct(runner.win)+'.'+(fitChanged?' Pace Fit changes from '+names[a]+' to '+names[b]+'.':''):contextForPace(activeScratches,horse,a,b,names),
      scratches:activeScratches.map(x=>({program:clean(x.program_number,8).toUpperCase(),horse:clean(x.horse_name,95)})),
      priority:(racePaceChanged?95:65)+Math.abs(levels[b]-levels[a])*10+Math.abs(runner.win-prev.win)
    });
  }
  // Show the strongest pace change in each race without exposing the paid
  // full-field factor matrix. This is a race-level finding, not a daily cap.
  return candidates.sort((a,b)=>b.priority-a.priority||a.chip.localeCompare(b.chip)).slice(0,1);
}
function contextForPace(scratches,horse,a,b,names){
  return lead(scratches)+horse+"'s revised Pace Fit changes from "+names[a]+" to "+names[b]+".";
}
export async function captureInitialPulseSnapshot(env,initial){
  if(!env?.CARDS_BUCKET||!cardValid(initial)||initial.projection_status!=='prescratch')return false;
  const key=baseKey(initial);
  if(!HASH.test(initial.model_receipts?.tri_sha256||'')||!HASH.test(initial.model_receipts?.f4_sha256||''))return false;
  if(await env.CARDS_BUCKET.head(key))return false;
  const written=await env.CARDS_BUCKET.put(key,JSON.stringify(initial),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json; charset=utf-8',cacheControl:'private, no-store'}});
  return written!==null;
}
export function choosePulseInsights(sortedCandidates){
  // All source-qualified insights, strongest first. No item quota or track quota.
  const seen=new Set();
  return sortedCandidates.filter(item=>{
    const key=item.id+'|'+item.date;
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
}
// Presentation lock: alphabetical track groups, numeric race order. Preserve
// qualification, deduplication, and strongest-first ordering within a race.
export function orderPulseByTrackAndRace(items){
  return [...items].sort((a,b)=>a.track.localeCompare(b.track,'en')||a.race_number-b.race_number);
}
export async function capturePublishedPulseBaselines(env,now=Date.now()){
  // Guarded private archive only. No public exposure and no private scorer.
  // Twice daily at 03:10 and 08:50 ET, as a safety net for direct-to-R2
  // publishers that bypass the website's prescratch upload hook.
  if(env?.PULSE_CAPTURE_BASELINES_ENABLED!=='true')return {status:'disabled',captured:0};
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
    timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).formatToParts(new Date(now)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  const hour=Number(parts.hour),minute=Number(parts.minute);
  if(!((hour===3&&minute===10)||(hour===8&&minute===50)))
    return {status:'outside_snapshot_window',captured:0};
  const date=parts.year+'-'+parts.month+'-'+parts.day;
  if(!env.CARDS_BUCKET)return {status:'missing_private_storage',captured:0};
  const prefix=DASH_PREFIX+date+'/';
  const listing=await env.CARDS_BUCKET.list({prefix,limit:100});
  if(listing.truncated)return {status:'incomplete_dashboard_listing',captured:0};
  let captured=0,existing=0,unverified=0;
  for(const entry of listing.objects||[]){
    if(!entry.key.startsWith(prefix)||!/^[a-z0-9-]+\.json$/.test(entry.key.slice(prefix.length)))continue;
    const source=await env.CARDS_BUCKET.get(entry.key);
    if(!source)continue;
    let card;
    try{card=await source.json();}catch{unverified++;continue;}
    if(!cardValid(card)||card.race_date!==date||card.projection_status!=='prescratch'){
      unverified++;continue;
    }
    const validReceipts=HASH.test(card.model_receipts?.tri_sha256||'')&&
      HASH.test(card.model_receipts?.f4_sha256||'');
    const release=source.customMetadata?.release_at;
    const approved=['PRESCRATCH','PRESCRATCH_FINAL'].includes(String(source.customMetadata?.stage||'').toUpperCase())||
      source.customMetadata?.customer_publish_approved==='true';
    if(!validReceipts||!approved||(release&&(!Number.isFinite(Date.parse(release))||Date.parse(release)>now))){
      unverified++;continue;
    }
    if(await captureInitialPulseSnapshot(env,card))captured++;else existing++;
  }
  return {status:'checked',date,captured,existing,unverified};
}
// Canonical scratch publisher v2 independently verifies exact original
// runner PWIN/F4, then archives the original bytes and binds the final
// dashboard and ordered output to an approved official roster receipt.
async function canonicalReplayReceipt(env,original,current,object,date,now,priorEdition=false){
  try{
    const isSSRE=current.ssre_version!==undefined;
    const requiredVersion=priorEdition?PRIOR_VERSION:SSRE_VERSION;
    const verifyRelease=priorEdition?verifyPriorEdition:requireSSRERelease;
    const receipts=original.model_receipts||{};
    const t=slug(current.track_name),root='projections/qa/'+date+'/';
    const [cert,ordered,immutable,freshDashboard]=await Promise.all([
      env.CARDS_BUCKET.get(root+'final-fields/'+t+'.json'),
      env.CARDS_BUCKET.get('projections/f4-ordered/'+date+'/'+t+'.json'),
      env.CARDS_BUCKET.get(baseKey(original)),
      env.CARDS_BUCKET.get(trackKey(current))
    ]);
    if(!cert||!ordered||!immutable||!freshDashboard||freshDashboard.etag!==object.etag||cert.customMetadata?.customer_publish_approved!=='true')return false;
    const [ct,ft,bt,it]=await Promise.all([cert.text(),ordered.text(),freshDashboard.text(),immutable.text()]);
    const proof=JSON.parse(ct),orderedCard=JSON.parse(ft);
    if(await digest(bt)!==proof.dashboard_sha256||await digest(ft)!==proof.ordered_sha256)return false;
    verifyFinalFieldReceipt(proof,current,orderedCard,now);
    // A certified independent 1.4.0 replay can originate from the exact
    // staged Timeform archive instead of the legacy scratch-parent namespace.
    // Authenticate the immutable original against the approved stage receipt,
    // the current publisher source archive, and every originally scored runner.
    const originalHash=await digest(it);
    let stageBound=false;
    if(isSSRE&&current.ssre_version===requiredVersion){
      verifyRelease(proof,current,orderedCard,priorEdition?undefined:await approvedSourceRosterAuthority(proof,ct,cert.customMetadata));
      if(object.customMetadata?.engine_version!==requiredVersion||cert.customMetadata?.engine_version!==requiredVersion)return false;
      const stage=await env.CARDS_BUCKET.get(root+'staged-release.json');
      if(stage?.customMetadata?.customer_publish_approved==='true'){
        const st=await stage.json(),row=st.tracks?.find(x=>x.slug===t);
        const source=st.source_sha256;
        const pdf=proof.ssre?.prior_source_pdf_sha256;
        const sourceBound=HASH.test(source||'')&&source===object.customMetadata?.source_sha256&&source===orderedCard.source_sha256;
        const rosterBound=original.races.length===proof.races.length&&original.races.every(r=>{
          const pr=proof.races.find(x=>x.race_number===r.race_number);
          return pr&&r.entries.every(e=>pr.original.some(x=>x.program===String(e.program_number)&&x.horse===e.horse_name));
        });
        const replayBound=proof.ssre?.source_identity==='VERIFIED_RECONSTRUCTED_CURRENT_SOURCE'&&HASH.test(pdf||'')&&proof.races.every(r=>r.source_sha256===pdf);
        stageBound=st.status==='VERIFIED_STAGED'&&st.scope==='VERIFIED_COMPLETE_SLATE'&&st.race_date===date&&row?.name===current.track_name&&row.dashboard_sha256===originalHash&&sourceBound&&rosterBound&&replayBound;
      }
      if(stageBound){
        const again=await env.CARDS_BUCKET.get(root+'final-fields/'+t+'.json');
        return !!again&&again.customMetadata?.customer_publish_approved==='true'&&await again.text()===ct;
      }
    }
    let lineage=current, lineageProof=proof;
    const matchesOriginal=card=>{
      const parent=card.parent_replay_proof||{},stored=parent.stored_parent_receipts;
      return (HASH.test(receipts.f4_sha256||'')&&receipts.f4_sha256===card.model_receipts.prescratch_parent_sha256)||
        (stored&&Object.keys(stored).length===Object.keys(receipts).length&&Object.entries(receipts).every(([k,v])=>stored[k]===v)&&HASH.test(parent.replay_tri_sha256||'')&&parent.replay_f4_sha256===card.model_receipts.prescratch_parent_sha256);
    };
    if(isSSRE){
      // Current release requires the actual pinned engine and its final utility gate.
      // Older approved editions are ancestry only, never a new projection authority.
      verifyRelease(proof,current,orderedCard,priorEdition?undefined:await approvedSourceRosterAuthority(proof,ct,cert.customMetadata));
      if(current.ssre_version!==requiredVersion||object.customMetadata?.engine_version!==requiredVersion||cert.customMetadata?.engine_version!==requiredVersion)return false;
      if(!matchesOriginal(lineage)){
        const archives=[];
        for(const version of [requiredVersion,'1.3.2']){
          const listing=await env.CARDS_BUCKET.list({prefix:root+'ssre-'+version+'/',limit:1000});
          if(listing.truncated)return false;
          archives.push(...(listing.objects||[]));
        }
        const readArchive=async(label,hash)=>{
          const refs=archives.filter(x=>x.key.endsWith('-before-'+label+'-'+hash.slice(0,16)+'.json'));
          for(const ref of refs){
            const o=await env.CARDS_BUCKET.get(ref.key);
            if(!o||o.customMetadata?.customer_publish_approved!=='true')continue;
            const raw=await o.text();if(await digest(raw)===hash)return JSON.parse(raw);
          }
          return null;
        };
        const seen=new Set();
        for(let depth=0;depth<8&&!matchesOriginal(lineage);depth++){
          const priorHash=lineageProof.prior_official_field_proof_sha256;
          if(!HASH.test(priorHash||'')||seen.has(priorHash))return false;
          seen.add(priorHash);
          const priorProof=await readArchive('proof',priorHash);
          if(!priorProof||priorProof.status!=='VERIFIED_FINAL_FIELD'||priorProof.unresolved_fields!==0||priorProof.track!==current.track_name||priorProof.race_date!==date||priorProof.latest_notice_sha256!==lineageProof.latest_notice_sha256||!HASH.test(priorProof.dashboard_sha256||''))return false;
          if(!lineageProof.races.every(r=>{const p=priorProof.races?.find(x=>x.race_number===r.race_number);return p&&p.source_sha256===r.source_sha256&&r.prior_official_evidence_sha256===p.official_evidence_sha256;}))return false;
          const priorDashboard=await readArchive('dashboard',priorProof.dashboard_sha256);
          if(!verifiedFinal(priorDashboard)||priorDashboard.track_name!==current.track_name||priorDashboard.race_date!==date||priorDashboard.model_receipts.official_changes_sha256!==priorProof.official_changes_sha256)return false;
          lineage=priorDashboard;lineageProof=priorProof;
        }
      }
    }
    if(!matchesOriginal(lineage))return false;
    const archived=await env.CARDS_BUCKET.list({prefix:root+'scratch',limit:100});
    if(archived.truncated)return false;
    let parentMatched=false;
    for(const ref of archived.objects||[]){if(!ref.key.endsWith('-parent/'+t+'-dashboard.json'))continue;const archive=await env.CARDS_BUCKET.get(ref.key);if(archive&&await digest(await archive.text())===originalHash){parentMatched=true;break;}}
    if(!parentMatched)return false;
    const again=await env.CARDS_BUCKET.get(root+'final-fields/'+t+'.json');
    return !!again&&again.customMetadata?.customer_publish_approved==='true'&&await again.text()===ct;
  }catch{return false;}
}
// New comparisons must use the paired full-chain same-state baseline, not
// the original website display card from a different input state. The private
// producer binds baseline dashboard bytes and its exact reference PWIN hash
// to the approved final-field receipt after verifying the underlying run.
export async function certifiedSameState(env,current,object,date,now){
  try{
    if(SSRE_VERSION!==PULSE_REQUIRED_SSRE||current.ssre_version!==PULSE_REQUIRED_SSRE||object.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return null;
    const t=slug(current.track_name),key='projections/qa/'+date+'/final-fields/'+t+'.json';
    const [cert,ordered,baseline,fresh]=await Promise.all([
      env.CARDS_BUCKET.get(key),env.CARDS_BUCKET.get('projections/f4-ordered/'+date+'/'+t+'.json'),
      env.CARDS_BUCKET.get(sameStateKey(current)),env.CARDS_BUCKET.get(trackKey(current))
    ]);
    if(!cert||!ordered||!baseline||!fresh||fresh.etag!==object.etag||cert.customMetadata?.customer_publish_approved!=='true'||baseline.customMetadata?.customer_publish_approved!=='true'||baseline.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return null;
    const [ct,ft,bt,it]=await Promise.all([cert.text(),ordered.text(),fresh.text(),baseline.text()]);
    const proof=JSON.parse(ct),orderedCard=JSON.parse(ft),original=JSON.parse(it),a=proof.ssre;
    let b=proof.pulse_same_state, replayObject=null,replayText=null;
    if(await digest(bt)!==proof.dashboard_sha256||await digest(ft)!==proof.ordered_sha256)return null;
    if(cert.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE&&!(cert.customMetadata?.engine_version===undefined&&cert.customMetadata?.content_sha256===await digest(ct)))return null;
    verifyFinalFieldReceipt(proof,current,orderedCard,now);
    requireSSRERelease(proof,current,orderedCard,await approvedSourceRosterAuthority(proof,ct,cert.customMetadata));
    if(a.version!==PULSE_REQUIRED_SSRE||a.release_sha256!==PULSE_REQUIRED_RELEASE||a.guard_code_sha256!==PULSE_REQUIRED_GUARD)return null;
    // Recovery is allowed only when an independently executed, exact paired
    // SSRE replay reproduces the released PWIN, consumed matrix and active
    // roster hashes. This Pulse-owned attestation cannot change the canonical
    // field proof or authorize a different scoring run.
    if(!b){
      replayObject=await env.CARDS_BUCKET.get('race-day-pulse/same-state-proof/'+date+'/'+t+'.json');
      if(!replayObject||replayObject.customMetadata?.customer_publish_approved!=='true'||replayObject.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return null;
      replayText=await replayObject.text();b=JSON.parse(replayText);
      const canonicalHash=await digest(ct);
      if(b.status!=='VERIFIED_SAME_STATE_INDEPENDENT_REPLAY'||b.race_date!==date||b.track!==current.track_name||
         b.canonical_final_receipt_sha256!==canonicalHash||replayObject.customMetadata?.canonical_final_receipt_sha256!==canonicalHash||
         baseline.customMetadata?.canonical_final_receipt_sha256!==canonicalHash||
         !HASH.test(b.replay_tri_receipt_sha256||'')||
         b.replay_pwin_sha256!==a.pwin_sha256||b.replay_feature_sha256!==a.feature_sha256||
         b.replay_active_roster_sha256!==a.active_roster_sha256||
         (a.prescratch_reference_output_sha256!=null&&a.prescratch_reference_output_sha256!==b.prescratch_pwin_sha256))return null;
    }else if(b.status!=='VERIFIED_SAME_STATE_PRESCRATCH'||!HASH.test(a.prescratch_reference_output_sha256||'')||
             b.prescratch_pwin_sha256!==a.prescratch_reference_output_sha256)return null;
    if(b.tri_receipt_sha256!==a.tri_receipt_sha256||!HASH.test(b.prescratch_pwin_sha256||'')||
       b.dashboard_sha256!==await digest(it)||baseline.customMetadata?.prescratch_pwin_sha256!==b.prescratch_pwin_sha256)return null;
    if(!cardValid(original)||original.projection_status!=='prescratch'||original.track_name!==current.track_name||original.race_date!==date||original.races.length!==current.races.length)return null;
    const earlier=new Map(original.races.map(r=>[r.race_number,r]));
    if(earlier.size!==current.races.length)return null;
    const norm=x=>String(x??'').trim().toLowerCase();
    for(const race of current.races){
      const prev=earlier.get(race.race_number);
      if(!prev||['surface','track_condition','distance','temporary_rail_feet'].some(k=>norm(prev[k])!==norm(race[k])))return null;
      const prior=runners(prev),after=runners(race);
      if(!prior||!after||Math.abs([...prior.values()].reduce((n,r)=>n+r.win,0)-100)>1e-5)return null;
      const scratchSet=new Set((race.scratches||[]).map(x=>norm(x.program_number)));
      if([...after.values()].some(r=>!prior.has(r.program)||prior.get(r.program).horse!==r.horse)||[...prior.values()].some(r=>!after.has(r.program)&&!scratchSet.has(norm(r.program))))return null;
      const approvedPace=(a.pace_recomputed_races||[]).some(k=>String(k).split('|').pop()===String(race.race_number));
      if(!approvedPace&&[...after.values()].some(r=>r.win+1e-7<prior.get(r.program).win))return null;
    }
    const again=await env.CARDS_BUCKET.get(key);
    if(!again||again.customMetadata?.customer_publish_approved!=='true'||await again.text()!==ct)return null;
    if(replayObject){
      const latest=await env.CARDS_BUCKET.get('race-day-pulse/same-state-proof/'+date+'/'+t+'.json');
      if(!latest||latest.customMetadata?.customer_publish_approved!=='true'||latest.etag!==replayObject.etag||await latest.text()!==replayText)return null;
    }
    return {original,proof,baselineHash:b.dashboard_sha256};
  }catch{return null;}
}
// Independent race replay: exact full-race final probability match, with the
// original canonical F4 and official field receipt still mandatory. No pace
// or finishing-order evidence is inferred from a probability-only replay.
export async function certifiedRaceReplay(env,current,object,date,now,diagnose=()=>{}){
  const fail=reason=>{diagnose(reason);return null;};
  try{
    if(SSRE_VERSION!==PULSE_REQUIRED_SSRE||current.ssre_version!==PULSE_REQUIRED_SSRE||object.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return fail('engine metadata');
    const t=slug(current.track_name),key='projections/qa/'+date+'/final-fields/'+t+'.json',rk='race-day-pulse/race-replay/'+date+'/'+t+'.json';
    const [cert,ordered,record,fresh,old]=await Promise.all([env.CARDS_BUCKET.get(key),env.CARDS_BUCKET.get('projections/f4-ordered/'+date+'/'+t+'.json'),env.CARDS_BUCKET.get(rk),env.CARDS_BUCKET.get(trackKey(current)),env.CARDS_BUCKET.get(baseKey(current))]);
    if(!cert||!ordered||!record||!fresh||!old||fresh.etag!==object.etag||cert.customMetadata?.customer_publish_approved!=='true'||record.customMetadata?.customer_publish_approved!=='true'||record.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return fail('required private objects or approval');
    const [ct,ft,rt,bt,ot]=await Promise.all([cert.text(),ordered.text(),record.text(),fresh.text(),old.text()]);
    const proof=JSON.parse(ct),f4=JSON.parse(ft),r=JSON.parse(rt),a=proof.ssre;
    let original=JSON.parse(ot),originalText=ot;
    const repair=current.baseline_repair;
    if(original.model_receipts?.f4_sha256!==current.model_receipts.prescratch_parent_sha256&&HASH.test(repair?.published_dashboard_sha256||'')){
      const archive=await env.CARDS_BUCKET.get('projections/qa/'+date+'/scratch01/'+t+'-before-dashboard-'+repair.published_dashboard_sha256.slice(0,16)+'.json');
      if(!archive)return fail('missing repair archive');
      originalText=await archive.text();original=JSON.parse(originalText);
      if(await digest(originalText)!==repair.published_dashboard_sha256||!cardValid(original)||original.projection_status!=='prescratch'||original.race_date!==date||original.track_name!==current.track_name)return fail('repair archive identity');
    }
    const ch=await digest(ct),rh=await digest(rt);
    if(cert.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE&&!(cert.customMetadata?.engine_version===undefined&&cert.customMetadata?.content_sha256===ch))return fail('canonical receipt metadata');
    if(await digest(bt)!==proof.dashboard_sha256||await digest(ft)!==proof.ordered_sha256)return fail('canonical dashboard and F4 hashes');
    verifyFinalFieldReceipt(proof,current,f4,now);requireSSRERelease(proof,current,f4,await approvedSourceRosterAuthority(proof,ct,cert.customMetadata));
    if(a.version!==PULSE_REQUIRED_SSRE||a.release_sha256!==PULSE_REQUIRED_RELEASE||a.guard_code_sha256!==PULSE_REQUIRED_GUARD)return fail('SSRE authority');
    if(!cardValid(r)||r.status!=='VERIFIED_SAME_STATE_RACE_REPLAY'||r.projection_status!=='prescratch'||r.race_date!==date||r.track_name!==current.track_name||r.canonical_final_receipt_sha256!==ch||record.customMetadata?.canonical_final_receipt_sha256!==ch||record.customMetadata?.content_sha256!==rh||r.canonical_dashboard_sha256!==proof.dashboard_sha256||r.canonical_ordered_sha256!==proof.ordered_sha256||r.original_dashboard_sha256!==await digest(originalText)||!(original.model_receipts?.f4_sha256===current.model_receipts.prescratch_parent_sha256||(current.baseline_repair?.published_dashboard_sha256===await digest(originalText)&&current.baseline_repair?.published_f4_sha256===original.model_receipts?.f4_sha256&&current.baseline_repair?.published_tri_sha256===original.model_receipts?.tri_sha256&&current.baseline_repair?.reconstructed_f4_sha256===current.model_receipts.prescratch_parent_sha256))||r.tri_receipt_sha256!==a.tri_receipt_sha256||r.replay_active_roster_sha256!==a.active_roster_sha256||!['replay_tri_receipt_sha256','replay_pwin_sha256','replay_feature_sha256','prescratch_pwin_sha256'].every(k=>HASH.test(r[k]||'')))return fail('replay lineage or receipt hash');
    const seen=new Set(),valid=[];
    const norm=x=>String(x??'').trim().toLowerCase();
    for(const prev of r.races){
      const n=prev.race_number,afterRace=current.races.find(z=>z.race_number===n),official=proof.races.find(z=>z.race_number===n);
      if(seen.has(n))return fail('duplicate race');seen.add(n);
      if(!afterRace||!official||!afterRace.scratches?.length||['surface','track_condition','distance','temporary_rail_feet'].some(k=>norm(prev[k])!==norm(afterRace[k]))||(a.pace_recomputed_races||[]).some(k=>String(k).split('|').pop()===String(n)))continue;
      const before=runners(prev),after=runners(afterRace),replay=runners({entries:prev.replay_final});
      if(!before||!after||!replay||after.size!==replay.size||Math.abs([...before.values()].reduce((m,v)=>m+v.win,0)-100)>1e-6)continue;
      const expected=new Map(official.official.filter(z=>['ACTIVE','SCRATCHED'].includes(z.status)).map(z=>[z.program,z.horse]));
      if(before.size!==expected.size||[...before].some(([k,v])=>expected.get(k)!==v.horse))continue;
      if([...after].some(([k,v])=>!before.has(k)||before.get(k).horse!==v.horse||v.win+1e-7<before.get(k).win||replay.get(k)?.horse!==v.horse||Math.abs(replay.get(k).win-v.win)>=1e-8))continue;
      valid.push(prev);
    }
    if(!valid.length)return fail('no verified races');
    const [again,latest]=await Promise.all([env.CARDS_BUCKET.get(key),env.CARDS_BUCKET.get(rk)]);
    if(!again||!latest||again.customMetadata?.customer_publish_approved!=='true'||latest.customMetadata?.customer_publish_approved!=='true'||await again.text()!==ct||await latest.text()!==rt)return fail('concurrent record change');
    return {original:{...r,races:valid},proof,baselineHash:rh};
  }catch(error){return fail('validator exception: '+String(error.message||error).slice(0,140));}
}
// Pulse-owned, independently verified field evidence. This lane is not a
// paid-product read or write. It uses the same official field and SSRE/F4
// validators as the canonical lane and is superseded by a newer notice.
export async function certifiedPulseField(env,date,key,now){
  try{
    const object=await env.CARDS_BUCKET.get(key);
    if(!object||object.customMetadata?.scope!=='PULSE_ONLY'||object.customMetadata?.customer_publish_approved!=='true'||object.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return null;
    const raw=await object.text(),v=JSON.parse(raw);
    if(await digest(raw)!==object.customMetadata.content_sha256||v.schema_version!==1||v.scope!=='PULSE_ONLY'||v.date!==date||key!=='race-day-pulse/certified-field/'+date+'/'+slug(v.track)+'.json')return null;
    const current=JSON.parse(v.dashboard),original=JSON.parse(v.baseline),ordered=JSON.parse(v.ordered),proof=v.proof,a=proof.ssre,t=slug(v.track);
    if(!verifiedFinal(current)||current.race_date!==date||current.track_name!==v.track||current.ssre_version!==PULSE_REQUIRED_SSRE||!cardValid(original)||original.projection_status!=='prescratch'||original.race_date!==date||original.track_name!==v.track||original.races.length!==current.races.length)return null;
    if(await digest(v.dashboard)!==proof.dashboard_sha256||await digest(v.ordered)!==proof.ordered_sha256||await digest(v.baseline)!==v.baseline_sha256)return null;
    verifyFinalFieldReceipt(proof,current,ordered,now);requireSSRERelease(proof,current,ordered);
    const swd=v.replay_swd;
    if(swd?.gamma!==0.925||swd?.paired_prescratch_verified!==true||swd?.status!=='PASS'||swd?.effective_params_sha256!=='b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2'||(a.swd_interim_policy&&Object.keys(swd).some(k=>swd[k]!==a.swd_interim_policy[k]))||a.pace_recomputed_races.length||v.replay_pwin_sha256!==a.pwin_sha256||v.replay_feature_sha256!==a.feature_sha256||v.replay_roster_sha256!==a.active_roster_sha256||!HASH.test(v.replay_tri_receipt_sha256||'')||!HASH.test(v.reference_sha256||'')||(a.prescratch_reference_output_sha256!=null&&a.prescratch_reference_output_sha256!==v.reference_sha256))return null;
    const nk='projections/qa/'+date+'/final-fields/'+t+'.json',sk='race-day-pulse/staging/'+date+'/'+t+'.json';
    const [notice,stage]=await Promise.all([env.CARDS_BUCKET.get(nk),env.CARDS_BUCKET.get(sk)]);
    if(!notice||!stage)return null;
    const nt=await notice.text(),st=await stage.text(),n=JSON.parse(nt),b=JSON.parse(st);
    if(n.latest_notice_sha256!==proof.latest_notice_sha256||!Number.isFinite(Date.parse(n.latest_notice_received_at))||Date.parse(n.latest_notice_received_at)<Date.parse(proof.latest_notice_received_at)||Date.parse(n.latest_notice_received_at)>now+60000||await digest(st)!==v.stage_sha256||stage.customMetadata?.content_sha256!==v.stage_sha256||b.source_pdf_sha256!==v.source_pdf_sha256||b.race_date!==date||b.slug!==t)return null;
    const seen=new Set(),norm=x=>String(x??'').trim().toLowerCase();
    for(const r of current.races){
      const o=original.races.find(x=>x.race_number===r.race_number),sr=b.races.find(x=>x.race_number===r.race_number),q=proof.races.find(x=>x.race_number===r.race_number);
      if(seen.has(r.race_number)||!o||!sr||!q||['surface','track_condition','distance','temporary_rail_feet'].some(k=>norm(o[k])!==norm(r[k])))return null;
      seen.add(r.race_number);const before=runners(o),after=runners(r),staged=runners(sr);
      if(!before||!after||!staged||before.size!==staged.size||before.size!==q.original.length||Math.abs([...before.values()].reduce((m,x)=>m+x.win,0)-100)>1e-6||[...before].some(([k,x])=>staged.get(k)?.horse!==x.horse)||q.original.some(x=>before.get(x.program)?.horse!==x.horse))return null;
      const scratches=new Set(r.scratches.map(x=>x.program_number));
      if([...before].some(([k,x])=>!after.has(k)&&!scratches.has(k))||[...after].some(([k,x])=>before.get(k)?.horse!==x.horse||x.win+1e-7<before.get(k).win))return null;
    }
    const [again,n2]=await Promise.all([env.CARDS_BUCKET.get(key),env.CARDS_BUCKET.get(nk)]);
    if(!again||!n2||again.customMetadata?.customer_publish_approved!=='true'||await again.text()!==raw||await n2.text()!==nt)return null;
    return {current,original,baselineHash:v.baseline_sha256,updatedAt:proof.verified_at};
  }catch{return null;}
}
// Independently validated race pairs, bound to exact current verified Race Card
// revision bytes. Never promote an unresolved reserve or draw-in to official.
export async function certifiedRevisionPairs(env,current,object,date,now){
  try{
    const t=slug(current.track_name),key='race-day-pulse/revision-pairs/'+date+'/'+t+'.json';
    const v=await env.CARDS_BUCKET.get(key);
    if(!v||v.customMetadata?.customer_publish_approved!=='true'||v.customMetadata?.scope!=='PULSE_ONLY'||v.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE)return null;
    const raw=await v.text(),p=JSON.parse(raw);
    if(await digest(raw)!==v.customMetadata.content_sha256||p.status!=='VERIFIED_RACE_REVISION_PAIRS'||p.date!==date||p.track!==current.track_name||current.ssre_version!==PULSE_REQUIRED_SSRE||object.customMetadata?.engine_version!==PULSE_REQUIRED_SSRE||object.customMetadata?.customer_publish_approved!=='true'||!Array.isArray(p.races)||!p.races.length)return null;
    if(!['tri_sha256','f4_sha256','reference_sha256','feature_sha256','roster_sha256','dashboard_sha256','ordered_sha256','stage_sha256','notice_sha256'].every(k=>HASH.test(p[k]||''))||p.gamma!==0.925||p.notice_sha256!==current.model_receipts.official_changes_sha256)return null;
    const [fresh,ordered,stage]=await Promise.all([env.CARDS_BUCKET.get(trackKey(current)),env.CARDS_BUCKET.get('projections/f4-ordered/'+date+'/'+t+'.json'),env.CARDS_BUCKET.get('race-day-pulse/staging/'+date+'/'+t+'.json')]);
    if(!fresh||!ordered||!stage||fresh.etag!==object.etag||await digest(await fresh.text())!==p.dashboard_sha256||await digest(await ordered.text())!==p.ordered_sha256)return null;
    const st=await stage.text(),b=JSON.parse(st);
    if(await digest(st)!==p.stage_sha256||stage.customMetadata?.content_sha256!==p.stage_sha256||b.race_date!==date||b.track_name!==current.track_name)return null;
    const seen=new Set(),races=[];
    for(const prior of p.races){
      const n=prior.race_number,r=current.races.find(x=>x.race_number===n),sr=b.races.find(x=>x.race_number===n);
      if(seen.has(n)||!r||!sr||rosterHeld(date,current.track_name,r)||!compareRaces(prior,r,true))return null;
      seen.add(n);
      const a=runners(prior),z=runners(r),ss=runners(sr),replay=runners({entries:prior.replay_final});
      const norm=x=>String(x??'').trim().toLowerCase();
      if(!a||!z||!ss||!replay||a.size!==ss.size||z.size!==replay.size||['surface','track_condition','distance','temporary_rail_feet'].some(k=>norm(prior[k])!==norm(r[k]))||[...a].some(([k,x])=>ss.get(k)?.horse!==x.horse)||[...z].some(([k,x])=>replay.get(k)?.horse!==x.horse||!a.has(k)||Math.abs(replay.get(k).win-x.win)>=1e-8||(!prior.pace_recomputed&&x.win+1e-7<a.get(k).win)))return null;
      const revised={...r,entries:r.entries.map(e=>({...e,win_probability_exact:replay.get(String(e.program_number).toUpperCase()).win}))};
      if(!compareRaces(prior,revised,true))return null;
      races.push({...prior,revised});
    }
    const again=await env.CARDS_BUCKET.get(key),check=await env.CARDS_BUCKET.get(trackKey(current));
    if(!again||!check||again.etag!==v.etag||check.etag!==fresh.etag)return null;
    return {races,baselineHash:p.reference_sha256};
  }catch{return null;}
}
export async function readRaceDayPulse(env,now=Date.now()){
  const date=newYorkCutoff(now),items=[],handledTracks=new Set();
  if(!env?.CARDS_BUCKET)return {date,items,status:'unavailable'};
  const references=[];let cursor;
  do{const listing=await env.CARDS_BUCKET.list({prefix:DASH_PREFIX+date+'/',limit:100,...(cursor?{cursor}:{})});references.push(...(listing.objects||[]));if(listing.truncated&&!listing.cursor)throw Error('Incomplete Pulse source listing');cursor=listing.truncated?listing.cursor:null;}while(cursor);
  for(const reference of references){
    if(!new RegExp('^projections/dashboard/'+date+'/[a-z0-9-]+\\.json$').test(reference.key))continue;
    const object=await env.CARDS_BUCKET.get(reference.key);
    if(!object)continue;
    // Explicit release holds from the normal staging pipeline.
    const release=object.customMetadata?.release_at;
    if(release && (!Number.isFinite(Date.parse(release))||Date.parse(release)>now))continue;
    // No premature public exposure of unpublished / owner-review-only data.
    if(object.customMetadata?.customer_publish_approved!=='true'&&String(object.customMetadata?.stage||'').toUpperCase()!=='SCRATCH_FINAL')continue;
    let current,original;
    try{current=await object.json();}catch{continue;}
    if(current?.race_date!==date||isCanceledTrack(date,current.track_name))continue;
    if(!verifiedFinal(current))continue;
    const priorEdition=date===priorEditionDay&&current.ssre_version===PRIOR_VERSION;
    if(date>=PULSE_SSRE_CUTOVER&&!priorEdition){
      const verified=await certifiedSameState(env,current,object,date,now)||await certifiedRaceReplay(env,current,object,date,now);
      if(!verified){
        const pair=await certifiedRevisionPairs(env,current,object,date,now);
        if(!pair)continue;
        handledTracks.add(slug(current.track_name));
        for(const prior of pair.races){
          const race=prior.revised;
          const revision=PULSE_REQUIRED_SSRE+'|'+pair.baselineHash+'|'+current.model_receipts.f4_sha256+'|'+current.model_receipts.official_changes_sha256;
          const post=insightForRace(date,current.track_name,prior,race,object.customMetadata?.uploaded_at||null,revision,true);
          if(post&&post.metric?.before!==null)items.push(post);
        }
        continue;
      }
      handledTracks.add(slug(current.track_name));
      const earlier=new Map(verified.original.races.map(r=>[r.race_number,r]));
      const updatedAt=object.customMetadata?.uploaded_at||reference.uploaded?.toISOString?.()||null;
      const a=verified.proof.ssre;
      for(const race of current.races){
        if(rosterHeld(date,current.track_name,race))continue;
        const revision=PULSE_REQUIRED_SSRE+'|'+verified.baselineHash+'|'+current.model_receipts.f4_sha256+'|'+current.model_receipts.official_changes_sha256;
        const prior=earlier.get(race.race_number);
        if(!prior)continue;
        const post=insightForRace(date,current.track_name,prior,race,updatedAt,revision,true);
        if(post&&post.metric?.before!==null)items.push(post);
        // Pace alerts require both the engine's actual approval and independently
        // certified factor provenance for this same-state comparison.
        const paceApproved=(a.pace_recomputed_races||[]).some(k=>String(k).split('|').pop()===String(race.race_number));
        if(paceApproved&&verified.original.badge_evaluator_version==='TBS_FACTOR_BADGE_EVALUATOR_V1_2_6_FIT_CLASS_FORM_GUARDS'&&HASH.test(verified.original.badge_source_sha256||'')&&HASH.test(object.customMetadata?.badge_sha256||'')){
          items.push(...paceInsightsForRace(date,current.track_name,prior,race,updatedAt,revision));
        }
      }
      continue;
    }
    const old=await env.CARDS_BUCKET.get(baseKey(current));
    if(!old)continue;
    try{original=await old.json();}catch{continue;}
    if(!cardValid(original)||original.race_date!==date||original.projection_status!=='prescratch'||slug(original.track_name)!==slug(current.track_name))continue;
    // A certified replay can legitimately have a DIFFERENT F4 hash from
    // the original stored receipt, while independently proving byte-equivalent
    // original runner inputs and its own replay ancestry. Production scratch
    // publishers write this provenance in parent_replay_proof; never mistake
    // different hash domains for a failed lineage check.
    const parent=current.parent_replay_proof||{},stored=parent.stored_parent_receipts;
    const originalReceipts=original.model_receipts||{};
    const directParent=HASH.test(originalReceipts.f4_sha256||'')&&
      originalReceipts.f4_sha256===current.model_receipts.prescratch_parent_sha256;
    const storedMatches=stored&&typeof stored==='object'&&!Array.isArray(stored)&&
      Object.keys(stored).length===Object.keys(originalReceipts).length&&
      Object.entries(originalReceipts).every(([key,value])=>stored[key]===value);
    const certifiedReplay=!!storedMatches&&HASH.test(parent.replay_tri_sha256||'')&&
      parent.replay_f4_sha256===current.model_receipts.prescratch_parent_sha256;
    const canonical=await canonicalReplayReceipt(env,original,current,object,date,now,priorEdition);
    // From the SSRE 1.4.0 cutover, no new Pulse projection is sourced from an older engine.
    if(date>='2026-11-28'||current.ssre_version!==undefined){if(current.ssre_version!==(priorEdition?PRIOR_VERSION:SSRE_VERSION)||!canonical)continue;}
    else if(!directParent&&!certifiedReplay&&!canonical)continue;
    const earlier=new Map(original.races.map(r=>[r.race_number,r]));
    const updatedAt=object.customMetadata?.uploaded_at||reference.uploaded?.toISOString?.()||null;
    for(const race of current.races){
      if(rosterHeld(date,current.track_name,race)||(priorEdition&&(correctedBelmont(date,current.track_name,race.race_number)||priorEditionHeld(date,current.track_name,race.race_number))))continue;
      const revision=current.model_receipts.f4_sha256+'|'+current.model_receipts.official_changes_sha256;
      const post=insightForRace(date,current.track_name,earlier.get(race.race_number),race,updatedAt,revision,canonical);
      if(post&&post.metric?.before!==null)items.push(priorEdition?{...post,edition_engine:'1.4.0'}:post);
      // Reuse the existing approved factor badge provenance from the two TRI cards.
      if(original.badge_evaluator_version==='TBS_FACTOR_BADGE_EVALUATOR_V1_2_6_FIT_CLASS_FORM_GUARDS'&&HASH.test(original.badge_source_sha256||'')&&HASH.test(object.customMetadata?.badge_sha256||'')){
        items.push(...paceInsightsForRace(date,current.track_name,earlier.get(race.race_number),race,updatedAt,revision).map(x=>priorEdition?{...x,edition_engine:'1.4.0'}:x));
      }
    }
  }
  if(date>=PULSE_SSRE_CUTOVER){
    const prefix='race-day-pulse/certified-field/'+date+'/';let next;
    do{
      const list=await env.CARDS_BUCKET.list({prefix,limit:100,...(next?{cursor:next}:{})});
      for(const ref of list.objects||[]){
        if(!ref.key.startsWith(prefix)||!/^[a-z0-9-]+\.json$/.test(ref.key.slice(prefix.length))||handledTracks.has(ref.key.slice(prefix.length,-5)))continue;
        const v=await certifiedPulseField(env,date,ref.key,now);if(!v)continue;
        const {current,original,baselineHash,updatedAt}=v;
        for(const r of current.races){
          if(rosterHeld(date,current.track_name,r))continue;
          const prior=original.races.find(x=>x.race_number===r.race_number);
          const revision=PULSE_REQUIRED_SSRE+'|'+baselineHash+'|'+current.model_receipts.f4_sha256+'|'+current.model_receipts.official_changes_sha256;
          const post=insightForRace(date,current.track_name,prior,r,updatedAt,revision,true);
          if(post&&post.metric?.before!==null)items.push(post);
        }
      }
      if(list.truncated&&!list.cursor)throw Error('Incomplete Pulse field listing');
      next=list.truncated?list.cursor:null;
    }while(next);
  }
  items.sort((a,b)=>b.priority-a.priority||a.track.localeCompare(b.track)||a.race_number-b.race_number);
  const publicItems=orderPulseByTrackAndRace(choosePulseInsights(items.filter(x=>!isCanceledRace(date,x.track,x.race_number)))).map(({priority,...rest})=>rest);
  // Save only facts we ALREADY exposed through this approved public API. This
  // lets old shared links remain useful after 3AM rollover or source pruning.
  // Never archive the private cards, runner matrices or F4 receipts.
  if(publicItems.length) {
    try{await preservePublicPulseArchive(env,date,publicItems);}
    catch(error){console.warn('Pulse public-archive preservation deferred',String(error).slice(0,120));return {date,items:[],status:'unavailable'};}
  }
  return {date,items:publicItems,status:'ok',...(date>=PULSE_SSRE_CUTOVER?{engine_version:PULSE_REQUIRED_SSRE,prior_edition_restored:publicItems.some(x=>x.edition_engine==='1.4.0')}:{})};
}
async function preservePublicPulseArchive(env,date,items){
  const key=archiveKey(date);
  // Compare-and-swap: concurrent homepage, scheduled and crawler reads must
  // never discard an already-shared revision.
  for(let attempt=0;attempt<5;attempt++){
    const old=await env.CARDS_BUCKET.get(key);
    let history={schema_version:1,date,items:[]};
    if(old){
      const candidate=await old.json();
      if(candidate?.schema_version!==1||candidate.date!==date||!Array.isArray(candidate.items))throw Error('Existing public Pulse archive disagrees with date/schema');
      history=candidate;
    }
    const existing=new Map(history.items.filter(x=>x?.id&&x.date===date).map(x=>[x.id,x]));
    let changed=!old;
    for(const item of items)if(!existing.has(item.id)){changed=true;existing.set(item.id,item);}
    if(!changed)return;
    const written=await env.CARDS_BUCKET.put(key,JSON.stringify({schema_version:1,date,items:[...existing.values()]}),{
      onlyIf:old?{etagMatches:old.etag}:{etagDoesNotMatch:'*'},
      httpMetadata:{contentType:'application/json; charset=utf-8',cacheControl:'private, no-store'},
      customMetadata:{public_safe_derived:'true',last_updated:new Date().toISOString()}
    });
    if(written!==null)return;
  }
  throw Error('Pulse archive concurrency retry exhausted');
}
async function archivedPulse(env,date,id){
  if(!DATE.test(date)||date>newYorkCutoff(Date.now())||!env?.CARDS_BUCKET)return null;
  const o=await env.CARDS_BUCKET.get(archiveKey(date));
  if(!o||o.customMetadata?.public_safe_derived!=='true')return null;
  const data=await o.json();
  if(data?.schema_version!==1||data.date!==date||!Array.isArray(data.items))return null;
  const item=data.items.find(x=>x?.date===date&&x.id===id);
  if(!item||item.notice_only===true||!/^[-a-z0-9]{2,120}$/.test(String(item.id))||
     !['NEW_FAVORITE','FAVORITE_SCRATCHED','WIN_SHIFT','F4_SHIFT','SURFACE_SWITCH','PACE_ADVANTAGE'].includes(item.kind))return null;
  return correctPulseNarrative(item);
}
export async function handlePulseApi(request,env){
  if(request.method!=='GET'&&request.method!=='HEAD')return result({error:'Method not allowed'},405);
  // Explicit owner release only. A future merge/staging build must not turn
  // uncalibrated research results into live public posts by accident.
  if(!pulseReleaseEnabled(env))
    return new Response(JSON.stringify({date:newYorkCutoff(Date.now()),items:[],status:'disabled'}),{
      headers:{...HEADERS,'Cache-Control':'no-store'}});
  // Cache sanitized, public-only output at the Cloudflare edge, not private R2
  // documents. ET date in the cache key prevents yesterday's feed surviving a
  // 3AM rollover. A 45-second TTL bounds refresh latency after certified writes.
  const cache=globalThis.caches?.default;
  const cacheUrl=new URL('/api/race-day-pulse',request.url);
  cacheUrl.searchParams.set('et_date',newYorkCutoff(Date.now()));
  cacheUrl.searchParams.set('narrative','14-track-race-order');
  const cacheRequest=new Request(cacheUrl.toString(),{method:'GET'});
  if(cache){
    try{
      const cached=await cache.match(cacheRequest);
      if(cached)return request.method==='HEAD'?new Response(null,{headers:HEADERS}):cached;
    }catch(error){console.warn('Pulse cache lookup deferred',String(error).slice(0,100));}
  }
  const data=await readRaceDayPulse(env),response=result(data);
  if(cache&&data.status==='ok'){
    try{await cache.put(cacheRequest,response.clone());}
    catch(error){console.warn('Pulse cache store deferred',String(error).slice(0,100));}
  }
  return request.method==='HEAD'?new Response(null,{headers:HEADERS}):response;
}
const escape=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const titleCaseWords=s=>String(s||'').replace(/(^|[\s-])([a-z])/gi,(_,separator,letter)=>separator+letter.toUpperCase());
const ordinalRace=n=>{const v=Number(n);return Number.isInteger(v)&&v>0?String(v)+(v%100>=11&&v%100<=13?'th':({1:'st',2:'nd',3:'rd'}[v%10]||'th')):'Race '+String(n);};
// The publisher renders only archived, sanitized insights. Images are immutable
// per revision and have no public write endpoint. Fail closed on missing bytes.
const socialKey=(date,id)=>'race-day-pulse/social/v1/'+date+'/'+id+'.png';
export async function handlePulseImage(request,env,route){
  const fail=(status)=>new Response(null,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(request.method!=='GET'&&request.method!=='HEAD')return fail(405);
  if(!pulseReleaseEnabled(env))return fail(404);
  const [,date,id]=route;
  if(!/^[-a-z0-9]{2,120}$/.test(id)||!await archivedPulse(env,date,id))return fail(404);
  if(date>=PULSE_SSRE_CUTOVER&&date===newYorkCutoff(Date.now())){
    const feed=await readRaceDayPulse(env);
    if(!feed.items.some(x=>x.id===id))return fail(404);
  }
  const object=await env.CARDS_BUCKET.get(socialKey(date,id));
  if(!object||object.size>2_000_000)return fail(404);
  let bytes;try{bytes=await object.arrayBuffer();}catch{return fail(404);}
  if(bytes.byteLength<33||bytes.byteLength>2_000_000)return fail(404);
  const view=new DataView(bytes);
  if(view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||view.getUint32(16)!==1200||view.getUint32(20)!==675)return fail(404);
  return new Response(request.method==='HEAD'?null:bytes,{headers:{
    'Content-Type':'image/png','Cache-Control':'public, max-age=86400, immutable','X-Content-Type-Options':'nosniff'
  }});
}
export async function handlePulsePage(request,env,route){
  if(request.method!=='GET'&&request.method!=='HEAD')return new Response('Method not allowed',{status:405});
  if(!pulseReleaseEnabled(env))
    return new Response('Race-Day Pulse is not published.',{status:404,
      headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
  const [,date,id]=route;
  const today=newYorkCutoff(Date.now());
  // Historical shares use the small public-only archive without expensive
  // current-day dashboard reads. Current shares use the verified moving feed.
  const feed=date===today?await readRaceDayPulse(env):null;
  const item=(feed?.items.find(x=>x.id===id))||((date>=PULSE_SSRE_CUTOVER&&date===today)?null:await archivedPulse(env,date,id));
  if(!item)return new Response('This race-day insight is not available.',{status:404,headers:{'Cache-Control':'no-store'}});
  const historical=date!==today;
  const actionURL=historical?'/store/':item.hub_url;
  const actionText=historical?'Explore Today’s Intelligence Hub':'View the Complete Race Card';
  const headlineTitle=titleCaseWords(item.headline);
  const title=item.track+' '+ordinalRace(item.race_number)+' | '+headlineTitle+' | Race-Day Pulse';
  const desc=item.message;
  const canonical='https://railandryeracing.com/pulse/'+date+'/'+id;
  const imageURL=canonical+'/card-v1.png';
  const imageReady=(await handlePulseImage(new Request(imageURL,{method:'HEAD'}),env,[null,date,id])).ok;
  const detailItem=JSON.stringify({...item,hub_url:actionURL,detail_action_text:historical?'Explore Today’s Intelligence Hub':'Full-Field Analysis'});
  const detailCard='<section id="rr-pulse" class="rr-pulse rr-pulse-detail" hidden data-pulse-item="'+escape(detailItem)+'"><div class="rr-pulse-shell"><h1 class="rr-pulse-title">Race-Day Pulse</h1><span id="rr-pulse-count" hidden></span><div hidden><button id="rr-pulse-prev" type="button"></button><button id="rr-pulse-next" type="button"></button></div><div id="rr-pulse-rail" class="rr-pulse-rail"></div></div></section>';
  const fallback='<div id="rr-pulse-detail-fallback"><h1>'+escape(item.track)+' · '+escape(ordinalRace(item.race_number))+'</h1><h2>'+escape(item.horse||headlineTitle)+'</h2><p>'+escape(desc)+'</p><a class="rr-pulse-primary" href="'+escape(actionURL)+'">'+escape(actionText)+'</a><a class="rr-pulse-secondary" href="/">Back to Pulse</a></div>';
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<title>'+escape(title)+'</title><meta name="description" content="'+escape(desc)+'">'+
    '<meta property="og:type" content="article"><meta property="og:title" content="'+escape(title)+'">'+
    '<meta property="og:description" content="'+escape(desc)+'"><meta property="og:url" content="'+escape(canonical)+'"><meta property="og:site_name" content="Rail &amp; Rye Racing">'+
    (imageReady?'<meta property="og:image" content="'+escape(imageURL)+'"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="675"><meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="'+escape(title)+'"><meta name="twitter:image" content="'+escape(imageURL)+'">':'')+
    '<meta name="twitter:card" content="'+(imageReady?'summary_large_image':'summary')+'"><meta name="twitter:title" content="'+escape(title)+'"><meta name="twitter:description" content="'+escape(desc)+'"><link rel="canonical" href="'+escape(canonical)+'">'+
    '<link rel="stylesheet" href="/assets/rail-rye-core.css"><link rel="stylesheet" href="/assets/race-day-pulse.css?v=17">'+
    '</head><body class="rr-pulse-standalone"><main class="rr-pulse-share-page"><a class="rr-pulse-home-link" href="/"><img src="/assets/approved/brand/rail-rye-ivory-logo.png" alt="" width="32" height="32">RAIL &amp; RYE RACING</a>'+
    '<article class="rr-pulse-story">'+fallback+detailCard+
    '<p class="rr-pulse-foot">Model projections are estimates, not guarantees.</p></article></main><script src="/assets/race-day-pulse.js?v=19" defer></script></body></html>';
  return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=45, must-revalidate','X-Content-Type-Options':'nosniff'}});
}
