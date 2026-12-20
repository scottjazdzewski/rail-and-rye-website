// Adapter for the existing atomic scratch receiver, after final field, SSRE,
// F4, PCI, Pulse, and source gates. Does not write storage or score horses.
import {createHash} from 'node:crypto';
import {qualifyNativePickRevision} from './native-pick-revision.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
const parse=o=>JSON.parse(o.raw);
const approved=o=>o?.meta?.customer_publish_approved==='true';
export function prepareNativeScratchPick({date,slug,track,objects,priorCardRaw,finalCardRaw,revision,customerReference}){
 const get=k=>objects[k],primary=get('projections/qa/'+date+'/staged-release.json');
 const initial=primary&&parse(primary).tracks.some(t=>t.slug===slug);
 const manifest=initial?primary:get('projections/qa/'+date+'/supplements/'+slug+'/staged-release.json');
 const sr=get('pick-tickets/native-reference-stage/'+date+(initial?'':'/'+slug)+'.json');
 need(sr&&approved(manifest),'Original native stage or manifest absent');
 const s=parse(sr),m=parse(manifest),pin=sha(sr.raw);
 need(sr.meta.stage_only==='true'&&sr.meta.customer_publish_approved==='false'&&sr.meta.sha256===pin&&sr.meta.reference_policy===s.policy&&sr.meta.edition===s.edition&&sr.meta.release_at===s.release_at&&sr.meta.source_sha256===s.source_sha256&&manifest.meta.release_at===s.release_at&&m.scope==='OWNER_TIMEFORM_NATIVE_CORE_V1'&&m.status==='VERIFIED_STAGED'&&m.race_date===date&&s.date===date&&m.source_sha256===s.source_sha256&&m.release_at===s.release_at,'Original approved native stage binding');
 const original=s.tracks.find(t=>t.slug===slug),mt=m.tracks.find(t=>t.slug===slug);
 need(original?.track===track&&mt?.name===track&&original.source_card_sha256===mt.dashboard_sha256,'Original track pin');
 need(revision.original_stage_sha256===pin&&revision.original_card_sha256===original.source_card_sha256&&revision.date===date,'Local correction not anchored to original stage');
 // The client transmits only display rows. The receiver derives the canonical
 // hash from its independently validated final card, not a client-supplied pin.
 const final=JSON.parse(finalCardRaw),prior=JSON.parse(priorCardRaw),a={...revision.track,source_card_sha256:sha(finalCardRaw)};
 need(final.track_name===track&&prior.track_name===track&&a.slug===slug&&a.track===track,'Track identity');
 const root='production/scratch-release/'+date+'/'+slug+'/',ck='projections/dashboard/'+date+'/'+slug+'.json',sk='pick-tickets/native-scratch-stage/'+date+'/'+slug+'.json';
 let originalCardRaw=priorCardRaw,previousAcceptedTrack=null,previousCardRaw=null,previousAcceptedSha=null;
 const prev=get(sk);
 if(sha(priorCardRaw)!==original.source_card_sha256){
  const latest=get(root+'latest.json');need(approved(latest)&&latest.meta.content_sha256===sha(latest.raw),'Previous release approval');
  const old=parse(latest),imm=get(root+'receipts/'+old.packet_sha256+'.json');
  need(old.status==='VERIFIED_SCRATCH_RELEASE'&&old.date===date&&old.slug===slug&&old.track===track&&approved(imm)&&imm.raw===latest.raw&&imm.meta.content_sha256===latest.meta.content_sha256&&old.objects[ck]===sha(priorCardRaw)&&approved(prev)&&prev.meta.content_sha256===sha(prev.raw)&&old.objects[sk]===sha(prev.raw),'Previous scratch revision binding');
  const v=parse(prev);need(v.original_stage_sha256===pin&&v.original_card_sha256===original.source_card_sha256&&v.track.source_card_sha256===sha(priorCardRaw),'Previous native stage binding');
  const archive=get(root+'previous/'+original.source_card_sha256+'.json');need(approved(archive)&&sha(archive.raw)===original.source_card_sha256,'Original canonical archive missing');
  originalCardRaw=archive.raw;previousAcceptedTrack=v.track;previousCardRaw=priorCardRaw;previousAcceptedSha=sha(JSON.stringify(v.track));
 } else need(!prev,'Unexpected existing scratch stage against morning parent');
 const before=new Map(prior.races.map(r=>[r.race_number,r]));
 const affected=final.races.filter(r=>JSON.stringify(r)!==JSON.stringify(before.get(r.race_number))).map(r=>r.race_number);
 const qualified=qualifyNativePickRevision({originalStageRaw:sr.raw,originalStageSha:pin,originalCardRaw,finalCardRaw,revision:a,affectedRaces:affected,customerReference,previousAcceptedTrack,previousCardRaw,previousAcceptedSha});
 const raw=JSON.stringify({policy:'OWNER_TIMEFORM_NATIVE_SCRATCH_PICK_V1',date,original_stage_sha256:pin,original_card_sha256:original.source_card_sha256,track:a});
 return {key:sk,object:{raw,meta:{customer_publish_approved:'true',content_sha256:sha(raw),source_sha256:sha(finalCardRaw),original_stage_sha256:pin}},sequences:qualified.sequences,display:qualified.display};
}
