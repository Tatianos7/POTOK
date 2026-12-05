import test from 'node:test';
import assert from 'node:assert/strict';
import { readRecipeAnalyzerDraft, writeRecipeAnalyzerDraft } from '../recipeAnalyzerDraft';

const store = () => {
  const values = new Map<string,string>();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key,value) => { values.set(key,value); },
    removeItem: key => { values.delete(key); },
  } as Storage;
};

test('unfinished recipe text is restored only for the same owner', () => {
  const storage = store();
  const draft = {name:'Запеканка',ingredients:'200 г творога'};
  writeRecipeAnalyzerDraft('a',draft,storage);
  assert.deepEqual(readRecipeAnalyzerDraft('a',storage),draft);
  assert.deepEqual(readRecipeAnalyzerDraft('b',storage),{name:'',ingredients:''});
  writeRecipeAnalyzerDraft('a',{name:'',ingredients:''},storage);
  assert.deepEqual(readRecipeAnalyzerDraft('a',storage),{name:'',ingredients:''});
});
test('invalid or stale text is discarded and storage failure does not block input', () => {
  const storage = store();
  const key = 'potok:recipe-analyzer-draft:v1:a';
  storage.setItem(key,JSON.stringify({name:'old',ingredients:'old',updatedAt:Date.now()-8*24*60*60*1000}));
  assert.deepEqual(readRecipeAnalyzerDraft('a',storage),{name:'',ingredients:''});
  assert.equal(storage.getItem(key),null);
  storage.setItem(key,'broken');
  assert.deepEqual(readRecipeAnalyzerDraft('a',storage),{name:'',ingredients:''});
  const blocked = new Proxy(storage,{get:()=>{throw new Error('blocked');}});
  assert.doesNotThrow(()=>writeRecipeAnalyzerDraft('a',{name:'test',ingredients:''},blocked));
  assert.deepEqual(readRecipeAnalyzerDraft('a',blocked),{name:'',ingredients:''});
});
