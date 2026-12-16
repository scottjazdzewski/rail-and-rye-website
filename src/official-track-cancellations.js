// Owner-supplied official cancellation, December 16 2026. Issued Pick withdrawal run 49831127756.
// Preserve immutable cards, salaries and original editions.
export function isCanceledTrack(date,track){return date==="2026-12-16"&&String(track||"").toLowerCase().replace(/[^a-z0-9]/g,"")==="turfparadise";}

// Equibase Dec 16 12:42 ET: Parx R2–R10 canceled; R1 remains historical.
export function isCanceledRace(date,track,race){return isCanceledTrack(date,track)||(date==='2026-12-16'&&String(track||'').toLowerCase().replace(/[^a-z0-9]/g,'')==='parxracing'&&Number.isInteger(Number(race))&&Number(race)>=2&&Number(race)<=10);}
