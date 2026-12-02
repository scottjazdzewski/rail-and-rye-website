// Google ID tokens are bearer credentials. Validate signature, audience, issuer,
 // lifetime and the browser-bound, single-use nonce before using the Gmail identity.
const keysUrl="https://www.googleapis.com/oauth2/v3/certs";
let keyCache={keys:[],until:0};
const decoder=new TextDecoder("utf-8",{fatal:true});
function decode(value){
 if(typeof value!=="string"||!value||!/^[A-Za-z0-9_-]+$/.test(value))throw Error("Invalid encoding");
 const base=value.replace(/-/g,"+").replace(/_/g,"/");
 return Uint8Array.from(atob(base.padEnd(Math.ceil(base.length/4)*4,"=")),c=>c.charCodeAt(0));
}
function jsonPart(value){return JSON.parse(decoder.decode(decode(value)));}
async function loadKeys(force=false){
 if(!force&&keyCache.until>Date.now())return keyCache.keys;
 const r=await fetch(keysUrl,{headers:{Accept:"application/json"}});
 if(!r.ok)throw Error("Identity provider unavailable");
 const data=await r.json();
 if(!Array.isArray(data.keys)||!data.keys.length)throw Error("No identity signing keys");
 keyCache={keys:data.keys,until:Date.now()+5*60*1000};
 return keyCache.keys;
}
export function googleClientId(env){
 const value=String(env.GOOGLE_MEMBER_CLIENT_ID||"").trim();
 return /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value)?value:null;
}
export async function verifiedGoogleGmail(token,clientId,nonce){
 if(typeof token!=="string"||token.length>8192||!clientId||!/^[a-f0-9]{64}$/.test(nonce))return null;
 try{
  const parts=token.split(".");if(parts.length!==3)return null;
  const header=jsonPart(parts[0]),claims=jsonPart(parts[1]);
  if(header.alg!=="RS256"||typeof header.kid!=="string"||header.kid.length>128)return null;
  const now=Math.floor(Date.now()/1000);
  if(!["accounts.google.com","https://accounts.google.com"].includes(claims.iss)||
     claims.aud!==clientId||(claims.azp!==undefined&&claims.azp!==clientId)||
     !Number.isSafeInteger(claims.exp)||claims.exp<=now||
     !Number.isSafeInteger(claims.iat)||claims.iat>now+60||claims.iat<now-600||
     claims.nonce!==nonce||claims.email_verified!==true||
     typeof claims.sub!=="string"||!claims.sub||claims.sub.length>255||
     typeof claims.email!=="string"||!/^([^\s@]+)@gmail\.com$/i.test(claims.email)||claims.email.length>254)return null;
  const match=k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig");
  let jwk=(await loadKeys()).find(match);
  // Retry once after a real key rotation; avoid repeated external fetches for invalid kid values.
  if(!jwk&&keyCache.until<Date.now()+4*60*1000)jwk=(await loadKeys(true)).find(match);
  if(!jwk)return null;
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  const ok=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
  return ok?claims.email.toLowerCase():null;
 }catch{return null;}
}
