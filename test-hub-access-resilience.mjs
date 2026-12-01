import assert from "node:assert/strict";
import {createHash,createHmac,webcrypto} from "node:crypto";
import {handleProductTabs} from "./src/product-tabs.js";
import {readFileSync} from "node:fs";
globalThis.crypto??=webcrypto;
const url=new URL("https://example.test/api/product-tabs/access");
const owner="owner@example.test",secret="synthetic-test-signing-key",token="a".repeat(64);
const id="a0000000-0000-4000-8000-000000000001",product="b0000000-0000-4000-8000-000000000002";
const exp=String(Math.floor(Date.now()/1000)+3600);
const signed=id+"."+exp+"."+createHmac("sha256",secret).update("rr-product-tab-v1|"+id+"|"+exp).digest("hex");
const day=new Date().toISOString().slice(0,10);
const expiry=new Date(Date.now()+7200000).toISOString();
const cookie="__Host-rr_product_tab="+encodeURIComponent(signed);
const member="__Host-rr_member="+token;
const mock=(mode)=>{let calls=[];return {calls,env:{ADMIN_EMAIL:owner,RR_DELIVERY_SIGNING_KEY:secret,STORE_DB:{prepare(sql){
 calls.push(sql);
 assert.ok(!/CREATE |UPDATE |ALTER |INSERT |FROM products WHERE status/i.test(sql),"Access read must not provision schema or fetch catalog");
 return {bind(...args){return {async first(){
 if(mode==="failure")throw Error("Synthetic database failure");
 if(sql.includes("FROM membership_sessions")){assert.equal(args[0],createHash("sha256").update(token).digest("hex"));return mode==="owner"?{email:owner}:null}
 if(sql.includes("FROM orders o JOIN products")){assert.equal(args[0],id);if(mode==="owner")throw Error("Owner must bypass order reads");return mode==="purchase"?{id,product_id:product,status:"paid",paid_at:new Date(Date.now()-1000).toISOString(),access_days:1,pdf_expires_at:expiry,catalog_pdf_key:"__rr_tab_access__",category:"Race Cards",race_date:day,track:"Parx Racing",title:"Parx Racing"}:null}
 throw Error("Unexpected SQL");
 }}}}}}}}};
const read=async (mode,cookies="")=>{const {env,calls}=mock(mode);const res=await handleProductTabs(new Request(url,{headers:{cookie:cookies}}),env,url);assert.match(res.headers.get("Cache-Control"),/no-store/);return {status:res.status,body:await res.json(),calls}};
let x=await read("owner",member+"; "+cookie);assert.equal(x.status,200);assert.equal(x.body.universal_access,true);assert.equal(x.calls.length,1);
x=await read("guest");assert.equal(x.status,200);assert.equal(x.body.universal_access,false);assert.deepEqual(x.body.days,[]);assert.equal(x.calls.length,0);
x=await read("guest",member);assert.equal(x.status,200);assert.equal(x.body.universal_access,false);assert.deepEqual(x.body.days,[]);
x=await read("purchase",cookie);assert.equal(x.status,200);assert.equal(x.body.universal_access,false);assert.equal(x.body.days.length,1);assert.equal(x.body.days[0].product_id,product);assert.equal(x.body.days[0].track,"Parx Racing");
x=await read("purchase",cookie.slice(0,-1)+(cookie.endsWith("a")?"b":"a"));assert.equal(x.status,200);assert.deepEqual(x.body.days,[]);assert.equal(x.calls.length,0);
x=await read("failure",member);assert.equal(x.status,503);assert.ok(!x.body.universal_access);
const js=readFileSync("public/assets/rr-commerce-hub.js","utf8");new Function(js);assert.match(js,/load\("\/api\/product-tabs\/access"\)/);
assert.match(readFileSync("public/store/index.html","utf8"),/rr-commerce-hub\.js\?v=8/);
console.log("PASS: lightweight guest, signed owner with old order cookie, expired member, paid purchase, tampered purchase, fail-closed database error, fresh hub asset");
