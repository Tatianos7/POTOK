import type {ShoppingLineV6} from './stagingPersonalShoppingV6';

// Reference purchase projection only. Never write these estimates into recipes,
// nutrient snapshots, confirmed batch inventories, or the diary. All inputs are
// the independently checked V6 projection of a particular saved plan version.
const AH='USDA Agriculture Handbook 102, табл. 1';
const FBG='USDA Food Buying Guide';
const TEXAS='Texas A&M AgriLife, табл. 1';
const TURKEY='USAPEEC, Turkey Buyers Guide, стр. 10';
// Sources: https://www.ars.usda.gov/ARSUserFiles/80400525/Data/Classics/ah102.pdf
// https://foodbuyingguide.fns.usda.gov/files/Reports/USDA_FBG_Section2_Vegetables_YieldTable.pdf
// https://foodbuyingguide.fns.usda.gov/files/Reports/USDA_FBG_Section1_MeatsAndMeatAlternates_YieldTable.pdf
// https://mytexas.ag.tamu.edu/wp-content/uploads/2026/02/cost-and-yield-comparisons-of-ready-to-cook-chicken-products.pdf
// https://www.usapeec.org/downloads/files/Buyers%20Guides/USAPEECTurkeyBuyersGuide.pdf
// Each ratio = grams cooked edible / grams of the indicated purchased form.
// A generic category estimate is explicitly distinguished from a matched cut.
type Rule={id:string;recipeIds:readonly string[];purchase:string;yieldNumerator:number;yieldDenominator:number;source:string;note:string;direct?:{id:string;state:string};pieces?:boolean};
const c=(id:string)=>'canonical:'+id;
const r=(id:string)=>'reference:'+id;
const raw=(id:string)=>({id,state:'raw'});
const directEgg=c('77e37526-dc52-5699-af3e-9c2e50ad6538');
const fish=(id:string,recipe:string,purchase:string,direct?:Rule['direct']):Rule=>({id:r(id),recipeIds:[recipe],purchase,yieldNumerator:70,yieldDenominator:100,source:FBG+' 1-44',note:'Средний выход рыбного филе, не отдельное измерение этого вида и способа запекания. Филе без костей и ледяной глазури.',direct});
const rules:readonly Rule[]=[
 {id:c('6a6b5b22-9974-5ef3-97b2-d1c62d7c0b30'),recipeIds:['0c4bf1a0-a55f-5b45-a5bc-480c628b5044','34bd3772-0428-5690-998d-36b4a9cd53e3'],purchase:'Нут сухой',yieldNumerator:207,yieldDenominator:100,source:AH+' №859',note:'После замачивания и варки, без жидкости.'},
 {id:c('bac0fbf6-9be4-5020-8239-230656b2c180'),recipeIds:['9a15ba0f-d03a-5a1a-a60f-eb837adc85bb'],purchase:'Чечевица сухая',yieldNumerator:261,yieldDenominator:100,source:AH+' №1417',note:'Варка с удалением жидкости; сорт и время влияют на выход.',direct:{id:c('cdbc008d-e78a-5140-b939-3ec843ca9306'),state:'dry'}},
 {id:r('11367'),recipeIds:['D06'],purchase:'Картофель свежий целый',yieldNumerator:81,yieldDenominator:100,source:FBG+' 2-33; '+AH+' №2034',note:'Выход после очистки 81%, затем средний выход при варке очищенного 100%.',direct:raw(c('e2a8cb47-677b-5cf1-b9db-660269217528'))},
 {id:r('11091'),recipeIds:['D07','V35_USAL16','V35_USAL16C'],purchase:'Брокколи свежая, подготовленная',yieldNumerator:100,yieldDenominator:100,source:AH+' №411',note:'Обрезанные свежие соцветия/стебли, без несъедобных частей; варка.',direct:raw(c('cfeac1c1-c6be-57fb-8fb9-ecd29c1350b8'))},
 {id:r('11136'),recipeIds:['D08'],purchase:'Цветная капуста свежая, подготовленная',yieldNumerator:97,yieldDenominator:100,source:AH+' №501',note:'Очищенные соцветия перед варкой.',direct:raw(r('11135'))},
 {id:r('11061'),recipeIds:['D09'],purchase:'Стручковая фасоль замороженная',yieldNumerator:88,yieldDenominator:100,source:FBG+' 2-7',note:'Замороженные целые стручки; варка, без жидкости и ледяной глазури.',direct:{id:r('11060'),state:'frozen'}},
 {id:r('11099'),recipeIds:['D10'],purchase:'Брюссельская капуста свежая, очищенная',yieldNumerator:109,yieldDenominator:100,source:AH+' №426',note:'Подготовленные кочанчики; при варке возможен прирост воды.'},
 {id:r('11125'),recipeIds:['D11','V46_TUNA_TOAST'],purchase:'Морковь сырая, очищенная',yieldNumerator:92,yieldDenominator:100,source:AH+' №484',note:'Очищенная морковь перед варкой.',direct:raw(c('02f0b241-ab4a-4f8f-86f5-fbbcf24a729d'))},
 {id:r('11478'),recipeIds:['D12'],purchase:'Кабачок сырой с кожицей, подготовленный',yieldNumerator:86,yieldDenominator:95,source:FBG+' 2-40',note:'Отношение массы готовых кубиков 86% к массе подготовленных сырых 95%; без концов.',direct:raw(c('4a5abfb0-8c91-4457-a598-b3a7863fd63f'))},
 {id:r('05065'),recipeIds:['D13','Q6','V35_USAL17','V62_CUCUMBER_CHICKEN_ROLL'],purchase:'Куриная грудка, сырое филе без кожи и костей',yieldNumerator:81,yieldDenominator:100,source:TEXAS,note:'Филе, влажный способ готовки (тушение как ориентир для варки); без кожи и костей.',direct:raw(c('b2a26e9d-8c1c-476b-971f-36d9bdd92187'))},
 {id:r('05064'),recipeIds:['V59_CHICKEN_ROAST'],purchase:'Куриная грудка, сырое филе без кожи и костей',yieldNumerator:73,yieldDenominator:100,source:TEXAS,note:'Филе, запекание; исходный справочный выход 73%.',direct:raw(c('b2a26e9d-8c1c-476b-971f-36d9bdd92187'))},
 {id:r('16050'),recipeIds:['V59_TUNA_BEAN'],purchase:'Фасоль белая сухая',yieldNumerator:238,yieldDenominator:100,source:AH+' №171–173',note:'Средний выход сухой фасоли после замачивания и варки; сорта белой фасоли различаются.'},
 {id:r('01129'),recipeIds:['D18','Q11','V35_USAL14','V35_USAL19A','V35_USAL19C','V46_TUNA_TOAST','V59_TUNA_EGG'],purchase:'Яйца куриные, целые',yieldNumerator:1,yieldDenominator:1,source:'USDA SR28 01123; FDC 173424',note:'По справочнику одно крупное яйцо — 50 г съедобной части сырым или вкрутую; размер бывает разным.',direct:raw(directEgg),pieces:true},
 {id:r('05711'),recipeIds:['D21'],purchase:'Грудка индейки, сырое филе без кожи и костей',yieldNumerator:75,yieldDenominator:100,source:TURKEY,note:'Средний выход бескостной индейки без кожи (4 порции по 3 унции из 1 фунта), не измерение именно грудки в фольге.',direct:raw(c('7a24c241-1915-5b05-9b99-21e8aed3adcf'))},
 fish('15067','D22','Минтай, сырое филе',raw(r('15066'))),
 fish('15016','D23','Треска атлантическая, сырое филе',raw(c('57244e3d-045e-5495-a2bb-632f8ec3cd4f'))),
 fish('15047','D24','Скумбрия атлантическая, сырое филе',raw(r('15046'))),
 fish('15040','D25','Сельдь атлантическая, сырое филе'),
 {id:r('05098'),recipeIds:['D26'],purchase:'Куриное бедро сырое, без кожи и костей',yieldNumerator:63,yieldDenominator:100,source:FBG+' 1-21',note:'Бескостное бедро без кожи; выход после обрезки и приготовления.'},
 {id:r('05722'),recipeIds:['D35'],purchase:'Бедро индейки сырое, без кожи и костей',yieldNumerator:75,yieldDenominator:100,source:TURKEY,note:'Средний выход бескостной индейки без кожи, не отдельное измерение запечённого бедра.'},
 fish('15212','D36','Горбуша, сырое филе'),
];
// Rule IDs and recipe membership are both pinned: a new preparation is NOT
// automatically covered just because it has the same food name/identity.
const map=new Map(rules.map(x=>[x.id,x]));
// The catalog sometimes names dry ingredients after their final dish. A shopping
// label must say what is actually bought, without changing the saved food name.
const dryNames=new Map<string,string>([
 [c('1240cfc5-c62d-45e8-be39-ded36c005ed1'),'Булгур сухой'],
 [c('83fa93aa-2f71-5466-8b98-775250547b96'),'Перловая крупа сухая'],
 [c('4d2b8a22-1e93-5953-8c3c-c1171a0f088f'),'Гречка необжаренная, сухая'],
 [r('20444'),'Рис белый длиннозёрный, сухой'],
 [r('20009'),'Гречка обжаренная, сухая'],
 [c('57724da6-9b8a-55a8-bdcd-de4b34ae1592'),'Овсяные хлопья сухие'],
 [r('20031'),'Пшено сухое'],
 [r('20035'),'Киноа сухая'],
 [r('20124'),'Макароны цельнозерновые сухие'],
 [c('cdbc008d-e78a-5140-b939-3ec843ca9306'),'Чечевица сухая'],
]);
const rawNames=new Map<string,string>([[r('15066'),'Минтай аляскинский, очищенное филе без глазури'],[r('15175'),'Кальмар, очищенная сырая мякоть без глазури'],[c('59fc8866-1444-51b0-a78e-d276f3f60dc5'),'Говядина, верхняя часть бедра, без видимого жира']]);
export const shoppingPurchaseName=(line:ShoppingLineV6)=>line.kind==='food'&&line.unit==='g'?(line.state==='dry'?dryNames.get(line.identity):line.state==='raw'?rawNames.get(line.identity):undefined)??line.name:line.name;

