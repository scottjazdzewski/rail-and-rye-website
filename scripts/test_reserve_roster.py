import copy
from verify_reserve_roster import roster_gate
D='2026-12-09';T='Turfway Park'
names=['Hoss N Boss','Golden Graham','Stakeholder','Altimeter',"Hank's Tune",'Tapcon','Cerberus','Sabaton','Cause Ima Boss','Vic Six','Weekend Reveille','Task Force O','Elvis Tony','Dyno War']
orig=[{'program':str(i+1),'horse':h} for i,h in enumerate(names)]
def card(x):return {'program_number':x['program'],'horse_name':x['horse']}
morning={'race_date':D,'track_name':T,'races':[{'race_number':5,'entries':[card(x) for x in orig[:12]],'scratches':[]}]}
conditional={'race_date':D,'track':T,'conditional_roster':[dict(x,race=5,status='NOT_DRAWN') for x in orig[12:]]}
official=[dict(x,status='SCRATCHED' if x['program'] in ('7','14') else 'ACTIVE') for x in orig]
proof={'verified_at':D+'T23:55:00Z','races':[{'race_number':5,'original':orig,'official':official}]}
notice={'latest_notice_received_at':D+'T23:50:00Z','official_full_rosters':[{'race_date':D,'track':T,'race_number':5,'source_url':'https://tvg.equibase.com/static/entry/TP120926USA5-EQB.html','retrieved_at':D+'T23:54:00Z','source_kind':'INDEPENDENT_OFFICIAL_FULL_ENTRY_TABLE','source_sha256':'a'*64,'rows':copy.deepcopy(official)}]}
out=[{'race_number':5,'entries':[card(x) for x in official if x['status']=='ACTIVE'],'scratches':[card(x) for x in official if x['status']=='SCRATCHED']}]
assert roster_gate(morning,conditional,proof,notice,out)=={'reserve_races':1,'reserves':2,'admissions':[(5,'13')]}
def rejected(edit):
 m,c,p,n,o=copy.deepcopy((morning,conditional,proof,notice,out));edit(m,c,p,n,o)
 try:roster_gate(m,c,p,n,o)
 except ValueError:return
 raise AssertionError('Invalid reserve case accepted')
rejected(lambda m,c,p,n,o:o[0]['entries'].pop())
def false_not_drawn(m,c,p,n,o):
 p['races'][0]['official'][-2]['status']='NOT_DRAWN'
 o[0]['entries'].pop()
rejected(false_not_drawn)
rejected(lambda m,c,p,n,o:n.pop('official_full_rosters'))
rejected(lambda m,c,p,n,o:p['races'][0]['original'].pop())
rejected(lambda m,c,p,n,o:n['official_full_rosters'][0]['rows'].pop())
rejected(lambda m,c,p,n,o:n['official_full_rosters'][0].update(retrieved_at=D+'T22:00:00Z'))
print('TURFWAY_R5_RESERVE_REGRESSION_PASS 12_ACTIVE 2_SCRATCHED 6_NEGATIVE_CASES')
