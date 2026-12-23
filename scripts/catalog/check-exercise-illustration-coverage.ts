import { exerciseIllustrationVariants, exerciseIllustrationRowVariants } from '../../src/data/exerciseIllustrationVariants';
import inventory from '../../src/data/exerciseIllustrationActiveInventory.json';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const rowContentIds = new Set(inventory.equipmentOverrides.map(row=>row.contentId));
const profiles = [
  ...inventory.distinctContentIds.filter(id=>!rowContentIds.has(id)).map(id=>({id, pair:exerciseIllustrationVariants[id]})),
  ...inventory.equipmentOverrides.map(row=>({id:row.exerciseId,pair:exerciseIllustrationRowVariants[row.exerciseId]})),
];
const active = ['female','male'] as const;
const missing = profiles.flatMap(({id,pair})=>active.filter(sex=>!pair?.[sex]).map(sex=>({id,sex})));
for(const {pair} of profiles) for(const path of Object.values(pair??{})){
  if(!path.startsWith('/exercises/')&&!path.startsWith('/exercises-variants/')) throw new Error('Non-catalog image path '+path);
  if(!existsSync(resolve('public'+path))) throw new Error('Missing reviewed asset '+path);
}
const covered=profiles.length*2-missing.length;
console.log(JSON.stringify({activeRows:inventory.stagingActiveRows,distinctIllustrationProfiles:profiles.length,femaleCovered:profiles.filter(p=>p.pair?.female).length,maleCovered:profiles.filter(p=>p.pair?.male).length,totalCovered:covered,totalRequired:profiles.length*2,missing},null,2));
if(process.argv.includes('--require-complete')&&missing.length) process.exitCode=1;
