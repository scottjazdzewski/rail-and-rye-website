import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import {PREVIEW_LIVE_FEEDS,PREVIEW_DIAGNOSTIC_FEEDS,PREVIEW_LIVE_OFFICIAL_NEWS_PAGES,PREVIEW_OFFICIAL_NEWS_PAGES,PREVIEW_LIVE_JSON_SOURCES,handleRacingWire,handlePreviewRacingWire,handleAdminRacingWire,previewExternalItems,parseRacingRss,parseOfficialNewsPage,parseOneStNewsPage,parseBreedersCupNewsPage,parseFasigNewsArchive,parseOfficialJsonItems,categorize,refreshRacingWire,testPreviewRssFeeds,groupRacingWireStories,curateRacingWireStories,scoreRacingWireItem,subjectKind,socialPreview} from './src/racing-wire.js';
const db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE journal_articles (id TEXT PRIMARY KEY,slug TEXT,title TEXT,category TEXT,excerpt TEXT,publish_date TEXT,status TEXT,created_at TEXT);");
db.prepare("INSERT INTO journal_articles VALUES (?,?,?,?,?,?,?,?)").run(
 'one','breeders-cup-briefing','Breeders Cup briefing','Racing','Original analysis of the Saturday championship card.','2026-10-31','published','2026-10-31 12:00:00');
db.prepare("INSERT INTO journal_articles VALUES (?,?,?,?,?,?,?,?)").run(
 'two','private-draft','Unpublished private results','Industry','This must not be visible.','2026-11-01','draft','2026-10-31 13:00:00');
db.prepare("INSERT INTO journal_articles VALUES (?,?,?,?,?,?,?,?)").run(
 'three','horse-update','Horse retires after big stakes','Horses','An archived story must stay hidden.','2026-10-30','archived','2026-10-30 12:00:00');
const STORE_DB={prepare(sql){
 const statement=db.prepare(sql);
 const bound=(args=[])=>({
   bind(...next){return bound(next)},
   all(){return {results:statement.all(...args)}},
   first(){return statement.get(...args)||null},
   run(){statement.run(...args);return {success:true}}
 });
 return bound();
}};
const env={STORE_DB,RR_SOCIAL_FEEDS:'off'};
const root='https://railandryeracing.com/api/racing-wire';
const req=new Request(root);
const reply=await handleRacingWire(req,env);
assert.equal(reply.status,200);
const body=await reply.json();
assert.equal(body.items.length,1);
assert.equal(body.items[0].url,'/journal/breeders-cup-briefing/');
assert.equal(body.items[0].source,'Rail & Rye');
assert.equal(body.items[0].category,'Stakes');
assert.equal(body.source_count,0,'No unlicensed external publisher enabled by default');
assert.ok(!JSON.stringify(body).includes('private-draft'));
assert.ok(!JSON.stringify(body).includes('horse-update'));
assert.equal((await handleRacingWire(new Request(root,{method:'POST'}),env)).status,405);