export const procurementRuleIds=rules.map(x=>x.id);
export type ProcurementEstimate={identity:string;purchase:string;primary:string;detail:string;source:string;note:string;cookedAmount12:number;directAmount12:number;estimatedRawGrams:number;recipeIds:string[]};
const fmt=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:4});
const key=(l:ShoppingLineV6)=>JSON.stringify([l.identity,l.state,l.unit]);
export function deriveShoppingProcurement(lines:readonly ShoppingLineV6[]){
 const directLines=lines.filter(x=>x.kind==='food'&&x.state!=='cooked');
 const held:ShoppingLineV6[]=[], estimates:ProcurementEstimate[]=[],preparedDrinks:ShoppingLineV6[]=[],readyFoods:ShoppingLineV6[]=[];
 const consumed=new Set<string>();
 const groups=new Map<string,{rule:Rule;lines:{rule:Rule;line:ShoppingLineV6}[]}>();
 for(const line of lines.filter(x=>x.kind==='food'&&x.state==='cooked')){
  // Brewed drink quantity is explicit. Never invent the dry tea/coffee dose.
  const drinkIds:Record<string,readonly string[]>={'reference:14209':['DR_COFFEE','DR_COFFEE_MILK'],'reference:14355':['DR_TEA','DR_TEA_MILK'],'reference:14278':['DR_GREEN_TEA','V51_GREEN_TEA'],'canonical:29e7a924-074b-5c30-94a1-4af3c6b4e5ec':['V51_GREEN_TEA'],'canonical:8af621ff-5eae-5ce8-8397-ff5f533b0137':['V35_BD02','V35_BD05','V49_COFFEE_LF'],'canonical:29385955-21c9-51ff-a40f-d5a6b8ee7bb1':['V35_BD01','V35_BD04','V49_TEA_LF'],'canonical:8440cddd-3907-50ef-99bb-04bf2ad534ce':['V49_DECAF','V49_DECAF_MILK','V49_DECAF_LF'],'canonical:0b8dde71-e852-5daa-b464-ea269cb2735c':['V49_CHAMOMILE']};
  const drinkRecipes=drinkIds[line.identity];
  if(drinkRecipes&&line.unit==='g'&&Number.isSafeInteger(line.occurrences)&&line.occurrences>0&&line.recipeIds.length>0&&line.recipeIds.every(id=>drinkRecipes.includes(id))&&Number.isSafeInteger(line.amount12)&&line.amount12>=line.occurrences*220*12000&&line.amount12<=line.occurrences*250*12000){preparedDrinks.push(line);continue;}
  if(line.identity==='canonical:44fa6c71-b2bb-5269-a4f8-991f163d2b4e'&&line.unit==='g'&&line.recipeIds.length>0&&line.recipeIds.every(id=>['V35_USAL02','V35_USAL13C','V35_USAL01A'].includes(id))&&Number.isSafeInteger(line.amount12)&&line.amount12>0){readyFoods.push(line);continue;}
  const rule=map.get(line.identity);
  if(!rule||line.unit!=='g'||!line.recipeIds.length||!line.recipeIds.every(id=>rule.recipeIds.includes(id))||!Number.isSafeInteger(line.amount12)||line.amount12<=0){held.push(line);continue;}
  const groupKey=rule.direct?JSON.stringify([rule.direct.id,rule.direct.state,'g']):rule.id;
  const g=groups.get(groupKey);
  if(g){if(g.rule.purchase!==rule.purchase||Boolean(g.rule.pieces)!==Boolean(rule.pieces))throw Error('PROCUREMENT_GROUP_CONFLICT');g.lines.push({rule,line});}
  else groups.set(groupKey,{rule,lines:[{rule,line}]});
 }
 for(const {rule,lines:group} of groups.values()){
  const direct=rule.direct&&directLines.find(x=>x.identity===rule.direct!.id&&x.state===rule.direct!.state&&x.unit==='g');
  if(direct&&consumed.has(key(direct)))throw Error('PROCUREMENT_DUPLICATE_DIRECT');
  if(direct)consumed.add(key(direct));
  const d=direct?.amount12??0;
  // Sum exact raw mass requirements for each preparation of the same purchased
  // food; include the directly weighed raw ingredient exactly once.
  let numerator=BigInt(d),denominator=12000n;
  for(const {line,rule:r} of group){
   const n=BigInt(line.amount12)*BigInt(r.yieldDenominator),den=12000n*BigInt(r.yieldNumerator);
   numerator=numerator*den+n*denominator;denominator*=den;
  }
  const cooked=group.reduce((sum,x)=>sum+x.line.amount12,0);
  const rawGrams=Number((numerator+denominator-1n)/denominator);
  const units=rule.pieces?Number((numerator+denominator*50n-1n)/(denominator*50n)):null;
  const primary=units!==null?'≈ '+fmt(units)+' шт.':'≈ '+(rawGrams>=1000?fmt(rawGrams/1000)+' кг':fmt(rawGrams)+' г');
  const detail=fmt(cooked/12000)+' г готового по рецептам'+(direct?' + '+fmt(d/12000)+' г до приготовления для других блюд':'')+(units!==null?'; ориентир 50 г/шт., округлено вверх.':'; закупочный вес округлён вверх до грамма.');
  estimates.push({identity:rule.id,purchase:rule.purchase,primary,detail,source:[...new Set(group.map(x=>x.rule.source))].join('; '),note:[...new Set(group.map(x=>x.rule.note))].join(' '),cookedAmount12:cooked,directAmount12:d,estimatedRawGrams:rawGrams,recipeIds:[...new Set([...group.flatMap(x=>x.line.recipeIds),...(direct?.recipeIds??[])])].sort()});
 }
 return {direct:directLines.filter(x=>!consumed.has(key(x))),estimates,held,preparedDrinks,readyFoods,water:lines.filter(x=>x.kind==='water'),purchaseListComplete:false as const};
}
