import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { selectExerciseIllustration } from '../exerciseIllustration';
import { exerciseIllustrationVariants, exerciseIllustrationRowVariants } from '../../data/exerciseIllustrationVariants';

const original = '/exercises/legs/side_lying_clamshell.png';
const source = { id: 'a', is_custom:false };
test('same canonical exercise selects explicit female and male assets', () => {
  const f=selectExerciseIllustration(source,'side_lying_clamshell','female',original);
  const m=selectExerciseIllustration(source,'side_lying_clamshell','male',original);
  assert.equal(f.url,'/exercises-variants/side_lying_clamshell-female.webp');
  assert.equal(m.url,original);
  assert.ok(f.isPersonalized && m.isPersonalized && !f.isUnreviewedFallback);
});
test('unset preference preserves prior image, and unknown variant is not mislabelled', () => {
  assert.deepEqual(selectExerciseIllustration(source,'side_lying_clamshell',undefined,original),{url:original,isPersonalized:false,isUnreviewedFallback:false});
  assert.deepEqual(selectExerciseIllustration(source,'unknown','female',original),{url:original,isPersonalized:false,isUnreviewedFallback:true});
  assert.equal(selectExerciseIllustration(source,'unknown','female','').isUnreviewedFallback,false);
});
test('custom exercise never receives unrelated catalog illustration', () => {
  for (const custom of [{id:'a',is_custom:true},{exercise:{id:'b',is_custom:true}}]) {
    assert.equal(selectExerciseIllustration(custom,'side_lying_clamshell','female','owner-image').url,'owner-image');
  }
});
test('all reviewed variant assets exist and are local', () => {
  for(const pair of [...Object.values(exerciseIllustrationVariants),...Object.values(exerciseIllustrationRowVariants)]) for(const path of Object.values(pair)) {
    assert.match(path,/^\/(?:exercises\/[a-z_]+\/[a-z0-9_-]+\.png|exercises-variants\/[a-z0-9_-]+\.webp)$/);
    assert.ok(existsSync(new URL('../../../public'+path,import.meta.url)));
  }
});
test('existing male-figure asset review has exact matching blobs and excludes equipment mismatches', async () => {
  const {createHash}=await import('node:crypto');
  const {readFileSync}=await import('node:fs');
  const records = JSON.parse(readFileSync(new URL('../../data/exerciseIllustrationReviewedOriginals.json',import.meta.url),'utf8')) as Array<{contentId:string;techniqueImageUrl:string;gitBlobSha:string}>;
  assert.equal(records.length,233);
  const replacements = new Map((JSON.parse(readFileSync(new URL('../../data/exerciseIllustrationReviewedVariants.json',import.meta.url),'utf8')) as Array<{identity:string;id:string;sex:string;path:string}>).filter(v=>v.identity==='content'&&v.sex==='male').map(v=>[v.id,v.path]));
  const seen=new Set<string>();
  for (const {contentId, techniqueImageUrl, gitBlobSha} of records) {
    assert.ok(!seen.has(contentId));seen.add(contentId);
    const bytes=readFileSync(new URL('../../../public'+techniqueImageUrl,import.meta.url));
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),gitBlobSha);
    assert.equal(exerciseIllustrationVariants[contentId].male,replacements.get(contentId)??techniqueImageUrl);
  }
  assert.ok(!seen.has('military_press_with_a_kettlebell'));
  assert.ok(!seen.has('push_press_with_a_barbell'));
});
test('new variant hashes match and no identity/sex collision exists', async () => {
  const {createHash}=await import('node:crypto');
  const {readFileSync}=await import('node:fs');
  const records = JSON.parse(readFileSync(new URL('../../data/exerciseIllustrationReviewedVariants.json',import.meta.url),'utf8')) as Array<{identity:'row'|'content';id:string;sex:'male'|'female';path:string;sha256:string}>;
  const keys=new Set<string>(), hashes=new Set<string>();
  for (const {identity,id,sex,path,sha256} of records) {
    const key=[identity,id,sex].join(':');
    assert.ok(!keys.has(key));keys.add(key);
    assert.ok(!hashes.has(sha256),'new illustration cannot be reused under unrelated identity');hashes.add(sha256);
    assert.equal(createHash('sha256').update(readFileSync(new URL('../../../public'+path,import.meta.url))).digest('hex'),sha256);
    assert.equal((identity==='row'?exerciseIllustrationRowVariants:exerciseIllustrationVariants)[id][sex],path);
  }
});
test('equipment-specific rows never display an incompatible shared illustration', async ()=>{
  const {exerciseTechniqueRowVariants}=await import('../../data/exerciseTechniqueRowVariants');
  const {getExerciseContentForExercise}=await import('../exerciseContentLookup');
  for(const [id,{contentId,patch}] of Object.entries(exerciseTechniqueRowVariants)){
    assert.equal(getExerciseContentForExercise({id,catalog_content_id:contentId})?.equipment,patch.equipment);
    for(const sex of ['male','female',undefined] as const) {
      const selection=selectExerciseIllustration({id},contentId,sex,'wrong-shared.png');
      assert.notEqual(selection.url,'wrong-shared.png');
      if(selection.url) assert.equal(selection.url,exerciseIllustrationRowVariants[id]?.[sex??'male']);
    }
  }
});

test('unset preference shows corrected default technique illustration instead of obsolete original', () => {
  const selection=selectExerciseIllustration(source,'reverse_butterfly',undefined,'/exercises/back/reverse_butterfly.png');
  assert.equal(selection.url,'/exercises-variants/reverse_butterfly-male.webp');
  assert.equal(selection.isPersonalized,false);
});

test('every active exercise illustration profile has a distinct reviewed asset for both preferences', async () => {
  const inventory = (await import('../../data/exerciseIllustrationActiveInventory.json')).default;
  const overridden = new Set(inventory.equipmentOverrides.map(row=>row.contentId));
  const profiles = [
    ...inventory.distinctContentIds.filter(id=>!overridden.has(id)).map(id=>({id,pair:exerciseIllustrationVariants[id]})),
    ...inventory.equipmentOverrides.map(row=>({id:row.exerciseId,pair:exerciseIllustrationRowVariants[row.exerciseId]})),
  ];
  for(const {id,pair} of profiles){
    assert.ok(pair?.female,`Missing reviewed female asset: ${id}`);
    assert.ok(pair?.male,`Missing reviewed male asset: ${id}`);
    assert.notEqual(pair.female,pair.male,`Gender variants must be independent: ${id}`);
  }
});

test('reviewed technique corrections select new male, female and default illustrations without changing catalog IDs', () => {
  for(const [id,category] of [['lying_french_press','arms'],['overhead_cable_triceps_extension','arms'],['band_face_pull','back']]) {
    const old=`/exercises/${category}/${id}.png`;
    for(const sex of ['male','female',undefined] as const) {
      const selection=selectExerciseIllustration(source,id,sex,old);
      assert.equal(selection.url,`/exercises-variants/${id}-v2-${sex??'male'}.webp`);
      assert.ok(!selection.isUnreviewedFallback);
    }
  }
});
