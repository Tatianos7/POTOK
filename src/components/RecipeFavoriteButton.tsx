import { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { recipesService } from '../services/recipesService';

export default function RecipeFavoriteButton({ recipeId, ownerId }: { recipeId: string; ownerId: string }) {
  // The caller keys this component by owner + recipe. No state is carried across either.
  const alive = useRef(false);
  const writeLock = useRef(false);
  const [favorite, setFavorite] = useState<boolean | null>(null);
  const [error, setError] = useState<'load' | 'write' | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    alive.current = true;
    let active = true;
    void recipesService.isRecipeFavorite(recipeId, ownerId).then(value => {
      if (active) setFavorite(value);
    }).catch(() => {
      if (active) setError('load');
    });
    return () => { active = false; alive.current = false; };
  }, [recipeId, ownerId, reload]);

  async function toggle() {
    if (favorite === null || writeLock.current) return;
    writeLock.current = true;
    setSaving(true);
    setError(null);
    const desired = !favorite;
    try {
      if (desired) await recipesService.addToFavorites(recipeId, ownerId);
      else await recipesService.removeFromFavorites(recipeId, ownerId);
      if (alive.current) setFavorite(desired);
    } catch {
      // Keep the last confirmed state. The same click retries the same intent.
      if (alive.current) setError('write');
    } finally {
      writeLock.current = false;
      if (alive.current) setSaving(false);
    }
  }

  const label = favorite ? 'Убрать рецепт из избранных' : 'Добавить рецепт в избранные';
  return (
    <div className="space-y-1">
      <button type="button" onClick={() => void toggle()} aria-label={label}
        aria-pressed={favorite ?? undefined} aria-busy={saving || (favorite === null && !error)}
        disabled={favorite === null || saving}
        className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-gray-800 hover:bg-gray-100 disabled:opacity-60 dark:text-gray-100 dark:hover:bg-gray-800">
        <Heart aria-hidden="true" className={favorite ? 'h-5 w-5 fill-rose-600 text-rose-600' : 'h-5 w-5'} />
        {favorite === null ? error ? 'Избранное недоступно' : 'Проверяем избранное…'
          : saving ? 'Сохраняем…' : favorite ? 'В избранных' : 'В избранное'}
      </button>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">
        {error === 'load' ? 'Не удалось проверить избранное.'
          : 'Не удалось подтвердить отметку. Нажми сердечко ещё раз.'}
      </p>}
      {error === 'load' && <button type="button" className="min-h-11 px-2 text-sm underline"
        onClick={() => { setError(null); setReload(value => value + 1); }}>Повторить проверку</button>}
    </div>
  );
}
