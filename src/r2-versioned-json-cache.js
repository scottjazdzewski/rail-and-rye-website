// Private, isolate-local cache of completed R2 JSON reads. Never cache a
// response, entitlement, mutable publication pointer, or unversioned listing.
// Every caller first obtains a fresh strongly consistent R2 listing.
// A new upload (including metadata-only changes) gets a new R2 version.
// Cache only plain strings/metadata, never a request-bound stream or promise.
const MAX_BYTES=8*1024*1024,MAX_ITEMS=128,MAX_OBJECT=1024*1024;
const entries=new Map();let bytes=0;
function keyFor(ref){return typeof ref?.version==="string"&&ref.version&&typeof ref.key==="string"?JSON.stringify([ref.key,ref.version]):null;}
function view(entry){return {key:entry.key,version:entry.version,etag:entry.etag,size:entry.size,customMetadata:{...entry.metadata},text:async()=>entry.raw,json:async()=>JSON.parse(entry.raw)};}
export async function readListedJsonObject(bucket,ref){
 const key=keyFor(ref);
 if(!key||!ref.key.endsWith(".json")||!Number.isFinite(ref.size)||ref.size>MAX_OBJECT||ref.size<0)return bucket.get(ref.key);
 const hit=entries.get(key);
 if(hit){entries.delete(key);entries.set(key,hit);return view(hit);}
 const file=await bucket.get(ref.key);
 if(!file)return null;
 // If the upload changed between list and get, do not bind fresh bytes to an old version.
 if(file.version!==ref.version||file.key!==ref.key||file.size>MAX_OBJECT)return file;
 const raw=await file.text(),metadata={...file.customMetadata};
 const weight=2*(raw.length+JSON.stringify(metadata).length+key.length)+256;
 const entry={key:file.key,version:file.version,etag:file.etag,size:file.size,raw,metadata,weight};
 if(weight<=MAX_BYTES){
  const existing=entries.get(key);if(existing){bytes-=existing.weight;entries.delete(key);}
  while(entries.size>=MAX_ITEMS||bytes+weight>MAX_BYTES){const oldest=entries.keys().next().value;if(oldest===undefined)break;bytes-=entries.get(oldest).weight;entries.delete(oldest);}
  entries.set(key,entry);bytes+=weight;
 }
 return view(entry);
}
