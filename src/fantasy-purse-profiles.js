// V0.4 immutable payout calibration, 2026-11-30.
// 12,676 reconciled Thoroughbred races (of 12,841 V35 chart keys), 53 tracks, 157 dates.
// 1,567 / 1,568 source PDFs retrieved. Original PDF SHA + exact race number matched.
// Values are mean native-currency award / advertised purse, conditional on finish position existing.
// Unpaid positions contribute zero. Tail is mean per-runner share for positions 6+.
// Only tracks with >=50 races and >=7 distinct dates receive an override.
// No TRI features, tote odds or simulated roster targets.
export const PURSE_PROFILE_VERSION="V0.4";
export const PURSE_PROFILE_MIN_DATE="2026-12-01";
const profiles={
ASD:[266,37,0.606436,0.2025,0.100429,0.050018,0.029929,0.01738],
BAQ:[143,16,0.55,0.2,0.12,0.06,0.04,0.015816],
BEL:[263,29,0.550019,0.2,0.12,0.06,0.04,0.011927],
BTP:[524,66,0.633503,0.202804,0.102174,0.050083,0.028552,0.014411],
CBY:[275,40,0.61339,0.197304,0.10311,0.058728,0.033804,0.01658],
CD:[500,53,0.559968,0.195494,0.098159,0.049182,0.029285,0.012867],
CNL:[253,28,0.610689,0.201905,0.101921,0.052927,0.026705,0.024116],
CT:[428,52,0.593645,0.198267,0.0993,0.050048,0.030102,0.013201],
CTD:[112,14,0.6,0.2,0.1,0.049591,0.02002,0.010136],
CTM:[200,26,0.6,0.20025,0.1,0.05,0.02,0.009031],
DED:[111,13,0.667699,0.218765,0.120907,0.065706,0.032494,0.00055],
DEL:[481,57,0.631352,0.207463,0.105735,0.050482,0.020943,0.019613],
DMR:[211,23,0.599561,0.200269,0.12069,0.060267,0.020612,0.009722],
ELP:[109,12,0.589651,0.19161,0.095804,0.046901,0.029042,0.009661],
EMD:[261,31,0.569215,0.195397,0.115478,0.050638,0.030536,0.020019],
EVD:[274,32,0.635567,0.20973,0.115224,0.062823,0.031651,0.00046],
FE:[193,28,0.485586,0.162321,0.081418,0.048241,0.032379,0.020662],
FL:[453,56,0.594258,0.198858,0.101292,0.051273,0.024891,0.015225],
FP:[282,35,0.658742,0.218434,0.109916,0.055964,0.016387,0.014428],
GP:[561,60,0.515378,0.194124,0.096621,0.044894,0.011213,0.007866],
HAW:[96,13,0.63125,0.215417,0.114687,0.054583,0.03,0.017901],
IND:[592,74,0.60976,0.205163,0.102416,0.050868,0.022396,0.010977],
KD:[77,7,0.581586,0.185304,0.092226,0.05661,0.037759,0.009134],
KEE:[261,28,0.571323,0.182481,0.091831,0.046436,0.027453,0.01158],
LAD:[259,38,0.611954,0.204349,0.112393,0.06152,0.03059,0.000174],
LEG:[56,8,0.6,0.2,0.12,0.050001,0.029999,0.0],
LRC:[93,11,0.607957,0.201183,0.120108,0.060108,0.026748,0.024394],
LRL:[376,40,0.568626,0.190935,0.094751,0.046024,0.032361,0.02762],
LS:[174,20,0.590811,0.196981,0.108315,0.059081,0.029538,0.005721],
MNR:[513,66,0.580127,0.2,0.1,0.049902,0.019959,0.009797],
MTH:[243,31,0.596432,0.20236,0.101627,0.048497,0.02935,0.027475],
MVR:[65,8,0.606158,0.20297,0.101905,0.048594,0.022344,0.01179],
PEN:[299,42,0.642026,0.213846,0.117675,0.059979,0.029988,0.000285],
PID:[448,57,0.627817,0.207888,0.10442,0.050086,0.025046,0.015486],
PRM:[360,53,0.613318,0.204612,0.122181,0.050927,0.026753,0.01347],
PRX:[474,51,0.656589,0.219006,0.119419,0.059937,0.030283,0.015886],
RP:[333,36,0.587901,0.195967,0.107785,0.058792,0.029383,0.004751],
SA:[313,34,0.607562,0.201754,0.120923,0.060363,0.021398,0.012858],
SAR:[393,38,0.550763,0.199695,0.119695,0.060051,0.039974,0.012144],
TDN:[511,64,0.612894,0.202811,0.101503,0.049706,0.027576,0.014714],
TIM:[58,7,0.581206,0.198682,0.098794,0.051995,0.044312,0.043027],
WO:[662,73,0.497145,0.166259,0.090584,0.04919,0.023681,0.009271]
};
const aliases={
assinioboadowns:"ASD",assiniboiadowns:"ASD",belmontataqueduct:"BAQ",aqueduct:"BAQ",belmontpark:"BEL",belmont:"BEL",belterrapark:"BTP",canterburypark:"CBY",churchilldowns:"CD",colonialdowns:"CNL",charlestown:"CT",hollywoodcasinoatcharlestownraces:"CT",centurydowns:"CTD",centurymile:"CTM",deltadowns:"DED",delawarepark:"DEL",delmar:"DMR",ellispark:"ELP",emeralddowns:"EMD",evangelinedowns:"EVD",forterie:"FE",fingerlakes:"FL",fairmountpark:"FP",fanduelhorseracing:"FP",gulfstreampark:"GP",gulfstream:"GP",hawthorne:"HAW",horseshoeindianapolis:"IND",indianagrand:"IND",kentuckydowns:"KD",keeneland:"KEE",louisianadowns:"LAD",legacydowns:"LEG",losalamitosthoroughbred:"LRC",losalamitosracecourse:"LRC",losalamitos:"LRC",laurelpark:"LRL",laurel:"LRL",lonestarpark:"LS",mountaineer:"MNR",mountaineerpark:"MNR",mountaineercasinoresort:"MNR",monmouthpark:"MTH",mahoningvalley:"MVR",mahoningvalleyracecourse:"MVR",hollywoodgamingatmahoningvalley:"MVR",pennnational:"PEN",presqueisledowns:"PID",prairiemeadows:"PRM",parxracing:"PRX",parx:"PRX",remingtonpark:"RP",santaanitapark:"SA",santaanita:"SA",saratoga:"SAR",thistledown:"TDN",jackthistledown:"TDN",timonium:"TIM",woodbine:"WO"
};
export function chartPurseProfile(track){
 const s=String(track||"").trim(),code=Object.hasOwn(profiles,s.toUpperCase())?s.toUpperCase():aliases[s.toLowerCase().replace(/[^a-z0-9]/g,"")],p=profiles[code];
 return p?{code,races:p[0],dates:p[1],top:p.slice(2,7),tailShare:p[7]}:null;
}
