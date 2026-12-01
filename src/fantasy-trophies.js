// Master Trophy Room V2. Derived from settled results; no scoring effects.
export const TROPHY_VERSION="V2";
const tiers=["Bronze","Silver","Gold","Platinum","Diamond"];
const rules=[
 ["winners","Career winners",[25,100,250,500,1000]],
 ["earnings","Career purse earnings",[250000000,1000000000,2500000000,5000000000,10000000000]],
 ["streak","Winning-day streak",[5,10,15,25,50]],
 ["daily","Single-day winners",[8,10,12,13,15]]
];
const titleRules=[["week","Weekly champion",3],["month","Monthly champion",10],["year","Annual champion",50]];
const shift=(date,n)=>{const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
function bounds(date,kind){
 if(kind==="week"){const start=shift(date,-((new Date(date+"T00:00:00Z").getUTCDay()+6)%7));return [start,shift(start,6)];}
 if(kind==="month"){const start=date.slice(0,7)+"-01",d=new Date(start+"T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+1);return [start,shift(d.toISOString().slice(0,10),-1)];}
 return [date.slice(0,4)+"-01-01",date.slice(0,4)+"-12-31"];
}
export function buildTrophyCase(profile,snapshots,accountId,asOf,pendingDates=[]){
 const days=[...(profile.history||[])].sort((a,b)=>a.date.localeCompare(b.date));let streak=0,best=0,daily=0;
 for(const d of days){streak=d.winners>=5?streak+1:0;best=Math.max(best,streak);daily=Math.max(daily,d.winners||0);}
 const values={winners:profile.winners||0,earnings:profile.earnedCents||0,streak:best,daily};
 const categories=rules.map(([id,category,targets])=>{const value=values[id],i=targets.reduce((j,target,k)=>value>=target?k:j,-1),next=targets[i+1]??null;return {id,category,value,earned:i>=0,tier:i<0?null:tiers[i],grade:i<=0?"G3":i===1?"G2":"G1",target:i<0?targets[0]:targets[i],nextTarget:next,nextTier:next==null?null:tiers[i+1]};});
 const latest=new Map();for(const s of snapshots){if(s.competition!=="beta"||s.date>=asOf)continue;const old=latest.get(s.date);if(!old||s.revision>old.revision)latest.set(s.date,s);}
 const championships=titleRules.map(([id,name,minDays])=>{
  const minPlayers=10,periods=new Map();
  for(const s of latest.values()){
   const [start,end]=bounds(s.date,id);if(end>=asOf||pendingDates.some(d=>d>=start&&d<=end))continue;
   const p=periods.get(start)||{start,end,players:new Map()};periods.set(start,p);
   for(const e of s.entries){if(e.lateException||!e.rostered||!Number.isFinite(e.earnedCents))continue;const a=p.players.get(e.accountId)||{days:0,earnings:0};a.days++;a.earnings+=e.earnedCents;p.players.set(e.accountId,a);}
  }
  const wins=[];for(const p of periods.values()){const eligible=[...p.players].filter(([,v])=>v.days>=minDays);if(eligible.length<minPlayers)continue;const max=Math.max(...eligible.map(([,v])=>v.earnings));if(max>0&&eligible.some(([k,v])=>k===accountId&&v.earnings===max))wins.push({start:p.start,end:p.end});}
  wins.sort((a,b)=>b.end.localeCompare(a.end));return {id,name,minDays,minPlayers,count:wins.length,lastWon:wins[0]||null};
 });
 return {version:TROPHY_VERSION,winnerCircle:values.winners>=1,categories,championships,earnedCount:categories.filter(a=>a.earned).length+championships.reduce((n,a)=>n+a.count,0)};
}
