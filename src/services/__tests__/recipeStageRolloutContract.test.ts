import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {bindPrivateDeviceAccount,canAccessPrivateDeviceCache,hasPossiblyUnsyncedDeviceWork} from '../privateDeviceCache';

const source=readFileSync(new URL('../recipeImagesService.ts',import.meta.url),'utf8');

test('protected recipe path checks server eligibility; the legacy mode is unchanged',()=>{
 assert.match(source,/if \(!RECIPE_PRIVATE_MEDIA_PREVIEW\) return true;/);
 assert.match(source,/await privateMediaStagePreviewAllowed\(supabase, userId\)/);
 assert.match(source,/getImageByRecipeId[\s\S]*?!\(await this.mediaAllowed\(userId\)\)/);
 assert.match(source,/getImagesByRecipeIds[\s\S]*?!\(await this.mediaAllowed\(userId\)\)/);
 assert.match(source,/saveImage[\s\S]*?await this.requireMediaPermission\(userId\)/);
 assert.match(source,/deleteImage[\s\S]*?await this.requireMediaPermission\(userId\)/);
 assert.match(source,/if \(RECIPE_PRIVATE_MEDIA_PREVIEW\) return recipePrivateMediaClient.read\(userId, recipeId\);\s*return this.createSignedUrl\(storagePath\);/);
});
test('protected recipe display rejects old inline and cloud-copy fallback, no old draft migration on read',()=>{
 assert.match(source,/isPrivateRecipeImageDataUrl\(storagePath\)\) return RECIPE_PRIVATE_MEDIA_PREVIEW \? null : storagePath/);
 assert.match(source,/RECIPE_PRIVATE_MEDIA_PREVIEW && storagePath\) return null/);
 assert.match(source,/RECIPE_PRIVATE_MEDIA_PREVIEW && storagePaths\[recipeId\]\s*\? null : localImages\[recipeId\]/);
 assert.match(source,/RECIPE_PRIVATE_MEDIA_PREVIEW && uploaded\) \|\| !this.canFallbackToLocal\(error\)/);
 assert.match(source,/RECIPE_PRIVATE_MEDIA_PREVIEW \? \{ cacheControl: '0' \}/);
 assert.match(source,/RECIPE_PRIVATE_MEDIA_PREVIEW\s*\n\s*\? .potok_recipe_local_draft_images_v1_\$\{userId\}.\s*\n\s*:\s*.potok_recipe_images_\$\{userId\}/);
});
test('draft keys are isolated by account and discarded only with explicit owner confirmation',()=>{
 const A='a4a00000-0000-4000-8000-000000000001', B='a4a00000-0000-4000-8000-000000000002';
 const cache=new Map<string,string>();
 const store={get length(){return cache.size},key:(i:number)=>[...cache.keys()][i]??null,
 getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>{cache.set(k,v)},removeItem:(k:string)=>{cache.delete(k)}};
 const aOld='potok_recipe_images_'+A,aDraft='potok_recipe_local_draft_images_v1_'+A,bDraft='potok_recipe_local_draft_images_v1_'+B;
 bindPrivateDeviceAccount(A,undefined,[store]);store.setItem(aOld,'legacy unknown');store.setItem(aDraft,'unique local work');store.setItem(bDraft,'another owner');
 assert.equal(hasPossiblyUnsyncedDeviceWork(A,[store]),true);
 bindPrivateDeviceAccount(B,undefined,[store]);assert.equal(canAccessPrivateDeviceCache(A),false);
 assert.equal(store.getItem(aOld),'legacy unknown');assert.equal(store.getItem(aDraft),'unique local work');
 bindPrivateDeviceAccount(A,undefined,[store]);bindPrivateDeviceAccount(null,A,[store]);
 assert.equal(store.getItem(aOld),null);assert.equal(store.getItem(aDraft),null);assert.equal(store.getItem(bDraft),'another owner');
});
