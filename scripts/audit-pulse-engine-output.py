#!/usr/bin/env python3
"""Read-only integration QA against the housed TRI/F4 production output.
No scoring, private data publication, or remote writes. The actual Worker
selector runs with a memory-only bucket adapter; only aggregate counts leave
the runner. Do not upload the input or subprocess stdout as artifacts.
"""
import collections
import datetime
import json
import os
import re
import subprocess
from zoneinfo import ZoneInfo
import boto3

BUCKET = "rail-and-rye-private-cards"
NOW = datetime.datetime.now(ZoneInfo("America/New_York"))
DAY = (NOW.date() - datetime.timedelta(days=NOW.hour < 3)).isoformat()
DAYS = os.getenv("PULSE_ENGINE_AUDIT_DATES", DAY).split(",")
assert 1 <= len(DAYS) <= 7 and all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) for day in DAYS)
client = boto3.client("s3", region_name="auto",
    endpoint_url="https://" + os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"] + ".r2.cloudflarestorage.com",
    aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"],
    aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"])
JS = """
import fs from 'node:fs';
import path from 'node:path';
import {readRaceDayPulse,paceInsightsForRace,certifiedSameState,certifiedRaceReplay,certifiedPulseField,certifiedRevisionPairs} from './src/race-day-pulse.js';
import {SSRE_VERSION,requireSSRERelease} from './src/ssre-release-gate.js';
import {SSRE_VERSION as PRIOR_VERSION,requireSSRERelease as verifyPriorEdition} from './src/pulse-prior-edition-gate.js';
import {digest,verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';
const {date,now,objects}=JSON.parse(fs.readFileSync(0,'utf8'));
const map=new Map(objects.map(x=>[x.key,x]));
const counts={dashboard_tracks:0,original_tracks:0,final_tracks:0,paired_tracks:0,final_without_baseline:0,unverified_lineage:0,certified_lineage:0,active_field_changes:0,eligible_items:0};
const hash=/^[a-f0-9]{64}$/i;
counts.pace_provenance_tracks=0;counts.pace_held_tracks=0;counts.race_pace_changes_verified=0;counts.pace_fit_or_race_changes_verified=0;counts.pace_candidates_held_provenance=0;
const levels=new Set(['weak','moderate','strong']);
for(const [key,v] of map){
  if(key.startsWith('race-day-pulse/prescratch/')){counts.original_tracks++;continue;}
  if(key.startsWith('race-day-pulse/same-state/')){counts.same_state_tracks=(counts.same_state_tracks||0)+1;continue;}
  if(!key.startsWith('projections/dashboard/'))continue;
  counts.dashboard_tracks++;
  const c=v.card;
  if(c?.projection_status!=='scratch_final')continue;
  counts.final_tracks++;
  const old=map.get(key.replace('projections/dashboard/','race-day-pulse/prescratch/'))?.card;
  if(!old){counts.final_without_baseline++;continue;}
  counts.paired_tracks++;
  const original=old.model_receipts||{},receipts=c.model_receipts||{},proof=c.parent_replay_proof||{},stored=proof.stored_parent_receipts;
  const direct=hash.test(original.f4_sha256||'')&&original.f4_sha256===receipts.prescratch_parent_sha256;
  const replay=stored&&Object.keys(stored).length===Object.keys(original).length&&Object.entries(original).every(([k,v])=>stored[k]===v)&&hash.test(proof.replay_tri_sha256||'')&&proof.replay_f4_sha256===receipts.prescratch_parent_sha256;
  if(!(direct||replay))counts.unverified_lineage++;else counts.certified_lineage++;
  const provenance=old.badge_evaluator_version==='TBS_FACTOR_BADGE_EVALUATOR_V1_2_6_FIT_CLASS_FORM_GUARDS'&&hash.test(old.badge_source_sha256||'')&&hash.test(v.metadata?.badge_sha256||'');
  if(provenance)counts.pace_provenance_tracks++;else counts.pace_held_tracks++;
  const prev=new Map((old.races||[]).map(r=>[r.race_number,r]));
  for(const race of c.races||[]){const p=prev.get(race.race_number);if(!p)continue;const a=new Set((p.entries||[]).map(e=>String(e.program_number)));if((race.entries||[]).some(e=>!a.has(String(e.program_number))))counts.active_field_changes++; if(direct||replay){const pace=paceInsightsForRace(date,c.track_name,p,race,null);if(provenance){counts.pace_fit_or_race_changes_verified+=pace.length;counts.race_pace_changes_verified+=pace.filter(x=>x.race_pace).length;}else counts.pace_candidates_held_provenance+=pace.length;}}
}
const bucket={
  async list({prefix}){return {objects:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,uploaded:new Date(map.get(key).uploaded||now)})),truncated:false};},
  async get(key){const o=map.get(key);return o?{etag:o.etag,customMetadata:o.metadata||{},async json(){return o.card;},async text(){return o.raw??JSON.stringify(o.card);}}:null;},
  async put(key,body,options){if(!key.startsWith('race-day-pulse/public/'))throw Error('Unexpected simulated write');map.set(key,{card:JSON.parse(body),metadata:options.customMetadata,etag:'memory-only'});return {etag:'memory-only'};}
};
const result=await readRaceDayPulse({CARDS_BUCKET:bucket},now);
if(result.date!==date||result.status!=='ok')throw Error('Worker integration audit failed');
const byKind={};
for(const item of result.items){if(item.date!==date||item.id.startsWith('demo-')||!item.hub_url?.startsWith('/intelligence/race-cards/'))throw Error('Invalid public output');if(/model_receipts|f4_probabilities|parent_replay_proof|win_probability_exact/.test(JSON.stringify(item)))throw Error('Private field leak');byKind[item.kind]=(byKind[item.kind]||0)+1;}
counts.eligible_items=result.items.length;
const releaseTracks=[],replayDiagnostics=[];
for(const [key,v] of map){
 if(!key.startsWith('projections/dashboard/'))continue;
 const c=v.card,t=key.split('/').pop(),priorEdition=date==='2026-11-28'&&c.ssre_version===PRIOR_VERSION;
 const original=map.get(key.replace('projections/dashboard/',date>='2026-11-28'&&!priorEdition?'race-day-pulse/same-state/':'race-day-pulse/prescratch/'))||(!priorEdition&&map.get(key.replace('projections/dashboard/','race-day-pulse/race-replay/')));
 const proof=map.get('projections/qa/'+date+'/final-fields/'+t);
 const ordered=map.get('projections/f4-ordered/'+date+'/'+t);
 let status='PRESCRATCH_OR_PENDING';
 if(c?.projection_status==='scratch_final'){
  status='HELD_ENGINE_OR_RECEIPT';
  const version=priorEdition?PRIOR_VERSION:SSRE_VERSION;
  if(original&&proof&&ordered&&(date<'2026-11-28'||SSRE_VERSION==='1.4.1')&&c.ssre_version===version&&v.metadata?.engine_version===version&&proof.metadata?.customer_publish_approved==='true'){
   try{
    if(await digest(v.raw)!==proof.card.dashboard_sha256||await digest(ordered.raw)!==proof.card.ordered_sha256)throw Error('hash');
    verifyFinalFieldReceipt(proof.card,c,ordered.card,now);
    (priorEdition?verifyPriorEdition:requireSSRERelease)(proof.card,c,ordered.card);
    if(date>='2026-11-28'&&!priorEdition){
      const object=await bucket.get(key);
      if(!await certifiedSameState({CARDS_BUCKET:bucket},c,object,date,now)&&!await certifiedRaceReplay({CARDS_BUCKET:bucket},c,object,date,now,reason=>replayDiagnostics.push({track:t,reason})))throw Error('same-state baseline or exact replay proof');
    }
    status=priorEdition?'OWNER_RESTORED_PRIOR_EDITION_VERIFIED':'CURRENT_ENGINE_RECEIPT_VERIFIED';
   }catch{}
  }
 }
 const independent=await certifiedPulseField({CARDS_BUCKET:bucket},date,'race-day-pulse/certified-field/'+date+'/'+t,now);
 if(independent&&status!=='CURRENT_ENGINE_RECEIPT_VERIFIED')status='CURRENT_ENGINE_RECEIPT_VERIFIED';
 const rev=await certifiedRevisionPairs({CARDS_BUCKET:bucket},c,await bucket.get(key),date,now);
 if(rev)status='CURRENT_ENGINE_RECEIPT_VERIFIED';
 const eligible=result.items.filter(i=>i.track===c?.track_name).length;
 if(eligible&&date>='2026-11-28'&&!['CURRENT_ENGINE_RECEIPT_VERIFIED','OWNER_RESTORED_PRIOR_EDITION_VERIFIED'].includes(status))throw Error('Uncertified Pulse output');
 if(priorEdition&&result.items.some(i=>i.track===c.track_name&&(/^belmont/i.test(i.track))&&[2,4].includes(i.race_number)))throw Error('Superseded Belmont insight survived');
 releaseTracks.push({track:c?.track_name||t,status,eligible});
}
counts.replay_diagnostics=replayDiagnostics;
counts.release_tracks=releaseTracks.sort((a,b)=>a.track.localeCompare(b.track));

if(process.env.PULSE_FAVORITE_QA==='true'){
 const held=[];
 for(const [key,v] of map){
   if(!key.startsWith('projections/dashboard/')||v.card?.projection_status!=='scratch_final')continue;
   const old=map.get(key.replace('projections/dashboard/','race-day-pulse/prescratch/'))?.card;
   if(!old)continue;
   for(const race of v.card.races){
     const prior=old.races.find(r=>r.race_number===race.race_number);if(!prior)continue;
     const a=[...prior.entries].sort((a,b)=>b.win_probability_exact-a.win_probability_exact)[0],b=[...race.entries].sort((a,b)=>b.win_probability_exact-a.win_probability_exact)[0];
     if(!a||!b||!race.scratches?.some(e=>String(e.program_number)===String(a.program_number)))continue;
     if(result.items.some(i=>i.track===v.card.track_name&&i.race_number===race.race_number&&i.kind==='FAVORITE_SCRATCHED'))continue;
     const priorNew=prior.entries.find(e=>String(e.program_number)===String(b.program_number));
     held.push({track:v.card.track_name,race:race.race_number,original:a.horse_name,originalProgram:a.program_number,replacement:b.horse_name,replacementProgram:b.program_number,originalPwin:priorNew?.win_probability_exact??null,revisedPwin:b.win_probability_exact,surfaceBefore:prior.surface,surfaceAfter:race.surface,added:race.entries?.filter(e=>!prior.entries.some(o=>String(o.program_number)===String(e.program_number))).length});
   }
 }
 counts.held_favorite_diagnostics=held;
}
// Explicit private rehearsal only: ephemeral, sanitized output for browser rendering.
// Never export the source objects, receipts, or full runner matrices.
if(process.env.PULSE_PRIVATE_REHEARSAL_DIR){
 const dir=process.env.PULSE_PRIVATE_REHEARSAL_DIR;
 fs.writeFileSync(path.join(dir,date+'.json'),JSON.stringify(result),{mode:0o600});
}
console.log(JSON.stringify({date,...counts,byKind}));
"""
for day in DAYS:
    objects = []
    for root in ("projections/dashboard/"+day+"/", "race-day-pulse/prescratch/"+day+"/", "race-day-pulse/same-state/"+day+"/", "race-day-pulse/same-state-proof/"+day+"/", "race-day-pulse/race-replay/"+day+"/", "race-day-pulse/certified-field/"+day+"/", "race-day-pulse/revision-pairs/"+day+"/", "race-day-pulse/staging/"+day+"/", "projections/f4-ordered/"+day+"/", "projections/qa/"+day+"/final-fields/", "projections/qa/"+day+"/scratch", "projections/qa/"+day+"/ssre-1.3.2/", "projections/qa/"+day+"/ssre-1.4.0/", "projections/qa/"+day+"/ssre-1.4.1/", "projections/qa/"+day+"/staged-release.json"):
        for page in client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix=root):
            for obj in page.get("Contents", []):
                key = obj["Key"]
                pattern = r"(?:\d+-parent/[a-z0-9-]+-dashboard|\d+/[a-z0-9-]+-before-dashboard-[a-f0-9]{16})\.json" if root.endswith("/scratch") else r"[a-z0-9-]+\.json"
                if root.endswith(("/ssre-1.3.2/", "/ssre-1.4.0/", "/ssre-1.4.1/")): pattern = r"[a-z0-9-]+-before-(?:proof|dashboard)-[a-f0-9]{16}\.json"
                if not (key == root and root.endswith("/staged-release.json")) and not re.fullmatch(pattern, key[len(root):]):
                    continue
                response = client.get_object(Bucket=BUCKET, Key=key)
                body = response["Body"].read(2_000_001)
                if len(body)>2_000_000: raise RuntimeError("Source object exceeds QA budget")
                objects.append({"key":key,"card":json.loads(body),"raw":body.decode("utf-8"),"metadata":response.get("Metadata",{}),"etag":response.get("ETag","").strip('"'),"uploaded":obj["LastModified"].isoformat()})
    # Replay at end of historical racing day, not after the next 3am rollover.
    instant = NOW if day == DAY else datetime.datetime.combine(datetime.date.fromisoformat(day),datetime.time(23,59),tzinfo=NOW.tzinfo)
    p = subprocess.run(["node","--input-type=module","-e",JS],input=json.dumps({"date":day,"now":int(instant.timestamp()*1000),"objects":objects}),text=True,capture_output=True)
    if p.returncode: raise RuntimeError("Worker integration QA failed; private subprocess output suppressed")
    report=json.loads(p.stdout)
    print("PULSE_ENGINE_AUDIT "+json.dumps(report,sort_keys=True))
