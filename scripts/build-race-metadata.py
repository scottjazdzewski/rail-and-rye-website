"""Build verified race metadata and the frozen DFS input from accepted cards and official index rows.
Usage: python build-race-metadata.py preflight.zip official.json output-directory
Official rows: track code -> [race, purse USD, race type, distance, surface, starters, local time with zone].
No network access; no proprietary fields are emitted.
"""
import json,zipfile,sys,re,datetime,pathlib
from zoneinfo import ZoneInfo
z=zipfile.ZipFile(sys.argv[1]); o=json.load(open(sys.argv[2])); out=pathlib.Path(sys.argv[3]);out.mkdir(parents=True,exist_ok=True)
meta=[]; races=[]; tracks=[]; dates=set(); hashes=set()
norm=lambda s:re.sub(r'[^a-z0-9/]','',s.lower().replace('about','').replace('mile','m'))
zones={'ET':'America/New_York','CT':'America/Chicago','MT':'America/Phoenix','PT':'America/Los_Angeles'}
for path in sorted(n for n in z.namelist() if n.endswith('/transport-packet.json')):
 code=path.split('/')[0]; packet=json.loads(z.read(path)); c=packet['card']; name=c['track_name']; date=c['race_date'];dates.add(date);hashes.add(packet['model']['source_sha256'])
 official={a[0]:a for a in o[code]};assert len(official)==len(o[code])
 dfsname={'TAM':'Tampa Bay Downs','HOU':'Sam Houston Race Park'}.get(code,name)
 tracks.append({'track':dfsname,'races':len(c['races'])})
 for r in c['races']:
  num=r['race_number']; _,purse,cls,dist,surf,starters,local=official[num]
  assert type(purse)==int and purse>0 and norm(dist)==norm(r['distance']) and surf==r['surface'],(code,num)
  zone=zones[local[-2:]]; dt=datetime.datetime.strptime(date+' '+local[:-3],'%Y-%m-%d %I:%M %p').replace(tzinfo=ZoneInfo(zone)).astimezone(ZoneInfo('America/New_York'))
  eastern=dt.strftime('%I:%M %p').lstrip('0'); original=r['post_time_et']; assert re.fullmatch(r'\d{1,2}:\d{2} [AP]M',original)
  # Independent match on distance/surface/race number; explicit one-hour clock mismatch only.
  delta=abs((datetime.datetime.strptime(eastern,'%I:%M %p')-datetime.datetime.strptime(original,'%I:%M %p')).total_seconds());assert delta in (0,3600),(code,num,eastern,original)
  stakes=r['conditions'].lower() in ('stakes','stk') or bool(re.search(r'\b(?:S|H)\.$',cls))
  title=re.sub(r'\bS\.$','Stakes',cls);title=re.sub(r'\bH\.$','Handicap',title)
  source=f'https://www.equibase.com/static/entry/RaceCardIndex{code}{datetime.date.fromisoformat(date):%m%d%y}USA-EQB.html'
  meta.append(dict(track=name,race=num,purse=purse,title=title,stakes=stakes,post=eastern+' ET',originalPost=original,distance=r['distance'],surface=r['surface'],source="official-entry-index"))
  horses=[dict(program=h['program_number'],name=h['horse_name'],ml=h['morning_line'],jockey=h.get('jockey') or '',trainer=h.get('trainer') or '') for h in r['entries']]
  races.append(dict(track=dfsname,num=num,post=int(dt.timestamp()*1000),time=eastern,purse=purse,currency='USD',condition=title,grade=r.get('stakes_grade') or '',surface=r['surface'],distance=r['distance'],horses=horses))
assert len(dates)==len(hashes)==1 and len(tracks)==len(o)
date=dates.pop();count=sum(len(r['horses']) for r in races)
metadata=dict(schema=1,date=date,races=meta)
slate=dict(complete=True,date=date,manualRaceChanges={},races=sorted(races,key=lambda r:(r['post'],r['track'],r['num'])),sourceManifest=dict(expectedHorses=count,expectedRaces=len(races),preparedHorses=count,preparedRaces=len(races),postTimeZone='America/New_York',pricingVersion='V0.4',sourceSha256=hashes.pop(),tracks=tracks))
for n,x in [('metadata',metadata),('slate',slate)]: (out/(n+'-'+date+'.json')).write_text(json.dumps(x,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf-8')
print(f'{len(races)} races, {count} horses, {len(tracks)} tracks, total purses ${sum(r["purse"] for r in races):,}, corrected clocks {sum(r["post"]!=r["originalPost"]+" ET" for r in meta)}')
