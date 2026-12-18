import {hasTimeformDailyDouble} from './daily-double-eligibility.js';
export const NATIVE_SCOPE='OWNER_TIMEFORM_NATIVE_CORE_V1';
export function nativeTimeformView(card,metadata={}){
 if(metadata.source_scope!==NATIVE_SCOPE)return card;
 if(card.source_metadata_kind!=='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1'||card.official_entry_verified!==false||!Array.isArray(card.races))throw Error('Native source identity');
 const ns=new Set(card.races.map(r=>r.race_number));
 const daily_double_pools=card.races.filter(r=>ns.has(r.race_number+1)&&hasTimeformDailyDouble(r.timeform_wagers,r.race_number,r.race_number+1)).map(r=>({first_race_number:r.race_number,second_race_number:r.race_number+1,source:'timeform_wagers',wager_text:r.timeform_wagers}));
 const races=card.races.map(r=>{
  if(r.purse!==null||r.post_time_basis!=='TIMEFORM_PRINTED_TIME_ZONE_NOT_INDEPENDENTLY_VERIFIED')throw Error('Unapproved native race facts');
  const label=/^(Clm|MdClm)$/i.test(r.conditions)?'Timeform claiming amount':/^(Alw|Maiden|Stakes)$/i.test(r.conditions)?'Timeform class amount (possible purse)':'Timeform class amount';
  return {...r,post_time_et:r.post_time_et+' (TF; zone unverified)',summary:[r.summary,r.printed_class_amount?label+': '+r.printed_class_amount+'.':'','Official purse not independently supplied.'].filter(Boolean).join(' ')}
 });
 // Customer view only: existing canonical card/PCI/F4 bytes remain unchanged.
 return {...card,races,daily_double_pools};
}