const adminFeedFetch=async url=>{
 const feed=PREVIEW_LIVE_FEEDS.find(x=>x.url===url);
 if(!feed)return new Response('',{status:404});
 if(feed.id!=='tdn-all')return new Response('<rss><channel></channel></rss>',{status:200,headers:{'Content-Type':'application/rss+xml'}});
 const recent=new Date(Date.now()-6*3600000).toUTCString();
 const xml='<rss><channel><item><title>Breeders Cup Classic contender scratched after health concern</title><link>https://www.thoroughbreddailynews.com/story/editorial-test</link><category>Breeders Cup</category><pubDate>'+recent+'</pubDate></item></channel></rss>';
 return new Response(xml,{status:200,headers:{'Content-Type':'application/rss+xml'}});
};
const adminUrl='https://railandryeracing.com/api/admin/racing-wire-editorial';
let adminWire=await handleAdminRacingWire(new Request(adminUrl),env,adminFeedFetch);
assert.equal(adminWire.status,200);
let adminWireBody=await adminWire.json();
const controlled=adminWireBody.items.find(x=>x.url==='https://www.thoroughbreddailynews.com/story/editorial-test');
assert.ok(controlled,'Admin Racing Wire lists current curated stories');
assert.ok(adminWireBody.categories.includes('Sales / Auctions'),'Admin Racing Wire exposes approved category choices');
const patchEditorial=async payload=>handleAdminRacingWire(new Request(adminUrl,{method:'PATCH',headers:{
 'Content-Type':'application/json','Origin':'https://railandryeracing.com','Sec-Fetch-Site':'same-origin'
},body:JSON.stringify(payload)}),env,adminFeedFetch);
adminWire=await patchEditorial({story_url:controlled.url,action:'top'});
adminWireBody=await adminWire.json();
assert.equal(adminWireBody.items.find(x=>x.url===controlled.url).editorial.placement,'top','Owner can pin a Top Story');
adminWire=await patchEditorial({story_url:controlled.url,action:'category',category:'Sales / Auctions'});
adminWireBody=await adminWire.json();
assert.equal(adminWireBody.items.find(x=>x.url===controlled.url).category,'Sales / Auctions','Owner category override is applied');
assert.equal(adminWireBody.items.find(x=>x.url===controlled.url).subject_kind,'sale','Category override also changes topic badge/filter');
adminWire=await patchEditorial({story_url:controlled.url,action:'hide'});
adminWireBody=await adminWire.json();
assert.equal(adminWireBody.items.find(x=>x.url===controlled.url).editorial.hidden,true,'Hidden story remains visible to admin for restoration');
const publicAfterHide=await handlePreviewRacingWire(new Request('https://railandryeracing.com/api/preview/racing-wire-5333548f0ffee31ba519b2470ffb'),env,adminFeedFetch);
assert.ok(!(await publicAfterHide.json()).items.some(x=>x.url===controlled.url),'Hidden story is removed from Page 8 preview');
adminWire=await patchEditorial({story_url:controlled.url,action:'restore'});
adminWireBody=await adminWire.json();
const restored=adminWireBody.items.find(x=>x.url===controlled.url);
assert.equal(restored.editorial.placement,'auto');
assert.equal(restored.editorial.category_override,null);
assert.equal(restored.editorial.hidden,false,'Restore automatic clears all story overrides');
assert.equal((await handleAdminRacingWire(new Request(adminUrl,{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'}),env,adminFeedFetch)).status,403,'Editorial writes require same-origin requests');
assert.deepEqual(await refreshRacingWire(env),{checked:0,added:0},
 'No external feed requests are made without explicit publisher authorization');
assert.equal(categorize('Jockey loses mount'),'Jockeys');
assert.equal(categorize('Horse workout reported'),'Race-Day');
assert.equal(categorize('Yearling sale underway'),'Sales / Auctions');
const feed={name:'Authorized Publisher',host:'publisher.example'};
const rss='<rss><channel><item><title><![CDATA[Trainer &amp; Jockey updates]]></title>'+
 '<link>https://publisher.example/story/123</link><category>Breeders Cup</category><media:content url="https://publisher.example/images/story-123.jpg" medium="image"/><pubDate>Sat, 31 Oct 2026 12:00:00 GMT</pubDate></item>'+
 '<item><title>Bad URL</title><link>https://attacker.example/phishing</link><pubDate>Fri, 30 Oct 2026 12:00:00 GMT</pubDate></item></channel></rss>';
const items=parseRacingRss(rss,feed);
assert.equal(items.length,1);
assert.equal(items[0].title,'Trainer & Jockey updates');
assert.equal(items[0].link,'https://publisher.example/story/123');
assert.equal(items[0].section,'Breeders Cup');
assert.equal(items[0].category,'Jockeys');
assert.equal(items[0].image_url,'https://publisher.example/images/story-123.jpg','Publisher-supplied RSS image URL is preserved without copying the image');
const badImage=parseRacingRss('<rss><item><title>Valid story</title><link>https://publisher.example/story/2</link><media:thumbnail url="https://attacker.example/stolen.jpg"/><pubDate>Fri, 30 Oct 2026 12:00:00 GMT</pubDate></item></rss>',feed);
assert.equal(badImage[0].image_url,'','Off-domain feed images are rejected');
const undatedBloodHorse=parseRacingRss('<rss><item><title>BloodHorse current headline</title><link>https://www.bloodhorse.com/horse-racing/articles/1/test</link></item></rss>',{name:'BloodHorse',host:'bloodhorse.com',allow_undated:true});
assert.equal(undatedBloodHorse.length,1,'BloodHorse latest-headline feed can be accepted without fabricating a publisher timestamp');
assert.equal(undatedBloodHorse[0].published_at,null);
assert.equal(undatedBloodHorse[0].undated,true);
assert.equal(categorize('Championship update','Breeders Cup'),'Stakes');
assert.equal(categorize("Ways and Means Blasts Home in Breeders’ Cup Filly and Mare Sprint"),'Stakes');
assert.equal(subjectKind("Ways and Means Blasts Home in Breeders’ Cup Filly and Mare Sprint",categorize("Ways and Means Blasts Home in Breeders’ Cup Filly and Mare Sprint")),'race');
assert.equal(categorize('Champion mare confirmed in foal to leading sire'),'Breeding');
assert.equal(categorize("OBS Grad Further Ado Up in Time in Breeders’ Cup Dirt Mile",'',"Ocala Breeders’ Sales"),'Sales / Auctions');
assert.equal(subjectKind("OBS Grad Further Ado Up in Time in Breeders’ Cup Dirt Mile",
  categorize("OBS Grad Further Ado Up in Time in Breeders’ Cup Dirt Mile",'',"Ocala Breeders’ Sales")),'sale');
assert.equal(categorize("Two-Day Breeders’ Cup Attendance Up, Handle Down Over 2025"),'Industry');
assert.equal(subjectKind("Two-Day Breeders’ Cup Attendance Up, Handle Down Over 2025",
  categorize("Two-Day Breeders’ Cup Attendance Up, Handle Down Over 2025")),'industry');
assert.equal(categorize("Breeders' Cup reports record attendance and wagering handle"),'Industry');
assert.equal(categorize("OBS graduate wins graded stakes",'',"Ocala Breeders’ Sales"),'Sales / Auctions');
assert.equal(categorize("Fasig-Tipton graduate captures Breeders' Cup race",'',"Fasig-Tipton"),'Sales / Auctions');
assert.equal(categorize("Breeders' Cup announces new host venue for 2028"),'Racetrack');
assert.equal(categorize("Champion retires to stud after Breeders' Cup campaign"),'Breeding');
assert.equal(categorize("Classic contender injured before Breeders' Cup"),'Horses');
assert.equal(categorize('Keeneland announces turf course rail setting and track surface update'),'Racetrack');
assert.notEqual(categorize('Champion filly moves to a new trainer'),'Racetrack','Generic movement language must not create a track classification');
assert.equal(subjectKind('Keeneland announces turf course rail setting and track surface update','Racetrack'),'racetrack');
assert.equal(categorize("Sovereignty Rules Breeders’ Cup Classic; Forever Young Denied"),'Stakes');
assert.equal(parseRacingRss('<!DOCTYPE rss [<!ENTITY pwn SYSTEM "http://evil/">]>'+rss,feed).length,0);
assert.equal(parseRacingRss('<rss><item><title>Bad</title><link>javascript:alert(1)</link><pubDate>Fri, 30 Oct 2026 12:00:00 GMT</pubDate></item></rss>',feed).length,0);

const fixtureTitles=[
 'Champion colt retires to stud after Breeders Cup campaign',
 'Jockey reaches six thousand career victories',
 'Fasig Tipton yearling sells for seven figures at auction',
 'Trainer announces scratch from Saturday stakes race',
 'HISA issues suspension ruling after positive test',
 'Grade 1 winner sidelined by injury and surgery',
 'Filly wins Grade 2 stakes in track-record performance',
 'BloodHorse reports champion stallion breeding rights update',
 'Tattersalls yearling tops major bloodstock sale',
 'Fair Grounds announces Louisiana Derby stakes schedule',
 'Laurel Park reports Thoroughbred stakes result',
 'Churchill Downs reports Grade 2 stakes result',
 'NTRA announces Thoroughbred industry initiative',
 'National HBPA issues Thoroughbred industry statement'
];
assert.ok(![...PREVIEW_LIVE_FEEDS,...PREVIEW_DIAGNOSTIC_FEEDS].some(feed=>/us racing|usracing/i.test(feed.name+' '+feed.url)),'Wagering-focused US Racing is excluded at the source level');
assert.ok(![...PREVIEW_LIVE_FEEDS,...PREVIEW_DIAGNOSTIC_FEEDS].some(feed=>/past the wire|pastthewire/i.test(feed.name+' '+feed.url)),'Past The Wire is excluded at the source level as a direct competitor');
assert.equal(scoreRacingWireItem({title:'Best bets and wagering tips for Saturday stakes',source:'Editorial Outlet'}).reject,true,'Betting/wagering editorial is rejected even from an otherwise allowed publication');
assert.equal(scoreRacingWireItem({title:'Standardbred champion wins harness stakes',source:'Editorial Outlet'}).reject,true,'Harness/Standardbred coverage is excluded');
assert.equal(scoreRacingWireItem({title:'Meadowlands pacers sweep Kindergarten pacing finals',source:'Daily Racing Form'}).reject,true,'Trotting/pacing coverage is excluded even without the word harness');
assert.equal(scoreRacingWireItem({title:'National Hunt star wins steeplechase feature',source:'Editorial Outlet'}).reject,true,'Steeplechase/National Hunt coverage is excluded');

const previewFeedCount=PREVIEW_LIVE_FEEDS.length;
const diagnosticFeedCount=PREVIEW_DIAGNOSTIC_FEEDS.length;
const liveOfficialCount=PREVIEW_LIVE_OFFICIAL_NEWS_PAGES.length;
const officialDiagnosticCount=PREVIEW_OFFICIAL_NEWS_PAGES.length;
const liveJsonCount=PREVIEW_LIVE_JSON_SOURCES.length;
assert.equal(previewFeedCount,11,'Eleven proven non-competing RSS sources feed the private preview');
assert.equal(diagnosticFeedCount,13,'RSS health diagnostics include the eleven live feeds plus NTRA and National HBPA monitor-only endpoints');
assert.equal(liveOfficialCount,10,'Ten verified first-party newsroom adapters feed the private preview');
assert.equal(officialDiagnosticCount,11,'Paulick remains health-monitored in addition to the ten live official newsrooms');
assert.equal(liveJsonCount,1,'TOBA uses its official WordPress JSON metadata endpoint');
assert.deepEqual(PREVIEW_LIVE_OFFICIAL_NEWS_PAGES.map(x=>x.id),
 ['hisa','hiwu','keeneland','drf','santa-anita','del-mar','gulfstream','remington','breeders-cup','fasig-tipton'],
 'Verified official-page sources remain explicit and ordered');
assert.deepEqual(PREVIEW_OFFICIAL_NEWS_PAGES.filter(x=>!PREVIEW_LIVE_OFFICIAL_NEWS_PAGES.some(y=>y.id===x.id)).map(x=>x.id),['paulick'],
 'Paulick is monitor-only because its site blocks server-side access');
assert.deepEqual(PREVIEW_DIAGNOSTIC_FEEDS.filter(x=>!PREVIEW_LIVE_FEEDS.some(y=>y.id===x.id)).map(x=>x.id),['ntra','national-hbpa'],
 'NTRA and National HBPA remain monitor-only because their endpoints block server-side access');
assert.deepEqual(PREVIEW_LIVE_JSON_SOURCES.map(x=>x.id),['toba']);

const oneStFixture='<article class="tile-inner"><div class="image"><a href="/news/grade-one-stakes-result/"><img alt="Grade One Stakes Result at Santa Anita"></a></div><div class="description"><span>10/31/2026</span><h2 class="post-title"><a href="/news/grade-one-stakes-result/">Grade One Stakes Result at Santa Anita</a></h2></div></article>';
assert.equal(parseOneStNewsPage(oneStFixture,{name:'Santa Anita',host:'santaanita.com',url:'https://www.santaanita.com/news/',path_prefix:'/news'}).length,1,'1/ST card adapter parses Santa Anita/Gulfstream cards');
const bcFixture='<script>{"cards":[{"title":"Sovereignty Wins Breeders Cup Classic","url":"/news/2026/classic-result","publishDate":"2026-10-31T12:00:00.000Z"}]}</script>';
assert.equal(parseBreedersCupNewsPage(bcFixture,{name:"Breeders' Cup",host:'breederscup.com',url:'https://www.breederscup.com/news'}).length,1,'Breeders Cup adapter parses embedded first-party card metadata');
const fasigFixture='<div>October 31, 2026 <a href="/2026/november/1031">Fasig-Tipton November Sale Update</a></div>';
assert.equal(parseFasigNewsArchive(fasigFixture,{name:'Fasig-Tipton',host:'fasigtipton.com',url:'https://www.fasigtipton.com/archive/2026'}).length,1,'Fasig-Tipton archive adapter parses dated sale headlines');
const jsonFixture=[{link:'https://toba.org/news/test',date:'2026-10-31T12:00:00',title:{rendered:'TOBA Thoroughbred Industry Initiative'}}];
assert.equal(parseOfficialJsonItems(jsonFixture,{name:'TOBA',host:'toba.org',category:'Industry'}).length,1,'TOBA JSON adapter parses first-party post metadata');

// Parser unit fixtures retain historical dates. Feed-age tests use a fresh
// synthetic date so they exercise the same window year-round.
const freshFixtureDate=new Date(Date.now()-24*3600000);
const fixtureISO=freshFixtureDate.toISOString();
const fixtureNumeric=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'2-digit',day:'2-digit',year:'numeric'}).format(freshFixtureDate);
const fixtureLong=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(freshFixtureDate);
const freshOfficial=html=>html.replaceAll('10/31/2026',fixtureNumeric).replaceAll('October 31, 2026',fixtureLong).replaceAll('2026-10-31T12:00:00.000Z',fixtureISO);
const officialFixtureFor=source=>{
 if(source.adapter==='one-st')return oneStFixture.replaceAll('santaanita.com',source.host);
 if(source.adapter==='breeders-cup')return bcFixture;
 if(source.adapter==='fasig')return fasigFixture;
 const prefix=source.path_prefix||'/news';
 return '<html><body><div>October 31, 2026 <a href="'+prefix+'/regulatory-update"><h3>Official Thoroughbred Stakes Update</h3></a></div></body></html>';
};
const previewFeedFixtures=Object.fromEntries(PREVIEW_DIAGNOSTIC_FEEDS.map((feed,i)=>{
 const host=(feed.link_hosts?.[0]||feed.host);
 return [feed.url,{host,title:fixtureTitles[i]||('Thoroughbred stakes update '+feed.id),link:'https://www.'+host+'/rr-preview-story-'+(i+1)}];
}));
let diagnosticFetches=0;
const previewFetch=async url=>{
 diagnosticFetches++;
 const official=PREVIEW_OFFICIAL_NEWS_PAGES.find(source=>source.url===String(url));
 if(official)return new Response(freshOfficial(officialFixtureFor(official)),{status:200,headers:{'Content-Type':'text/html'}});
 const jsonSource=PREVIEW_LIVE_JSON_SOURCES.find(source=>source.url===String(url));
 if(jsonSource)return new Response(JSON.stringify(jsonFixture.map(row=>({...row,date:fixtureISO}))),{status:200,headers:{'Content-Type':'application/json'}});
 const fixture=previewFeedFixtures[String(url)];
 assert.ok(fixture,'Only allowlisted Racing Wire endpoints are requested: '+url);
 const recent=new Date(Date.now()-6*3600000).toUTCString();
 const xml='<rss><channel><item><title>'+fixture.title+'</title><link>'+fixture.link+'</link>'+
  '<pubDate>'+recent+'</pubDate></item></channel></rss>';
 return new Response(xml,{status:200,headers:{'Content-Type':'application/rss+xml'}});
};

const diagnostic=await testPreviewRssFeeds(previewFetch);
const diagnosticSourceCount=diagnosticFeedCount+officialDiagnosticCount+liveJsonCount;
assert.equal(diagnosticFetches,diagnosticSourceCount,'Diagnostics exercise all RSS, official-page and JSON source candidates');
assert.equal(diagnostic.diagnostic_only,true);
assert.equal(diagnostic.results.length,diagnosticSourceCount);
assert.ok(diagnostic.results.every(x=>x.reachable&&x.http_status===200&&x.parsed_count===1));
assert.equal(diagnostic.results.filter(x=>x.source_type==='official-page').length,officialDiagnosticCount);
assert.equal(diagnostic.results.filter(x=>x.source_type==='official-json').length,liveJsonCount);
assert.ok(diagnostic.results.every(x=>!('title' in x)&&!('items' in x)),
 'Diagnostic reports connectivity/counts only and does not republish third-party headlines');

diagnosticFetches=0;
const previewExternal=await previewExternalItems(previewFetch);
const liveExternalSourceCount=previewFeedCount+liveOfficialCount+liveJsonCount;
assert.equal(liveExternalSourceCount,22,'Twenty-two verified technical sources feed the private Page 8 preview');
assert.equal(diagnosticFetches,liveExternalSourceCount);
assert.equal(previewExternal.items.length,liveExternalSourceCount);
assert.equal(previewExternal.sources.length,liveExternalSourceCount);
assert.ok(previewExternal.sources.every(x=>x.parsed_count===1));
assert.ok(previewExternal.items.every(x=>x.preview_external===true&&x.summary===''&&!x.original));
assert.ok(!previewExternal.items.some(x=>/harness|standardbred|trotting|pacing|meadowlands/i.test(x.title)),'Non-Thoroughbred coverage cannot enter the preview');

diagnosticFetches=0;
const previewResponse=await handlePreviewRacingWire(new Request('https://railandryeracing.com/api/preview/racing-wire-test'),env,previewFetch);
assert.equal(previewResponse.status,200);
const previewBody=await previewResponse.json();
assert.equal(diagnosticFetches,liveExternalSourceCount);
assert.equal(previewBody.external_test_only,true);
assert.equal(previewBody.source_count,liveExternalSourceCount+1,'Rail & Rye Journal plus twenty-two verified private-preview sources');
assert.equal(previewBody.external_sources.length,liveExternalSourceCount);
assert.ok(previewBody.external_sources.every(x=>x.parsed_count===1),'All active preview source adapters parse successfully before editorial filtering');
assert.ok(previewBody.items.length>=5&&previewBody.items.length<=liveExternalSourceCount+1,'Editorial relevance/dedupe gate may suppress low-value or overlapping items');
assert.ok(previewBody.items.some(x=>x.source==='Ocala Breeders’ Sales'),'OBS can reach the curated preview');
assert.ok(previewBody.external_sources.some(x=>x.name==="Daily Racing Form"&&x.parsed_count===1),'DRF official newsroom adapter is active');
assert.ok(previewBody.external_sources.some(x=>x.name==="Breeders' Cup"&&x.parsed_count===1),'Breeders Cup official adapter is active');
assert.ok(previewBody.external_sources.some(x=>x.name==='Fasig-Tipton'&&x.parsed_count===1),'Fasig-Tipton archive adapter is active');
assert.ok(previewBody.external_sources.some(x=>x.name==='TOBA'&&x.source_type==='official-json'),'TOBA JSON source is active');
assert.ok(previewBody.items.every(x=>x.editorial_score>=60),'Preview emits only editorially relevant items at the tightened threshold');
assert.equal((await handlePreviewRacingWire(new Request('https://railandryeracing.com/api/preview/racing-wire-test',{method:'POST'}),env,previewFetch)).status,405);

// Only authorized publisher RSS is eligible for automated site-side ingestion.
// Social platforms are addressed through official embeds or original-post links.
assert.deepEqual(body.social_sources,[]);
assert.equal(body.source_count,0);
const date='2026-10-31T12:00:00Z';
const articles=[
 {title:'Forever Young scratched from Breeders Cup Classic',url:'https://publisher1.example/news/1',
  source:'Publisher 1',subject_kind:'race',published_at:date},
 {title:'Breeders Cup Classic: Forever Young scratched',url:'https://publisher2.example/story/2',
  source:'Publisher 2',subject_kind:'race',published_at:'2026-10-31T11:30:00Z'},
 {title:'Forever Young wins Breeders Cup Classic',url:'https://publisher3.example/story/3',
  source:'Publisher 3',subject_kind:'race',published_at:'2026-10-31T11:00:00Z'},
 {title:'Another horse scratched from Breeders Cup Classic',url:'https://publisher4.example/story/4',
  source:'Publisher 4',subject_kind:'race',published_at:'2026-10-31T10:00:00Z'}
];
const grouped=groupRacingWireStories(articles);
assert.equal(grouped.length,3,'Same event deduplicates, different horses/developments do not');
const matched=grouped.find(x=>x.title.includes('scratched from Breeders Cup Classic'));
assert.equal(matched.also_reported_by.length,1);
assert.equal(matched.also_reported_by[0].source,'Publisher 2');
assert.equal(matched.also_reported_by[0].url,'https://publisher2.example/story/2');
assert.equal(groupRacingWireStories(articles.slice(0,1)).length,1);
assert.equal(groupRacingWireStories([
 ...articles.slice(0,1),{...articles[1],published_at:'2026-10-28T09:00:00Z'}
]).length,2,'Old developments remain separately dated for review');

const imageBackedGroup=groupRacingWireStories([
 {title:"Sovereignty Caps Career With Breeders' Cup Classic Win",url:'https://bloodhorse.example/sovereignty',
  source:'BloodHorse',subject_kind:'race',published_at:'2026-11-01T17:00:00Z',image_url:''},
 {title:"Sovereignty Delivers in Breeders' Cup Classic",url:'https://tdn.example/sovereignty',
  source:'Thoroughbred Daily News',subject_kind:'race',published_at:'2026-11-01T16:00:00Z',
  image_url:'https://tdn.example/images/sovereignty.jpg'}
]);
assert.equal(imageBackedGroup.length,1,'Duplicate major-race reports still collapse into one development');
assert.equal(imageBackedGroup[0].source,'Thoroughbred Daily News','Image-backed report becomes the primary grouped story even when a newer text-only report exists');
assert.equal(imageBackedGroup[0].image_url,'https://tdn.example/images/sovereignty.jpg');
assert.ok(imageBackedGroup[0].also_reported_by.some(x=>x.source==='BloodHorse'&&x.url==='https://bloodhorse.example/sovereignty'),'Text-only report remains available under Also reported by');

const irrelevantHeadlines=[
 'Breeders Cup Classic 2026: Can Forever Young Win Again? Picks',
 "How to Watch the 2026 Breeders' Cup Schedule, Date, Field Odds, and Expert Analysis",
 "Breeders' Cup TV Schedule Today: Post Times, Favorites and How to Bet",
 "Breeders' Cup Dirt Mile History: Winners, Losers, Betting, Odds"
];
for(const title of irrelevantHeadlines){
 const assessment=scoreRacingWireItem({title,source:'US Racing',published_at:date,category:'Stakes'});
 assert.equal(assessment.reject,true,'Service/betting content is hard rejected: '+title);
}
assert.equal(scoreRacingWireItem({
 title:'Cumberland Run: Zeron & Pinske, Dunn & Burke divvy up Kentucky Sire Stakes splits',
 source:'Daily Racing Form',category:'Breeding',published_at:date
}).reject,true,'Kentucky Sire Stakes Standardbred coverage is hard rejected');
assert.ok(scoreRacingWireItem({
 title:'Defiantly Rules Out Of Melbourne Cup; Kizlyar Draws In',source:'Thoroughbred Daily News',
 category:'Stakes',published_at:date
}).score>=80,'Material major-race availability news ranks highly');
assert.ok(scoreRacingWireItem({
 title:"Breeders' Cup 2026 Scratches: Magnitude, Splendora Out",source:'US Racing',
 category:'Stakes',published_at:date
}).score>=80,'Major-race scratches rank highly');
assert.ok(scoreRacingWireItem({
 title:'Sun Goddess Completes Group 1 Four-Timer on Breeders Cup Friday for Record-Breaking O’Brien',
 source:'Thoroughbred Daily News',category:'Stakes',published_at:date
}).score>=70,'Major result/achievement remains relevant');
assert.ok(scoreRacingWireItem({
 title:'Attendance Up, Handle Down On Future Stars Friday',source:'Thoroughbred Daily News',
 category:'Industry',published_at:date
}).score<62,'Routine non-major attendance/handle story stays below feed threshold');
assert.ok(scoreRacingWireItem({
 title:"Two-Day Breeders’ Cup Attendance Up, Handle Down Over 2025",source:'Thoroughbred Daily News',
 category:'Industry',published_at:date
}).score>=70,'Breeders Cup attendance/handle metrics qualify as material industry news');

const majorInternational=scoreRacingWireItem({
 title:'Danon Decile Wins Tenno Sho, Japan Cup Looms',source:'BloodHorse',
 category:'International',published_at:date
});
assert.equal(majorInternational.reject,false,'Major international races can enter the North American Racing Wire');
assert.ok(majorInternational.score>=78,'Major international championship-level coverage clears the relevance bar');
const routineInternational=scoreRacingWireItem({
 title:'Japan Allowance Results from Tokyo Sunday',source:'International Racing Desk',
 category:'International',published_at:date
});
assert.equal(routineInternational.reject,true,'Routine foreign racing is filtered out for a North American audience');
assert.equal(routineInternational.reason,'international-low-relevance');

const selectiveExpansion=curateRacingWireStories([
 {title:'Unrivaled Time prevails in Grade II Twilight Derby',source:'Santa Anita',category:'Stakes',subject_kind:'race',published_at:date,url:'https://example.com/g2'},
 {title:'Ten Major Takeaways You Need to Know From the Breeders Cup',source:"America's Best Racing",category:'Stakes',subject_kind:'race',published_at:date,url:'https://example.com/takeaways'},
 {title:'Belmont: Paradise Valley wins Sunday stakes',source:'Horse Racing Nation',category:'Stakes',subject_kind:'race',published_at:date,url:'https://example.com/routine'}
],{maxItems:10});
assert.ok(selectiveExpansion.some(x=>x.title.includes('Grade II Twilight Derby')&&x.editorial_tier==='expanded'),'Graded result can enter through the selective expanded gate');
assert.ok(!selectiveExpansion.some(x=>/Takeaways/i.test(x.title)),'Listicle recap is rejected rather than admitted by the expanded gate');
assert.ok(!selectiveExpansion.some(x=>/Paradise Valley/i.test(x.title)),'Routine minor stakes result does not enter through the expanded gate');

const superficialInternational=scoreRacingWireItem({
 title:'Melbourne Cup Links Bolster Goffs Autumn Catalog',source:'BloodHorse',
 category:'Sales / Auctions',published_at:date
});
assert.equal(superficialInternational.reject,true,'A famous foreign race name alone does not make a routine catalog story relevant enough for the North American wire');

const floodTitles=[
 'Horse A scratched from Breeders Cup Classic',
 'Horse B injured before Breeders Cup Turf',
 'Champion Stallion C retires to stud',
 'Fasig Tipton yearling sells for $2 million at auction',
 'Trainer D suspended by racing commission',
 'Breeders Cup Distaff field set with post positions',
 'Jockey F earns 5000th career victory'
];
const sourceFlood=floodTitles.map((title,i)=>({
 title,url:'https://flood.example/'+i,source:'Flood Publisher',
 subject_kind:subjectKind(title),category:categorize(title),
 published_at:new Date(Date.parse(date)-i*60000).toISOString()
}));
const curatedFlood=curateRacingWireStories(sourceFlood,{threshold:62,maxItems:24,maxPerSource:4});
assert.equal(curatedFlood.length,4,'Per-source cap prevents one publisher from dominating the wire');
assert.equal(curatedFlood.find(x=>x.title.includes('scratched'))?.type,'Scratch','Material event labels are specific, not duplicate category labels');
assert.equal(curatedFlood.find(x=>x.title.includes('injured'))?.type,'Health','Health developments receive a useful event label');

const balanceNow=Date.parse('2026-11-01T12:00:00Z');
const freshnessMix=[
 {title:'Breeders Cup Classic field set with post positions',url:'https://old.example/entry',source:'Older Source',
  subject_kind:'race',category:'Stakes',published_at:new Date(balanceNow-36*3600000).toISOString()},
 {title:'HISA announces medication rule change',url:'https://fresh.example/rule',source:'Fresh Source',
  subject_kind:'regulatory',category:'Regulatory',published_at:new Date(balanceNow-3*3600000).toISOString()}
];
const freshnessCurated=curateRacingWireStories(freshnessMix,{threshold:60,maxItems:2,maxPerSource:4,topWindow:2});
assert.ok(freshnessCurated[0].title.includes('HISA'),'Fresh meaningful news outranks a 36-hour-old routine item even when the stale story has a higher raw editorial score');
assert.ok(freshnessCurated[1].editorial_score>freshnessCurated[0].editorial_score,'Freshness affects newsroom ordering without rewriting editorial scores');

const publisherMix=[
 {title:'Breeders Cup Classic field set with post positions',source:'Flood Publisher',url:'https://flood.example/bc',subject_kind:'race'},
 {title:'Kentucky Derby entries drawn for Saturday',source:'Flood Publisher',url:'https://flood.example/derby',subject_kind:'race'},
 {title:'Preakness nominations finalized for Saturday',source:'Flood Publisher',url:'https://flood.example/preakness',subject_kind:'race'},
 {title:'Belmont Stakes post positions announced',source:'Flood Publisher',url:'https://flood.example/belmont',subject_kind:'race'},
 {title:'Travers nominations finalized at Saratoga',source:'Other Publisher',url:'https://other.example/travers',subject_kind:'race'}
].map((x,i)=>({...x,category:'Stakes',published_at:new Date(balanceNow-i*60000).toISOString()}));
const publisherBalanced=curateRacingWireStories(publisherMix,{threshold:60,maxItems:5,maxPerSource:5,topWindow:4,maxTopPerSource:3});
assert.ok(publisherBalanced.slice(0,4).filter(x=>x.source==='Flood Publisher').length<=3,'One publisher cannot occupy more than three positions in the visible top group');
assert.ok(publisherBalanced.slice(0,4).some(x=>x.source==='Other Publisher'),'A second publisher breaks into the visible top group instead of being crowded out');

const eventMix=[
 {title:'Breeders Cup Classic field set with post positions',source:'A',url:'https://a.example/1',subject_kind:'race'},
 {title:'Breeders Cup Turf entries drawn for Saturday',source:'B',url:'https://b.example/2',subject_kind:'horse'},
 {title:'Breeders Cup Distaff nominations finalized',source:'C',url:'https://c.example/3',subject_kind:'trainer'},
 {title:'Breeders Cup Sprint post positions announced',source:'D',url:'https://d.example/4',subject_kind:'jockey'},
 {title:'Kentucky Derby entries drawn for Saturday',source:'E',url:'https://e.example/5',subject_kind:'race'},
 {title:'Preakness field set with post positions',source:'F',url:'https://f.example/6',subject_kind:'race'}
].map((x,i)=>({...x,category:'Stakes',published_at:new Date(balanceNow-i*60000).toISOString()}));
const eventBalanced=curateRacingWireStories(eventMix,{threshold:60,maxItems:6,maxPerSource:4,topWindow:4,maxTopPerEvent:2});
assert.ok(eventBalanced.slice(0,4).filter(x=>/Breeders Cup/i.test(x.title)).length<=2,'A single major-event family cannot swallow the visible top group');

const breakingMix=[
 {title:'Horse A scratched from Breeders Cup Classic',source:'A',url:'https://a.example/break',subject_kind:'race'},
 {title:'Horse B injured before Breeders Cup Turf',source:'B',url:'https://b.example/break',subject_kind:'horse'},
 {title:'Trainer C suspended before Breeders Cup Distaff',source:'C',url:'https://c.example/break',subject_kind:'trainer'}
].map((x,i)=>({...x,category:'Stakes',published_at:new Date(balanceNow-i*60000).toISOString()}));
const breakingBalanced=curateRacingWireStories(breakingMix,{threshold:60,maxItems:3,topWindow:3,maxTopPerEvent:2});
assert.equal(breakingBalanced.filter(x=>/Breeders Cup/i.test(x.title)).length,3,'Material breaking stories are exempt from event-family balance caps');

const laneMix=[
 {title:'Breeders Cup Classic field set with post positions',source:'A',url:'https://a.example/lane',subject_kind:'race'},
 {title:'Kentucky Derby entries drawn for Saturday',source:'B',url:'https://b.example/lane',subject_kind:'race'},
 {title:'Preakness nominations finalized for Saturday',source:'C',url:'https://c.example/lane',subject_kind:'race'},
 {title:'HISA announces medication rule change',source:'D',url:'https://d.example/lane',subject_kind:'regulatory',category:'Regulatory'}
].map((x,i)=>({...x,category:x.category||'Stakes',published_at:new Date(balanceNow-i*1000).toISOString()}));
const laneBalanced=curateRacingWireStories(laneMix,{threshold:60,maxItems:4,topWindow:4});
assert.ok(laneBalanced.findIndex(x=>x.source==='D')<laneBalanced.findIndex(x=>x.source==='C'),'Soft lane diversity lets meaningful regulatory news break through repeated routine race entries');
assert.deepEqual(laneBalanced.map((x,i)=>x.newsroom_rank),laneBalanced.map((_,i)=>i+1),'Balanced stories carry a stable newsroom rank for Page 8');

const backend=readFileSync(new URL('./src/racing-wire.js',import.meta.url),'utf8');
assert.ok(backend.includes('maxTopPerEvent=2')&&backend.includes('maxTopPerSource=3')&&backend.includes('topWindow=10'),'Newsroom balance caps are explicit and regression-protected');
assert.ok(backend.includes('freshnessPenalty')&&backend.includes('isNewsroomBalanceExempt')&&backend.includes('newsroomLane'),'Newsroom balance uses freshness, hard-news exemptions and soft lane diversity');
assert.ok(!backend.includes('bsky.app')&&!backend.includes('Bluesky')&&!backend.includes('publicSocialItems'),
 'No Blue Sky API or network calls exist in production scorer');
assert.equal(subjectKind('A horse retires after a win'),'horse');
assert.equal(subjectKind('Ownership group buys shares'),'owner');
assert.equal(subjectKind('Trainer sends two to the gate'),'trainer');
assert.equal(subjectKind('Jockey makes return'),'jockey');
assert.equal(subjectKind('Scratch in Breeders Cup Classic'),'race');
assert.equal(subjectKind('New York racing update'),'race');
assert.equal(subjectKind('Update','Owners'),'owner');
assert.equal(subjectKind('Japan Cup update','International'),'international');
const longPost='Trainer confirms the colt has arrived at the track. A final workout is planned for the morning and a decision will follow. Further information about the horse will be shared after the next examination.';
const preview=socialPreview(longPost);
assert.ok(preview.title.startsWith('Trainer confirms the colt'));
assert.ok(preview.summary.includes('workout'));
assert.ok(!preview.summary.includes('imagined'));
assert.equal(socialPreview('Short original post').title,'Short original post');
assert.equal(socialPreview('Short original post').summary,'');

// The source adapters remain covered above with synthetic responses only.
// The retired public/preview surface must never invoke them or read an asset.
const {default:siteWorker}=await import('./src/index.js');
const origin='https://railandryeracing.com',retired='/preview/racing-wire-5333548f0ffee31ba519b2470ffb/';
let externalCalls=0,assetCalls=0;const oldFetch=globalThis.fetch;
globalThis.fetch=async()=>{externalCalls++;throw Error('Retired Racing Wire must not fetch news')};
try{
 for(const path of ['/api/racing-wire','/api'+retired.slice(0,-1),'/api'+retired+'feed-test',retired]){
  for(const method of ['GET','HEAD']){
   const r=await siteWorker.fetch(new Request(origin+path,{method}),{ASSETS:{fetch:async()=>{assetCalls++;throw Error('Retired preview must not load assets')}}},{});
   assert.equal(r.status,410,path+' '+method);assert.match(r.headers.get('X-Robots-Tag'),/noindex/);assert.equal(r.headers.get('Cache-Control'),'no-store');
  }
 }
}finally{globalThis.fetch=oldFetch}
assert.equal(externalCalls,0);assert.equal(assetCalls,0);
assert.equal(existsSync(new URL('./public'+retired+'index.html',import.meta.url)),false);
const router=readFileSync(new URL('./src/index.js',import.meta.url),'utf8');
assert.match(router,/if\(path==="\/api\/admin\/racing-wire-editorial"\)return fail\("Racing Wire is disabled",410\)/);
assert.doesNotMatch(router,/refreshRacingWire\(env\)|handlePreviewRacingWire\(request/);
const home=readFileSync(new URL('./public/index.html',import.meta.url),'utf8'),admin=readFileSync(new URL('./public/admin/index.html',import.meta.url),'utf8');
assert.ok(!home.includes(retired)&&!admin.includes(retired));
assert.doesNotMatch(admin,/\/api\/admin\/racing-wire-editorial|id="racing-wire-editor"|wireRefresh/);
assert.match(admin,/id="journal-editor"/);
console.log('PASS Racing Wire offline adapters and permanent public retirement: no preview, polling, network or asset access; Journal retained.');
