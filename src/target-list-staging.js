/* Owner-approved private Target List stage -> customer edition at the 3AM Eastern release gate.
   Only source-matched full-field TRI and short editorial may enter the customer catalog.
   Never replace existing editions, silently change PWIN, or infer unverified odds. */
import {editorialLine} from './production-parity.js';
import {storeGPTReleasedTargetList,readTargetListEdition,validateGPTReleasedTargetList} from './target-list.js';
import {publishGPTProductCatalogEntry} from './gpt-product-catalog.js';
import {releaseAt3amEastern,ensureReleaseSchedule,pdfExpiryFromRaceDate,racePdfExpired} from './publication-schedule.js';
const stageRoot='intelligence/target-list/staging/';
const assert=(x,msg)=>{if(!x)throw Error(msg)};
const norm=x=>String(x??'').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const US_TOTE=[[1,5],[2,5],[1,2],[3,5],[4,5],[1,1],[6,5],[7,5],[3,2],[8,5],[9,5],[2,1],[5,2],[3,1],[7,2],[4,1],[9,2],[5,1],[6,1],[7,1],[8,1],[9,1],[10,1],[12,1],[15,1],[20,1],[25,1],[30,1],[40,1],[50,1],[60,1],[80,1],[100,1]];
const toteFair=p=>{const net=100/p-1;const [a,b]=US_TOTE.reduce((best,cur)=>Math.abs(cur[0]/cur[1]-net)<Math.abs(best[0]/best[1]-net)?cur:best);return a+'/'+b};
const roundPercent=p=>Math.round((p+Number.EPSILON)*10)/10;
const hash=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
function todayAndTomorrow(now){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const start=Date.UTC(+parts.year,+parts.month-1,+parts.day);
 return [start,start+86400000].map(v=>new Date(v).toISOString().slice(0,10));
}
const ml=value=>{
 const m=/^(\d+)[-/](\d+)$/.exec(String(value??'').trim());
 assert(m&&+m[2]>0,'One runner is missing its authentic North American morning line');
 return +m[1]/+m[2];
};
// Accept both actual V4 receipt schemas, never an absent or contradictory proof.
export function validTargetTJProof(t,runners){
 if(!t||t.exact_consumed_model_matrix_verified!==true)return false;
 const id='TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON';
 const old=t.permanent_tj_v4_policy_id!==undefined||t.permanent_v4_both_roles_before_pwin!==undefined;
 const modern=t.permanent_policy_id!==undefined||t.pre_score_v4_policy!==undefined;
 const legacyOK=t.permanent_tj_v4_policy_id===id&&t.permanent_v4_both_roles_before_pwin===true;
 const modernOK=t.permanent_policy_id===id&&t.pre_score_v4_policy==='FROZEN_MODEL_FEATURE_MEANS_UNIVERSAL_V4'&&t.all_roles_complete===true&&Number.isInteger(runners)&&runners>0&&t.complete_active_runner_count===runners&&t.trainer_jockey_roles_proven===2*runners;
 return (old||modern)&&(!old||legacyOK)&&(!modern||modernOK);
}
// One-date late recovery for the explicitly labeled, independently certified
// ten-track December 5 edition. Normal daily publication remains whole-slate.
export function verifiedTargetSourceScope(date,digest,packet,canonical,expected){
 if(canonical.scope==='VERIFIED_COMPLETE_SLATE')return true;
 // The owner supplied Timeform-only core is a distinct, fully enumerated native source.
 // Retain every existing trainer/jockey, frozen score, source hash and selected-field gate.
 if(canonical.scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'&&canonical.source_scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'&&
    canonical.race_date===date&&canonical.status==='VERIFIED_STAGED'&&canonical.release_at===packet.release_at&&canonical.source_sha256===packet.source_zip_sha256&&
    canonical.missing_source_tracks?.length===0&&Array.isArray(expected)&&expected.length===3&&canonical.tracks?.length===expected[0]&&
    new Set(canonical.tracks.map(t=>t.slug)).size===expected[0]&&canonical.tracks.reduce((n,t)=>n+t.races,0)===expected[1]&&canonical.tracks.reduce((n,t)=>n+t.runners,0)===expected[2])return true;
 // Owner-approved Friday 2026-12-18 partial edition, already immutable and
 // independently validated in protected staging. No broader scope exception.
 // Historical receiver qualification uses its own fixed fixture date.
 const fridayMissing=['Belmont Park','Remington Park','Sam Houston Race Park'];
 if(date==='2026-12-18'&&digest==='20d6805e0503c824bde956992e0858791b719eb07bc8a357b0363de10c6fdfba'&&
    packet.source_manifest_sha256==='7fa73eb74d86cb8ef78eb1354274b3e1be547ecde64ec64e736ba6eb2ba1e9c1'&&
    canonical.scope==='VERIFIED_PARTIAL_SLATE'&&JSON.stringify(canonical.missing_source_tracks)===JSON.stringify(fridayMissing)&&
    JSON.stringify(expected)===JSON.stringify([9,80,724])&&canonical.tracks?.length===9&&
    canonical.tracks.reduce((n,t)=>n+t.races,0)===80&&canonical.tracks.reduce((n,t)=>n+t.runners,0)===724)return true;
 const missing=['Charles Town','Gulfstream Park','Los Alamitos Race Course'];
 return date==='2026-12-05'&&digest==='4a629869c1dc7bb115bd06452bdd49cd84b994528cd4e81326f38a1992e6f766'&&
  packet.source_manifest_sha256==='211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf'&&
  packet.source_scope==='VERIFIED_PARTIAL_SLATE'&&canonical.scope==='VERIFIED_PARTIAL_SLATE'&&
  JSON.stringify(packet.missing_source_tracks)===JSON.stringify(missing)&&JSON.stringify(canonical.missing_source_tracks)===JSON.stringify(missing)&&
  JSON.stringify(expected)===JSON.stringify([10,88,782])&&canonical.tracks?.length===10&&
  canonical.tracks.reduce((n,t)=>n+t.races,0)===88&&canonical.tracks.reduce((n,t)=>n+t.runners,0)===782;
}
export async function prepareScheduledTargetStages(env,now=Date.now(),currentOnly=false){
 if(!env?.CARDS_BUCKET||!env?.STORE_DB)return {prepared:0,deferred:0};
 let prepared=0,deferred=0;
 const failures=[];
 if(todayAndTomorrow(now)[0]==='2026-12-02'){
  try{if(await registerVerifiedDecember2Target(env,now))prepared++;}catch(e){failures.push('2026-12-02 recovery: '+String(e?.message||e));}
 }
 for(const date of (currentOnly?todayAndTomorrow(now).slice(0,1):todayAndTomorrow(now))){
  try{
  const expiration=pdfExpiryFromRaceDate(date);
  if(!expiration||racePdfExpired(expiration,now))continue;
  const root=stageRoot+date+'/',legacy=await env.CARDS_BUCKET.get(root+'revision-0001.json');
  const reviewed=await env.CARDS_BUCKET.get(root+'gpt-reviewed-0001.json');
  if(date>='2026-12-22'&&!reviewed)continue;
  const marker=root+(reviewed?'gpt-prepared-0001.json':'prepared-0001.json');
  const obj=reviewed||legacy;
  if(!obj||obj.customMetadata?.stage_only!=='true')continue;
  const raw=await obj.text(),meta=obj.customMetadata||{},digest=await hash(raw);
  const release=releaseAt3amEastern(date,0);
  assert(release&&meta.release_at===release.replace(' ','T')+'Z'&&meta.sha256===digest,'Target List private staging schedule/checksum mismatch');
  const prior=await env.CARDS_BUCKET.get(marker);
  if(prior){const proof=await prior.json();if(proof.sha256===digest&&proof.release_at===meta.release_at)continue;throw Error('Target List prepared receipt conflicts with immutable stage');}
  const packet=JSON.parse(raw);
  assert(packet.race_date===date&&packet.release_at===meta.release_at&&packet.source_zip_sha256===meta.source_sha256,'Target List stage identity/source mismatch');
  assert(packet.editorial_sha256===meta.editorial_sha256&&Array.isArray(packet.targets)&&packet.targets.length>0,'Source editorial authentication failed');
  let approved=packet.customer_edition;
  assert(approved?.race_date===date&&approved?.revision===1&&approved?.status==='initial'&&approved?.targets?.length===packet.targets.length,'Customer-ready stage mismatch');
  assert(approved.source.editorial_sha256===packet.editorial_sha256&&approved.publication_mode==='owner-approved-gpt','Customer release has no owner approval');
  const activeMode=packet.source_active_runners!=null;
  assert(activeMode||date<'2026-11-28','New Target List stages must distinguish listed and active runners');
  const expected=packet.source_track_count!=null&&packet.source_race_count!=null&&packet.source_listed_runners!=null
    ?[packet.source_track_count,packet.source_race_count,activeMode?packet.source_active_runners:packet.source_listed_runners]
    :(date==='2026-11-26'?[6,56,488]:null); // compatibility with immutable historical stages
  assert(expected&&expected.every(x=>Number.isInteger(x)&&x>0),'A newly dated Target List requires independently certified whole-source counts');
  const receipts=packet.source_receipts||[];
  if(activeMode){
   assert(Number.isInteger(packet.source_listed_runners)&&packet.source_listed_runners>=expected[2]&&Array.isArray(packet.source_exclusions),'Original roster accounting missing');
   const exclusions=packet.source_exclusions;
   assert(exclusions.length===packet.source_listed_runners-expected[2]&&new Set(exclusions.map(x=>norm(x.track)+'|'+x.race+'|'+String(x.program).toUpperCase())).size===exclusions.length&&exclusions.every(x=>norm(x.track)&&Number.isInteger(x.race)&&String(x.program)&&norm(x.horse)&&['NOT_DRAWN','SCRATCHED'].includes(x.status)),'Conditional roster exclusions not reconciled');
   assert(receipts.reduce((a,x)=>a+x.listed_runners,0)===packet.source_listed_runners&&receipts.every(x=>Number.isInteger(x.listed_runners)&&x.listed_runners>=x.runners&&x.listed_runners-x.runners===exclusions.filter(e=>norm(e.track)===norm(x.track)).length),'Track listed/active proof differs');
   assert(receipts.every(x=>x.tj_role_receipt?.all_roles_complete===true&&x.tj_role_receipt?.complete_active_runner_count===x.runners&&x.tj_role_receipt?.trainer_jockey_roles_proven===2*x.runners&&['receipt_sha256','score_sha256','effective_79_sha256','audit_sha256','pdf_sha256'].every(k=>/^[a-f0-9]{64}$/.test(x[k]))),'Actual consumed V4.1 receipt proof missing');
   const primary=await env.CARDS_BUCKET.get('projections/qa/'+date+'/staged-release.json');
   if(!primary){deferred++;continue;}
   let manifestRaw=await primary.text(), canonical=JSON.parse(manifestRaw);
   if(await hash(manifestRaw)!==packet.source_manifest_sha256&&canonical.scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'){
    const mf=await env.CARDS_BUCKET.get('projections/qa/'+date+'/editorial-source-manifest.json');
    assert(mf&&mf.customMetadata?.customer_publish_approved==='true'&&mf.customMetadata?.editorial_combined_scope==='true','Combined editorial source manifest missing');
    const raw=await mf.text(), merged=JSON.parse(raw);
    assert(await hash(raw)===mf.customMetadata?.sha256&&await hash(raw)===packet.source_manifest_sha256&&merged.source_sha256===canonical.source_sha256&&merged.release_at===canonical.release_at,'Combined source manifest pin differs');
    const by=new Map(canonical.tracks.map(t=>[t.slug,t]));
    for(const t of merged.tracks){
     if(!by.has(t.slug)){
      assert(/^[a-z0-9-]+$/.test(t.slug),'Invalid supplemental slug');
      const f=await env.CARDS_BUCKET.get('projections/qa/'+date+'/supplements/'+t.slug+'/staged-release.json');
      assert(f&&f.customMetadata?.customer_publish_approved==='true','Supplement not approved');
      const v=await f.json();
      assert(v.race_date===date&&v.status==='VERIFIED_STAGED'&&v.scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'&&v.source_sha256===merged.source_sha256&&v.release_at===merged.release_at&&v.tracks?.length===1&&v.tracks[0].slug===t.slug,'Supplement source identity differs');
      by.set(t.slug,v.tracks[0]);
     }
     assert(JSON.stringify(by.get(t.slug))===JSON.stringify(t),'Combined source track differs');
    }
    assert(by.size===merged.tracks.length&&new Set(merged.tracks.map(t=>t.slug)).size===by.size,'Combined source track inventory differs');
    manifestRaw=raw;canonical=merged;
   }
   assert(await hash(manifestRaw)===packet.source_manifest_sha256&&canonical.source_sha256===packet.source_zip_sha256&&canonical.release_at===packet.release_at&&canonical.status==='VERIFIED_STAGED'&&verifiedTargetSourceScope(date,digest,packet,canonical,expected)&&canonical.tracks?.length===expected[0]&&canonical.tracks.every(t=>receipts.some(x=>norm(x.track)===norm(t.name)&&x.races===t.races&&x.runners===t.runners)),'Whole-slate canonical projection manifest differs');
  }
  assert(receipts.length===expected[0]&&new Set(receipts.map(x=>x.track_code)).size===expected[0]
    &&receipts.reduce((a,x)=>a+x.races,0)===expected[1]
    &&receipts.reduce((a,x)=>a+x.runners,0)===expected[2],
    'Whole-day source/score receipt mismatch; cannot queue Target List');
  for(const receipt of receipts){
    assert(receipt.receipt_status==='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME'
      &&validTargetTJProof(receipt.tj_role_receipt,receipt.runners)
      &&receipt.tj_role_receipt?.exact_consumed_model_matrix_verified===true
      &&Number.isFinite(receipt.max_mass_error)&&receipt.max_mass_error<1e-9,
      'One source track failed its frozen scoring or trainer/jockey model-input gate');
  }
  // The site Projection source can arrive from its own race-card production window.
  // Never release this product until every selected race matches that independent stage.
  let sourceMissing=false,maxSourceDelta=0;
  const canonicalSite=new Map(),heldSelections=[];
  for(const selected of packet.selected_race_full_fields){
   const track=norm(selected.track).replace(/ /g,'-');
   const projection=await env.CARDS_BUCKET.get('projections/dashboard/'+date+'/'+track+'.json');
   if(!projection){sourceMissing=true;break;}
   const card=await projection.json();
   assert(card.race_date===date&&norm(card.track_name)===norm(selected.track),'Target List and Projections track/date disagree');
   assert(projection.customMetadata?.source_sha256===packet.source_zip_sha256,'Target List and Projections original ZIP differ');
   const r=(card.races||[]).find(x=>x.race_number===selected.race);
   assert(r&&Array.isArray(r.entries),'Selected source race is missing from scheduled Projections');
   assert(card.projection_status==='prescratch'&&!r.scratches?.length,'Selected site race is not prescratch; stop release until a new edition');
   if(r.entries.length!==selected.runners.length){
     // November 27 Fair Grounds R7 has 14 original Timeform listings but only
     // 11 active Race Cards runners. A source-filtered PWIN cannot authenticate
     // the original 14-runner probability field. HOLD this one selection,
     // record its exclusion, and allow the other independently matching targets
     // to publish instead of blocking the entire slate. Never silently rescale.
     if(date==='2026-11-27'&&norm(selected.track)==='fair grounds'&&selected.race===7
       &&selected.runners.length===14&&r.entries.length===11){
       heldSelections.push({track:'Fair Grounds',race:7,reason:'ORIGINAL_14_VS_SITE_ACTIVE_11'});
       continue;
     }
     throw Error('Selected source race has a different runner roster');
   }
   const byProg=new Map(r.entries.map(e=>[String(e.program_number).toUpperCase(),e]));
   assert(byProg.size===r.entries.length,'Duplicate programs in staged projection');
   for(const e of selected.runners){
    const p=byProg.get(String(e.program_number).toUpperCase());
    assert(p&&norm(p.horse_name)===norm(e.horse_name),'Selected field horse/program identity differs');
    assert(norm(p.trainer)===norm(e.trainer)&&norm(p.jockey)===norm(e.jockey),'Selected field jockey/trainer not reconciled');
    const delta=Math.abs(p.win_probability_exact-e.win_probability_exact);maxSourceDelta=Math.max(maxSourceDelta,delta);
    assert(delta<0.05&&roundPercent(p.win_probability_exact)===roundPercent(e.win_probability_exact),'Selected field TRI displays differ; require a new scoring receipt');
    const a=editorialLine(card,r,p,packet.source_zip_sha256),b=editorialLine(card,r,e,packet.source_zip_sha256);
    assert(a.nonWagering&&b.nonWagering&&p.morning_line===e.morning_line||!a.nonWagering&&!b.nonWagering&&Math.abs(ml(a.line)-ml(b.line))<1e-12,'Selected field source ML differs');
   }
   assert(Math.abs(r.entries.reduce((a,x)=>a+x.win_probability_exact,0)-100)<1e-6,'Selected projected race probability mass differs');
   const eligible=new Map();
   for(const [key,runner] of byProg){const v=editorialLine(card,r,runner,packet.source_zip_sha256);if(!v.nonWagering)eligible.set(key,{...runner,morning_line:v.line});}
   canonicalSite.set(norm(selected.track)+'|'+selected.race,{race:r,programs:eligible});
  }
  if(sourceMissing){deferred++;continue;}
  // A previous November 26 scorer differed slightly on one race. Allow such
  // differences ONLY below 0.05 percentage points with identical display and
  // exact same horses, connections, morning lines, and 100% field mass.
  // Re-source the final odds/PWIN from the actual staged site score, never from a
  // second manually typed estimate. Larger or visibly different scores HOLD.
  const candidates=approved.targets.filter(t=>!heldSelections.some(h=>norm(h.track)===norm(t.track)&&h.race===t.race_number));
  assert(candidates.length>0&&candidates.length===canonicalSite.size,'No fully reconciled Target List selections remain');
  const synced=candidates.map((t,index)=>{
   const source=canonicalSite.get(norm(t.track)+'|'+t.race_number);
   assert(source,'Missing reconciled race for selected target');
   const favorite=source.programs.get(String(t.favorite.program_number).toUpperCase());
   const attack=source.programs.get(String(t.attack.program_number).toUpperCase());
   assert(favorite&&attack&&norm(favorite.horse_name)===norm(t.favorite.horse_name)&&norm(attack.horse_name)===norm(t.attack.horse_name),'Favorite/ATTACK source identity moved');
   const all=[...source.programs.values()].sort((a,b)=>ml(a.morning_line)-ml(b.morning_line));
   assert(ml(all[0].morning_line)<ml(all[1].morning_line)&&all[0].program_number===favorite.program_number,'Source ML favorite differs');
   assert(attack.win_probability_exact-favorite.win_probability_exact>=10&&ml(attack.morning_line)>ml(favorite.morning_line)&&ml(attack.morning_line)>100/attack.win_probability_exact-1,'Published ATTACK no longer has 10pp price edge');
   const fromSite=(old,runner)=>({...old,win_probability:roundPercent(runner.win_probability_exact),fair_odds:runner.fair_odds});
   return {...t,rank:index+1,favorite:fromSite(t.favorite,favorite),attack:fromSite(t.attack,attack)};
  });
  approved={...approved,targets:synced};
  const correction=Boolean(reviewed&&meta.supersedes_sha256);
  if(reviewed){
   assert(meta.editorial_policy==='OWNER_GPT_REVIEWED_HANDICAPPING_V1'&&meta.editorial_model==='chatgpt-independent-review','Independent editorial policy required');
   if(correction){
    assert(now<Date.parse(meta.release_at)&&legacy&&legacy.customMetadata?.sha256===meta.supersedes_sha256&&await hash(await legacy.text())===meta.supersedes_sha256,'Prior Target stage or correction window differs');
    approved={...approved,revision:2,status:'editorial_update'};
   }else assert(!legacy,'Unexpected legacy Target edition');
  }

  // At this point, today's customer edition remains untouched. The D1 product
  // release schedule hides the future edition until its exact 3AM ET time.
  const existing=await env.CARDS_BUCKET.get('racing-intelligence/product-tabs/target-list/'+date+'.json');
  if(existing){
   const previous=await existing.text(),published=JSON.parse(previous);
   const same=published.source?.editorial_sha256===packet.editorial_sha256&&published.targets?.length===approved.targets.length;
   assert(same||(correction&&published.revision===1&&published.source?.editorial_sha256===meta.supersedes_editorial_sha256&&existing.customMetadata?.content_sha256===await hash(previous)&&existing.customMetadata?.customer_publish_approved==='true'),'An existing customer Target List differs; no silent overwrite');
   if(!same){
    const archive=root+'superseded-customer-'+meta.supersedes_sha256+'.json',saved=await env.CARDS_BUCKET.get(archive);
    if(!saved)await env.CARDS_BUCKET.put(archive,previous,{onlyIf:{etagDoesNotMatch:'*'},customMetadata:existing.customMetadata});
    else assert(await saved.text()===previous,'Target customer archive differs');
   }
  }
  await ensureReleaseSchedule(env);
  const published=await storeGPTReleasedTargetList(env,approved);
  assert(published?.race_date===date&&published.targets===approved.targets.length&&published.product_id,'Target List customer catalogue release not registered');
  const catalog=await env.STORE_DB.prepare('SELECT p.id,p.status,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=?').bind(published.product_id).first();
  // The existing catalog publisher intentionally omits a release schedule when
  // the 3AM cutoff is already past. Only accept that state after the cutoff.
  const alreadyDue=now>=Date.parse(meta.release_at);
  assert(catalog?.status==='published'&&(catalog.release_at===release||(alreadyDue&&catalog.release_at==null)),'Target List catalogue does not honor the 3AM cutoff');
  const reader=await readTargetListEdition(env,date);
  assert(reader?.targets?.length===approved.targets.length,'Published Target List not readable');
  const receipt={date,sha256:digest,release_at:meta.release_at,editorial_sha256:packet.editorial_sha256,source_sha256:packet.source_zip_sha256,product_id:published.product_id,targets:approved.targets.length,original_targets:packet.targets.length,heldSelections,display_source_parity:true,max_scored_site_pct_delta:Math.round(maxSourceDelta*1e7)/1e7,catalog_release_at:catalog.release_at,prepared_at:new Date().toISOString()};
  await env.CARDS_BUCKET.put(marker,JSON.stringify(receipt),{httpMetadata:{contentType:'application/json',cacheControl:'private,no-store'},customMetadata:{sha256:await hash(JSON.stringify(receipt)),release_at:meta.release_at,stage_only:'false'}});
  prepared++;
  }catch(error){
   // Keep each date fail-closed, but an invalid earlier edition must not block a later certified stage.
   failures.push(date+': '+String(error?.message||error));
  }
 }
 if(failures.length)throw Error('Target List dated stage reconciliation: '+failures.join('; '));
 return {prepared,deferred};
}
// One-date repair for the independently certified, subsequently reconciled
// November 30 Target List. No new public write API, no price overrides and no
// mutation of other products. Only the already approved protected bytes qualify.
export async function registerVerifiedNovember30Target(env,now=Date.now()){
 const date='2026-11-30',due='2026-11-30T08:00:00Z',sqlDue='2026-11-30 08:00:00';
 if(now<Date.parse(due)||now>=Date.parse('2026-12-01T08:00:00Z')||!env?.STORE_DB||!env?.CARDS_BUCKET)return;
 const root=stageRoot+date+'/',marker=root+'customer-catalog-receipt-0001.json';
 if(await env.CARDS_BUCKET.get(marker))return;
 const [customer,audit,stage]=await Promise.all([
   env.CARDS_BUCKET.get('racing-intelligence/product-tabs/target-list/'+date+'.json'),
   env.CARDS_BUCKET.get(root+'customer-release-audit-0001.json'),
   env.CARDS_BUCKET.get(root+'independent-revision-0001.json')
 ]);
 if(!customer||!audit||!stage)return;
 const [raw,ar,sr]=await Promise.all([customer.text(),audit.text(),stage.text()]);
 const digest=await hash(raw),q=JSON.parse(ar),p=JSON.parse(sr),ed=JSON.parse(raw);
 assert(digest==='cc0e363a711a285570c669376e8f2c36bc328e6fdc4eddbbb290490ed263d7e1'&&customer.customMetadata?.content_sha256===digest&&customer.customMetadata?.customer_publish_approved==='true','November 30 approved customer bytes differ');
 assert(await hash(ar)===audit.customMetadata?.sha256&&await hash(sr)===stage.customMetadata?.sha256&&q.stage_sha256===stage.customMetadata?.sha256&&q.content_sha256===digest&&q.status==='VERIFIED_CUSTOMER_PROMOTION'&&q.race_date===date&&q.release_at===due&&q.targets===6&&q.source_sha256===p.source_zip_sha256,'November 30 promotion proof differs');
 assert(ed.race_date===date&&ed.revision===1&&ed.publication_mode==='owner-approved-gpt'&&ed.targets?.length===6,'November 30 edition differs');
 const reader=await readTargetListEdition(env,date);
 assert(reader?.targets?.length===6,'Protected customer reader failed');
 const listing=await publishGPTProductCatalogEntry(env,{category:'Target List',race_date:date,track:''});
 assert(listing?.published&&listing.id,'Target catalog publisher failed');
 const row=await env.STORE_DB.prepare('SELECT p.id,p.category,p.race_date,p.status,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=?').bind(listing.id).first();
 assert(row?.category==='Target List'&&row.race_date===date&&row.status==='published'&&(row.release_at==null||row.release_at<=sqlDue),'Target catalog D1 readback failed');
 const rec=JSON.stringify({status:'VERIFIED_CUSTOMER_CATALOG',race_date:date,product_id:row.id,targets:6,release_at:due,content_sha256:digest,verified_at:new Date(now).toISOString()});
 await env.CARDS_BUCKET.put(marker,rec,{httpMetadata:{contentType:'application/json',cacheControl:'private,no-store'},customMetadata:{sha256:await hash(rec)}});
}

// Dated recovery of the independently verified protected customer edition.
// Use the normal Worker/D1 catalog publisher; no direct database credentials,
// new public endpoint, source mutation or price override. Marker avoids repeats.
export async function registerVerifiedDecember2Target(env,now=Date.now()){
 const date='2026-12-02',due=date+'T08:00:00Z',root=stageRoot+date+'/';
 if(now<Date.parse(due)||now>=Date.parse('2026-12-03T08:00:00Z')||!env?.STORE_DB||!env?.CARDS_BUCKET)return false;
 const b=env.CARDS_BUCKET,marker=root+'customer-catalog-receipt-0001.json';
 if(await b.get(marker))return false;
 const [customer,audit,stage]=await Promise.all([b.get('racing-intelligence/product-tabs/target-list/'+date+'.json'),b.get(root+'review-and-stage-qa-0001.json'),b.get(root+'review-and-stage-0001.json')]);
 if(!customer||!audit||!stage)return false;
 const [raw,ar,sr]=await Promise.all([customer.text(),audit.text(),stage.text()]);
 const digest=await hash(raw),q=JSON.parse(ar),p=JSON.parse(sr),ed=JSON.parse(raw);
 assert(digest==='240fdce4f0016dd819fd6e6a13e1c0109cc8220a573b65804241c7184e7ce14a'&&customer.customMetadata?.content_sha256===digest&&customer.customMetadata?.customer_publish_approved==='true'&&customer.customMetadata?.publication_mode==='owner-approved-gpt','December 2 protected customer bytes differ');
 assert(await hash(ar)===audit.customMetadata?.sha256&&await hash(sr)===stage.customMetadata?.sha256&&q.stage_sha256===stage.customMetadata?.sha256&&q.stage_sha256==='ad8bb0b0dceeeb26e579c76c5ead68b1a70d4fbd8047aa81e7d992039c373036'&&q.customer_sha256===digest&&q.status==='VERIFIED_FUTURE_CUSTOMER_STAGE'&&q.race_date===date&&q.release_at===due&&q.targets===7&&q.review===14&&q.tracks===8&&q.races===65&&q.active_runners===551&&q.source_manifest_sha256===p.source_manifest_sha256&&q.source_manifest_sha256==='a432c33a5f562b9a3e1260a0a18d9a527f4fde5534c8de4f84bcf250a95ef26d','December 2 recovery proof differs');
 assert(ed.race_date===date&&ed.revision===1&&ed.publication_mode==='owner-approved-gpt'&&ed.targets?.length===7,'December 2 customer edition differs');
 const reader=await readTargetListEdition(env,date);
 assert(reader?.revision===1&&reader.targets?.length===7,'Protected customer reader failed');
 const listing=await publishGPTProductCatalogEntry(env,{category:'Target List',race_date:date,track:''});
 assert(listing?.published&&listing.id,'Target catalog publisher failed');
 const row=await env.STORE_DB.prepare('SELECT p.id,p.category,p.race_date,p.status,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.id=?').bind(listing.id).first();
 assert(row?.category==='Target List'&&row.race_date===date&&row.status==='published'&&(row.release_at==null||row.release_at<='2026-12-02 08:00:00'),'Target catalog D1 readback failed');
 const rec=JSON.stringify({status:'VERIFIED_CUSTOMER_CATALOG',race_date:date,product_id:row.id,targets:7,release_at:due,content_sha256:digest,verified_at:new Date(now).toISOString()});
 await b.put(marker,rec,{httpMetadata:{contentType:'application/json',cacheControl:'private,no-store'},customMetadata:{sha256:await hash(rec)}});
 return true;
}

/* Bounded recovery of the already owner-approved December 4 customer object.
   No caller-provided content, prices, identifiers or new write API.
   This is catalog registration only; the protected product is never rewritten. */
export async function registerVerifiedDecember4Target(env,now=Date.now()){
 const date='2026-12-04',due=date+'T08:00:00Z',until='2026-12-05T08:00:00Z';
 if(now<Date.parse(due)||now>=Date.parse(until)||!env?.STORE_DB||!env?.CARDS_BUCKET)return false;
 const b=env.CARDS_BUCKET,root=stageRoot+date+'/',marker=root+'prepared-0001.json',stageKey=root+'revision-0001.json',customerKey='racing-intelligence/product-tabs/target-list/'+date+'.json';
 const expected='097ce50f67e40645cce2e6eacb1b26adef1714f8093b938d27d33d581a344592';
 const lookup=()=>env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.category='Target List' AND p.race_date=? AND COALESCE(TRIM(p.track),'')='' AND p.status<>'archived' AND (p.pdf_key IS NULL OR p.pdf_key='') AND NOT EXISTS(SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id)").bind(date).all();
 const ready=row=>row?.status==='published'&&row.pdf_expires_at==='2026-12-05 08:00:00'&&(!row.release_at||row.release_at<='2026-12-04 08:00:00');
 const [old,existing]=await Promise.all([b.get(marker),lookup()]);
 assert((existing.results||[]).length<=1,'Target catalog identity conflict');
 const prior=existing.results?.[0];
 if(old){
  const raw=await old.text(),q=JSON.parse(raw);
  assert(await hash(raw)===old.customMetadata?.sha256&&q.date===date&&q.sha256===expected&&q.targets===27,'Existing Target completion receipt differs');
  if(ready(prior)&&prior.id===q.product_id)return false;
  throw Error('Target completion receipt/catalog conflict');
 }
 const [stage,customer,manifest]=await Promise.all([b.get(stageKey),b.get(customerKey),b.get('projections/qa/'+date+'/staged-release.json')]);
 if(!stage||!customer||!manifest)return false;
 const [sr,cr,mr]=await Promise.all([stage.text(),customer.text(),manifest.text()]);
 const p=JSON.parse(sr),m=JSON.parse(mr),digest=await hash(cr);
 assert(await hash(sr)===expected&&stage.customMetadata?.sha256===expected&&stage.customMetadata?.stage_only==='true'&&stage.customMetadata?.release_at===due&&p.race_date===date&&p.release_at===due&&p.targets?.length===27,'Approved Target stage identity differs');
 assert(await hash(mr)===p.source_manifest_sha256&&manifest.customMetadata?.customer_publish_approved==='true'&&m.race_date===date&&m.source_sha256===p.source_zip_sha256&&m.status==='VERIFIED_STAGED'&&m.scope==='VERIFIED_COMPLETE_SLATE'&&m.tracks?.length===13&&p.source_receipts?.length===13&&p.source_receipts.every(r=>validTargetTJProof(r.tj_role_receipt,r.runners)&&r.receipt_status==='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME'),'Approved source manifest/receipt differs');
 assert(customer.customMetadata?.content_sha256===digest&&customer.customMetadata?.customer_publish_approved==='true'&&customer.customMetadata?.publication_mode==='owner-approved-gpt'&&customer.customMetadata?.revision==='1','Protected Target customer approval differs');
 const approved={...p.customer_edition,targets:p.customer_edition.targets.map((t,index)=>{
  const field=p.selected_race_full_fields.find(r=>r.track===t.track&&r.race===t.race_number),next={...t,rank:index+1};
  for(const role of ['favorite','attack']){
   const h=field?.runners.find(x=>x.program_number===t[role].program_number);
   assert(h&&roundPercent(h.win_probability_exact)===t[role].win_probability,'Target display source differs');
   next[role]={...t[role],win_probability:roundPercent(h.win_probability_exact),fair_odds:h.fair_odds};
  }return next;
 })};
 assert(JSON.stringify(validateGPTReleasedTargetList(approved))===cr,'Protected customer edition differs from approved stage');
 const reader=await readTargetListEdition(env,date);
 assert(reader?.revision===1&&reader.targets?.length===27,'Protected Target reader failed');
 let pid=prior?.id;
 if(!ready(prior)){
  const result=await publishGPTProductCatalogEntry(env,{category:'Target List',race_date:date,track:''});
  assert(result?.published&&result.id,'Target catalog publisher failed');pid=result.id;
 }
 const rows=(await lookup()).results||[];
 assert(rows.length===1&&ready(rows[0])&&rows[0].id===pid,'Target catalog readback failed');
 const receipt=JSON.stringify({date,sha256:expected,release_at:due,editorial_sha256:p.editorial_sha256,source_sha256:p.source_zip_sha256,product_id:pid,targets:27,original_targets:27,heldSelections:[],display_source_parity:true,max_scored_site_pct_delta:0,catalog_release_at:rows[0].release_at??null,prepared_at:new Date(now).toISOString()});
 await b.put(marker,receipt,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json',cacheControl:'private,no-store'},customMetadata:{sha256:await hash(receipt),release_at:due,stage_only:'false'}});
 const confirmed=await b.get(marker),raw=await confirmed?.text(),q=JSON.parse(raw||'null');
 assert(q&&await hash(raw)===confirmed.customMetadata?.sha256&&q.sha256===expected&&q.product_id===pid&&q.targets===27,'Target catalog receipt readback failed');
 return true;
}

// Date-bound catalog-only recovery of the verified Dec10 stage/customer bytes.
export async function registerVerifiedDecember10Target(env,now=Date.now()){
 const date='2026-12-10',due=date+'T08:00:00Z',until='2026-12-11T08:00:00Z';
 if(now<Date.parse(due)||now>=Date.parse(until)||!env?.STORE_DB||!env?.CARDS_BUCKET)return false;
 const b=env.CARDS_BUCKET,root=stageRoot+date+'/',marker=root+'prepared-0001.json',stageKey=root+'revision-0001.json',customerKey='racing-intelligence/product-tabs/target-list/'+date+'.json';
 const expected='5aab72a37fc4d7b49cf1d4d81c226c64ab18de3e60b797bd2c09a3dc86e5d62d';
 const lookup=()=>env.STORE_DB.prepare("SELECT p.id,p.status,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.category='Target List' AND p.race_date=? AND COALESCE(TRIM(p.track),'')='' AND p.status<>'archived' AND (p.pdf_key IS NULL OR p.pdf_key='') AND NOT EXISTS(SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id)").bind(date).all();
 const ready=row=>row?.status==='published'&&row.pdf_expires_at==='2026-12-11 08:00:00'&&(!row.release_at||row.release_at<='2026-12-10 08:00:00');
 const [old,existing]=await Promise.all([b.get(marker),lookup()]);
 assert((existing.results||[]).length<=1,'Target catalog identity conflict');
 const prior=existing.results?.[0];
 if(old){
  const raw=await old.text(),q=JSON.parse(raw);
  assert(await hash(raw)===old.customMetadata?.sha256&&q.date===date&&q.sha256===expected&&q.targets===21,'Existing Target completion receipt differs');
  if(ready(prior)&&prior.id===q.product_id)return false;
  throw Error('Target completion receipt/catalog conflict');
 }
 const [stage,customer,manifest]=await Promise.all([b.get(stageKey),b.get(customerKey),b.get('projections/qa/'+date+'/staged-release.json')]);
 if(!stage||!customer||!manifest)return false;
 const [sr,cr,mr]=await Promise.all([stage.text(),customer.text(),manifest.text()]);
 const p=JSON.parse(sr),m=JSON.parse(mr),digest=await hash(cr);
 assert(await hash(sr)===expected&&stage.customMetadata?.sha256===expected&&stage.customMetadata?.stage_only==='true'&&stage.customMetadata?.release_at===due&&p.race_date===date&&p.release_at===due&&p.targets?.length===21,'Approved Target stage identity differs');
 assert(await hash(mr)===p.source_manifest_sha256&&manifest.customMetadata?.customer_publish_approved==='true'&&m.race_date===date&&m.source_sha256===p.source_zip_sha256&&m.status==='VERIFIED_STAGED'&&m.scope==='VERIFIED_COMPLETE_SLATE'&&m.tracks?.length===10&&p.source_receipts?.length===10&&p.source_receipts.every(r=>validTargetTJProof(r.tj_role_receipt,r.runners)&&r.receipt_status==='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME'),'Approved source manifest/receipt differs');
 assert(customer.customMetadata?.content_sha256===digest&&customer.customMetadata?.customer_publish_approved==='true'&&customer.customMetadata?.publication_mode==='owner-approved-gpt'&&customer.customMetadata?.revision==='1','Protected Target customer approval differs');
 const approved={...p.customer_edition,targets:p.customer_edition.targets.map((t,index)=>{
  const field=p.selected_race_full_fields.find(r=>r.track===t.track&&r.race===t.race_number),next={...t,rank:index+1};
  for(const role of ['favorite','attack']){
   const h=field?.runners.find(x=>x.program_number===t[role].program_number);
   assert(h&&roundPercent(h.win_probability_exact)===t[role].win_probability,'Target display source differs');
   next[role]={...t[role],win_probability:roundPercent(h.win_probability_exact),fair_odds:h.fair_odds};
  }return next;
 })};
 assert(JSON.stringify(validateGPTReleasedTargetList(approved))===cr,'Protected customer edition differs from approved stage');
 const reader=await readTargetListEdition(env,date);
 assert(reader?.revision===1&&reader.targets?.length===21,'Protected Target reader failed');
 let pid=prior?.id;
 if(!ready(prior)){
  const result=await publishGPTProductCatalogEntry(env,{category:'Target List',race_date:date,track:''});
  assert(result?.published&&result.id,'Target catalog publisher failed');pid=result.id;
 }
 const rows=(await lookup()).results||[];
 assert(rows.length===1&&ready(rows[0])&&rows[0].id===pid,'Target catalog readback failed');
 const receipt=JSON.stringify({date,sha256:expected,release_at:due,editorial_sha256:p.editorial_sha256,source_sha256:p.source_zip_sha256,product_id:pid,targets:21,original_targets:21,heldSelections:[],display_source_parity:true,max_scored_site_pct_delta:0,catalog_release_at:rows[0].release_at??null,prepared_at:new Date(now).toISOString()});
 await b.put(marker,receipt,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json',cacheControl:'private,no-store'},customMetadata:{sha256:await hash(receipt),release_at:due,stage_only:'false'}});
 const confirmed=await b.get(marker),raw=await confirmed?.text(),q=JSON.parse(raw||'null');
 assert(q&&await hash(raw)===confirmed.customMetadata?.sha256&&q.sha256===expected&&q.product_id===pid&&q.targets===21,'Target catalog receipt readback failed');
 return true;
}


