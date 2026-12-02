// Backup credentials: never store a raw password or recovery code.
export const PASSWORD_ITERATIONS=600000;
const enc=new TextEncoder();
export function randomHex(bytes=32){
 const value=crypto.getRandomValues(new Uint8Array(bytes));
 return Array.from(value,x=>x.toString(16).padStart(2,"0")).join("");
}
export function validPassword(value){
 return typeof value==="string"&&Array.from(value).length>=15&&Array.from(value).length<=128&&enc.encode(value).length<=512;
}
export async function hashPassword(password,salt,iterations=PASSWORD_ITERATIONS){
 if(!/^[0-9a-f]{32}$/.test(salt)||iterations!==PASSWORD_ITERATIONS)throw Error("Invalid password hash parameters");
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const saltBytes=Uint8Array.from(salt.match(/../g),x=>parseInt(x,16));
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:saltBytes,iterations},key,256);
 return Array.from(new Uint8Array(bits),x=>x.toString(16).padStart(2,"0")).join("");
}
export function equalHash(a,b){
 if(typeof a!=="string"||typeof b!=="string"||a.length!==64||b.length!==64)return false;
 let difference=0;
 for(let i=0;i<64;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);
 return difference===0;
}
export function normalizeRecoveryCode(value){
 if(typeof value!=="string"||value.length>40)return null;
 const raw=value.trim().replace(/-/g,"").toLowerCase();
 return /^[0-9a-f]{32}$/.test(raw)?raw:null;
}
export function generateRecoveryCodes(count=8){
 return Array.from({length:count},()=>randomHex(16).match(/.{8}/g).join("-"));
}
export async function recoveryCodeHash(email,code){
 const raw=normalizeRecoveryCode(code);
 if(!raw)throw Error("Invalid recovery code");
 const hash=await crypto.subtle.digest("SHA-256",enc.encode("rr-recovery-v1:"+email+":"+raw));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
}
