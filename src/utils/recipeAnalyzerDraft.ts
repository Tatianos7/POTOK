export type RecipeAnalyzerDraft = { name: string; ingredients: string };
const key = (owner: string) => 'potok:recipe-analyzer-draft:v1:' + owner;
const maxAge = 7 * 24 * 60 * 60 * 1000;

export function readRecipeAnalyzerDraft(owner: string, storage?: Storage): RecipeAnalyzerDraft {
  try {
    storage ??= localStorage;
    const raw = storage.getItem(key(owner));
    const draft = raw ? JSON.parse(raw) : null;
    if (draft && typeof draft.name === 'string' && typeof draft.ingredients === 'string' &&
        draft.name.length <= 200 && draft.ingredients.length <= 30000 &&
        Number.isFinite(draft.updatedAt) && draft.updatedAt <= Date.now() && Date.now() - draft.updatedAt < maxAge) {
      return { name: draft.name, ingredients: draft.ingredients };
    }
    if (raw) storage.removeItem(key(owner));
  } catch { /* analyzer still works without local storage */ }
  return { name: '', ingredients: '' };
}

export function writeRecipeAnalyzerDraft(owner: string, draft: RecipeAnalyzerDraft, storage?: Storage) {
  try {
    storage ??= localStorage;
    if (!draft.name.trim() && !draft.ingredients.trim()) storage.removeItem(key(owner));
    else storage.setItem(key(owner), JSON.stringify({ ...draft, updatedAt: Date.now() }));
  } catch { /* analyzer still works without local storage */ }
}

export function clearMatchingRecipeAnalyzerDraft(owner: string, draft: RecipeAnalyzerDraft) {
  const current = readRecipeAnalyzerDraft(owner);
  if (current.name === draft.name && current.ingredients === draft.ingredients) {
    writeRecipeAnalyzerDraft(owner, { name: '', ingredients: '' });
  }
}
