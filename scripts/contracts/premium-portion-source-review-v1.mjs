/** Draft preparation only. No SQL, authority issuance, publication or write to a diary.
 * Fix the input portion, not the unmeasured cooked yield. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {SOURCE_SHA,TARGET} from './premium-catalog-expansion-reference-v1.mjs';
const root=new URL('../../docs/premium/drafts/starter-catalog/',import.meta.url);
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=name=>readFile(new URL(name,root));
const keys=['calories','protein','fat','availableCarbs'];
const explicitStageNames={
 beef_patties_roasted_carrot:'Говяжьи котлеты с запечённой морковью',
 chicken_bulgur_zucchini:'Курица с булгуром и кабачком',
};
const assembly=new Set(['greek_yogurt_banana','draft_greek_yogurt_banana_oats_almonds','draft_curd_pear_almonds','draft_greek_yogurt_apple_almonds']);
const physicalNotes={
 beef_patties_roasted_carrot:['Отдельно взвесить котлеты и морковь; учесть оставшийся жир и сок.'],
 chicken_bulgur_zucchini:['Отдельно взвесить курицу, булгур и кабачок; учесть впитанную/испарившуюся воду.'],
 greek_yogurt_banana:['Взвесить очищенный банан, йогурт и итоговую сборку; уточнить продукт.'],
 chicken_pumpkin_mushrooms:['Проверить сорт тыквы, влагу и остаток масла в посуде; разделить блюдо равномерно.'],
 cod_potatoes_carrots:['Подтвердить атлантическую треску, съедобный вес после разморозки, наличие кожицы картофеля; взвесить рыбу и овощи отдельно.'],
 chicken_meatballs_buckwheat:['Шесть тефтелей и гарнир взвесить отдельно; проверить связку без яйца, фактическое количество масла и воду, затем разделить на 2 порции.'],
 lean_beef_zucchini:['Подтвердить отруб, удалить только предусмотренный жир; записать воду, потери сока и масло, взвесить мясо и овощи.'],
 beef_pearl_barley_mushrooms:['Подтвердить точный отруб и сухую перловку; отдельно проверить цвет/готовность и выход крупы, мяса и грибов.'],
 turkey_stewed_cabbage:['Записать оставшуюся жидкость, масло и итоговый вес; разделить компоненты равномерно.'],
 draft_oats_curd_raspberry_almonds:['Проверить выход каши и остаток воды, массу творога и малины без добавок.'],
 draft_egg_chicken_toast_tomato:['Взвесить содержимое двух яиц без скорлупы; проверить потери масла и выход курицы, тоста и яиц.'],
 draft_buckwheat_egg_mushroom_curd:['Взвесить готовую гречку, два яйца без скорлупы, грибы; учесть воду/масло и точный творог.'],
 draft_greek_yogurt_banana_oats_almonds:['Взвесить съедобные ингредиенты и итоговую холодную сборку; подтвердить йогурт и безопасное хранение.'],
 draft_curd_pear_almonds:['Взвесить грушу без сердцевины, творог, миндаль и итоговую сборку; подтвердить творог.'],
 draft_egg_avocado_cucumber:['Взвесить два яйца без скорлупы, мякоть авокадо без косточки/кожуры, огурец; измерить готовую порцию.'],
 draft_greek_yogurt_apple_almonds:['Взвесить яблоко без сердцевины, йогурт, орехи и итоговую сборку; подтвердить продукт.'],
};
const identityChecks={
 '01287':'Точная категория или товар без добавок; разные этикетки 2% не эквивалентны; нужна полная пятикомпонентная основа.',
 '18075':'Точный цельнозерновой хлеб: источник США не идентичен всем российским маркам.',
 '18079':'Точный состав сухарей без добавок, включая аллергены; не подменять хлебом.',
 '09302':'Источник описывает свежую малину; замороженная без сахара требует подтверждения пищевой эквивалентности, не только названия.',
 '11352':'Источник включает мякоть и кожицу; сохранить кожу либо выбрать отдельный источник очищенного картофеля.',
 '23359':'Конкретный top round roast, постное мясо без видимого жира; не переносить на любой отруб.',
 '20008':'Точная сухая гречка и состояние крупы, не готовая каша.',
 '20005':'Сухая перловка; не использовать данные приготовленной крупы.',
 '12061':'Сырой несолёный миндаль, без оболочки/добавок; нужна точная локальная идентичность.',
 '01123':'Съедобное сырое яйцо без скорлупы; целые яйца не масштабировать дробно.',
 '15015':'Точный вид атлантической трески, сырое съедобное филе, без ледяной глазури.',
 '05219':'Сырая грудка индейки без кожи, мякоть, не готовый полуфабрикат.',
 '08120':'Сухие обычные/быстрые нефортифицированные овсяные хлопья; 60 г в предложенных рецептах.',
 'curd':'Нет принятого полного источника для общего класса 5%; этикетки разных производителей не заменяют его.',
 'water':'Технологическая вода: нулевые КБЖУ не определяют сохранённый вес; проверить выпаривание, впитывание и слив.',
};
const labelComparisons=[
 {id:'teos_greek_2_label',name:'TEOS греческий 2%',ingredientName:'Йогурт греческий 2%',url:'https://rskrf.ru/goods/yogurt-grecheskiy-teos-massovoy-doley-zhira-2-0-savushkin-/',calories:66.8,protein:8,fat:2,labelCarbs:4.2,fiber:null},
 {id:'prostokvashino_greek_2_label',name:'Простоквашино Греческий 2%, 235 г',ingredientName:'Йогурт греческий 2%',url:'https://prostokvashino.ru/product/yogurt-prostokvashino-grecheskiy-2---235g/',calories:63,protein:8.7,fat:2,labelCarbs:2.5,fiber:null},
 {id:'prostokvashino_curd_5_label',name:'Простоквашино Творог 5%, 200 г',ingredientName:'Творог 5%',url:'https://prostokvashino.ru/product/tvorog-5-200-g/',calories:117,protein:15,fat:5,labelCarbs:3,fiber:null},
];
const micro=n=>{
 if((typeof n!=='number'&&(typeof n!=='string'||!/^\d+(?:\.\d+)?$/.test(n)))||!Number.isFinite(+n)||+n<0||Math.abs(+n*1e6-Math.round(+n*1e6))>1e-5)throw Error('INVALID_MICRO');
 return BigInt(Math.round(+n*1e6));
};
const fmt=n=>{const x=n<0n?-n:n;return (n<0n?'-':'')+(x/1000000n)+'.'+(x%1000000n).toString().padStart(6,'0')};
const ratio=(x,num,den)=>{const a=x*BigInt(num),b=BigInt(den);if(den<=0||a%b!==0n)throw Error('PRECISION_LOSS');return a/b;};
const split=(x,servings)=>ratio(x,1,servings);
const pass=(name,value)=>value>=micro(TARGET[name][0])&&value<=micro(TARGET[name][1]);
const exactKeys=m=>Object.fromEntries(keys.map(k=>[k,fmt(m[k])]));
const zero=()=>Object.fromEntries(keys.map(k=>[k,0n]));
const plus=(a,b)=>{for(const k of keys)a[k]+=b[k];return a;};
const per100=(r,g,servings)=>{
 if(!r||!Number.isInteger(g)||g<=0||!Number.isInteger(servings)||servings<1)throw Error('INVALID_SOURCE_QUANTITY');
 const v={calories:micro(r.calories),protein:micro(r.protein),fat:micro(r.fat),availableCarbs:micro(r.totalCarbs)-micro(r.fiber)};
 if(v.availableCarbs<0n)throw Error('INVALID_CARB_DEFINITION');
 return Object.fromEntries(keys.map(k=>[k,ratio(v[k],g,100*servings)]));
};
export async function makePortionReview(authoringBytes){
 if(sha(authoringBytes)!==SOURCE_SHA)throw Error('SOURCE_DIGEST_MISMATCH');
 const [rb,qb,mb]=await Promise.all([read('expanded-1703-reference-review-v1.json'),read('expanded-1703-source-review-queue-v1.json'),read('staging-publication/dinner-successor-manifest.json')]);
 const report=JSON.parse(rb),queue=JSON.parse(qb),manifest=JSON.parse(mb);
 if(queue.referenceReportSha256!==sha(rb)||report.runtimePublishable!==false||queue.runtimePublishable!==false||report.week.createsDiaryFact!==false)throw Error('SOURCE_BOUNDARY');
 const original=new Map(JSON.parse(authoringBytes).originalAuthoringCatalog.recipes.map(r=>[r.recipeId,r]));
 const qrows=new Map(queue.rows.map(r=>[r.recipe+'|'+r.row,r])),srRows=new Map(queue.completeArchiveReview.mappedRows.map(r=>[r.recipe+'|'+r.row,r]));
 const all=[...report.selectedPrior,...report.proposals].filter(r=>report.selectedRecipeIds.includes(r.id));
 const staged=new Map(manifest.entries.map(e=>[e.recipeSnapshot.displayNameSnapshot,e]));
 const groups=new Map(),recipeMath=new Map(),recipeInputs=new Map(),coverage=[];
 for(const r of all){
  const proposal=r.basis==='NEW_UNAPPROVED_RECIPE_PROPOSAL',published=Object.hasOwn(explicitStageNames,r.id);
  const servings=proposal?r.proposedServings:r.declaredServings;
  const list=proposal?r.ingredients:r.ingredientReferenceRows;
  if(![1,2].includes(servings)||!physicalNotes[r.id]||r.measuredYieldG!==null)throw Error('UNREVIEWED_PORTION_BASIS');
  let sum=zero();
  const inputs=list.map(i=>{
   const row=proposal?i.key:i.rowId, id=r.id+'|'+row, amount=proposal?i.proposedEdibleInputGrams:i.weightG;
   const q=qrows.get(id),sr=srRows.get(id);
   const name=i.name;
   const unit=proposal?'g':i.unit?.toLowerCase()??(name==='Вода'?'ml':'g');
   if(!Number.isInteger(amount)||amount<=0||!['g','ml'].includes(unit))throw Error('INVALID_INPUT');
   if(!published&&!q)throw Error('UNBOUND_SOURCE_ROW');
   if(!published){
    const status=q.candidateCurrentEvidence?'EXISTING_HEAD_NUMERIC_MATCH':sr.status;
    const source=q.candidateCurrentEvidence??sr.ndbCandidate??'curd';
    const group=groups.get(source)??{sourceKey:source,sourceStatus:status,occurrences:[],identityReview:identityChecks[source]??'Подтвердить точную идентичность, состояние, полную исходную пищевую ценность и право использования.'};
    // An evidence group is a work queue, never a proof that states are interchangeable.
    if(group.sourceStatus!==status)throw Error('GROUP_SOURCE_STATUS_DRIFT');
    group.occurrences.push({recipeId:r.id,row,name,state:q.stateEvidence,amount,unit});groups.set(source,group);
    qrows.delete(id);
    if(sr)srRows.delete(id);
    plus(sum,per100(i.referencePer100g,amount,servings));
   }
   return {row,name,inputAmount:amount,inputUnit:unit,sourceState:proposal?i.state:(q?.stateEvidence??null),processWater:name==='Вода',
    inputAmountPerPortion:fmt(split(micro(amount),servings)),wholeEggCount:proposal?i.wholeEggCount:null,
    finalConsumedWeight:null,retainedInputQuantity:null,sourceApproved:false};
  });
  const entry=published?staged.get(explicitStageNames[r.id]):null;
  if(published){
   if(!entry||entry.recipeSnapshot.baseYield.totalYieldGrams!==null||+entry.recipeSnapshot.baseYield.servings!==servings||
     ['assignedServingsMinimum','assignedServingsMaximum','assignedServingsIncrement'].some(k=>entry.portionRules[k]!=='1.000')||
     !entry.allowedMealTypes.includes('lunch')||!entry.allowedMealTypes.includes('dinner'))throw Error('STAGE_PORTION_DRIFT');
   sum=Object.fromEntries(keys.map(k=>[k,split(micro(entry.recipeSnapshot.fullRecipeNutrition[k==='availableCarbs'?'carbs':k]),servings)]));
   if(inputs.length!==entry.recipeSnapshot.ingredients.length)throw Error('STAGE_INGREDIENT_COUNT_DRIFT');
   for(const [idx,i] of inputs.entries()){
    const s=entry.recipeSnapshot.ingredients[idx];
    if(i.name!==s.displayNameSnapshot||i.inputAmount!==+s.quantity.amount||i.inputUnit!==s.quantity.unit)throw Error('STAGE_INPUT_DRIFT');
    i.sourceState=s.state;
   }
  }
  recipeMath.set(r.id,sum);recipeInputs.set(r.id,{list,servings});
  const old=original.get(r.id);
  const recipeSteps=proposal?r.steps:published?null:old.steps.map(s=>s.instruction_ru);
  if(!published&&(!recipeSteps?.length||recipeSteps.some(s=>typeof s!=='string'||!s.trim())))throw Error('MISSING_STEPS');
  coverage.push({recipeId:r.id,name:r.name,stageAlreadyPublished:published,declaredBatchServings:servings,proposedTestAssignedServings:'1.000',
   fixedServingOnly:true,physicalReview:assembly.has(r.id)?'COLD_ASSEMBLY_PENDING':'THERMAL_PREPARATION_PENDING',
   measuredCookedYieldG:null,confirmedServings:null,cookedGramsPerServing:null,weightBasedScalingAllowed:false,
   measuredYieldRequiredBeforeGramBasedUse:true,releasePhysicalReviewRequired:true,
   sourceApproved:false,recipeReviewApproved:false,runtimePublishable:false,portionReviewApproved:false,
   currentStageRecipeRevision:entry?.recipeRevisionId??null,sourceRecipeSteps:recipeSteps,
   inputAmounts:inputs,portionNotes:physicalNotes[r.id],referenceExactNutritionPerPortion:exactKeys(sum)});
 }
 if(qrows.size||srRows.size||coverage.length!==16)throw Error('ROW_COVERAGE_MISMATCH');
 const days=report.week.days.map(d=>{
  const n=d.ids.reduce((a,id)=>plus(a,recipeMath.get(id)),zero());
  return {day:d.day,exactReference:exactKeys(n),fitsFourAxes:keys.every(k=>pass(k,n[k])),
   hasDairy:d.ids.some(id=>recipeInputs.get(id).list.some(i=>/йогурт|творог/i.test(i.name)))};
 });
 // Exact label deltas only. A missing fiber field and unreviewed carbohydrate
 // semantics block any real substitute, even if a numeric what-if fits.
 const labelSensitivity=labelComparisons.map(label=>{
  const comparisons=report.week.days.map(d=>{
   const n=d.ids.reduce((a,id)=>plus(a,recipeMath.get(id)),zero());let affected=0;
   for(const id of d.ids){const ri=recipeInputs.get(id);
    for(const i of ri.list.filter(i=>i.name===label.ingredientName)){
     const g=i.proposedEdibleInputGrams??i.weightG;
     affected+=g/ri.servings;
     // Only compare disclosed calories, protein and fat. Label carbohydrate
     // is not a trusted available-carbohydrate field; no synthetic fiber zero.
     for(const k of ['calories','protein','fat']){
      const delta=micro(label[k])-micro(i.referencePer100g[k]);n[k]+=ratio(delta,g,100*ri.servings);
     }
    }
   }
   return {day:d.day,affectedEdibleGrams:affected,calories:fmt(n.calories),protein:fmt(n.protein),fat:fmt(n.fat),
    fitsThreeDisclosedAxes:['calories','protein','fat'].every(k=>pass(k,n[k])),fourAxisDecision:'BLOCKED_INCOMPLETE_SOURCE'};
  });
  return {...label,notAuthorizedSubstitution:true,sourceApproved:false,comparisons};
 });
 return {contract:'potok-premium-fixed-portion-source-review-v1',status:'DRAFT_NOT_RUNTIME_INPUT',
  sourceDigests:{authoring:SOURCE_SHA,referenceReport:sha(rb),sourceQueue:sha(qb),existingStageManifest:sha(mb)},
  testServingRule:'ONE_FIXED_RECIPE_PORTION_NO_COOKED_GRAM_CLAIM',physicalReviewCounts:{unpublishedColdAssembly:coverage.filter(r=>!r.stageAlreadyPublished&&r.physicalReview==='COLD_ASSEMBLY_PENDING').length,unpublishedThermal:coverage.filter(r=>!r.stageAlreadyPublished&&r.physicalReview==='THERMAL_PREPARATION_PENDING').length,alreadyStageFixedOnly:coverage.filter(r=>r.stageAlreadyPublished).length},
  sourceGroups:[...groups.values()].sort((a,b)=>a.sourceKey.localeCompare(b.sourceKey)),recipes:coverage,exactReferenceDays:days,labelSensitivity,
  conditions:{sourceApproved:false,portionReviewApproved:false,allergenSafetyReviewed:false,runtimePublishable:false,mayActivate:false,createsDiaryFact:false,restrictedDietCoverageProven:false},
  note:'Сначала технический контроль фиксированной порции; физическое взвешивание и точное подтверждение состава до публикации. Не выдавать сырой вес за готовый; не считать неизвестную клетчатку нулевой; никакой автоматической подмены.'};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(!process.argv[2])throw Error('Pinned authoring JSON required');
 console.log(JSON.stringify(await makePortionReview(await readFile(process.argv[2])),null,2));
}
