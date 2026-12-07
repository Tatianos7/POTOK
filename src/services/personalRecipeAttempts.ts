const pending = new Map<string, string>();

// Persist opaque attempt IDs within this tab, not ingredients, recipe names or diary details.
export async function beginPersonalRecipeAttempt(owner: string, operation: string, intent: unknown) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([owner, operation, intent])));
  const key = 'potok:personal-recipe:v1:' + Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
  let id = pending.get(key);
  try { id ??= sessionStorage.getItem(key) ?? undefined; } catch { /* memory fallback */ }
  if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) id = crypto.randomUUID();
  pending.set(key, id);
  try { sessionStorage.setItem(key, id); } catch { /* memory fallback */ }
  return {
    id,
    complete() {
      if (pending.get(key) === id) pending.delete(key);
      try { if (sessionStorage.getItem(key) === id) sessionStorage.removeItem(key); } catch { /* unavailable */ }
    },
  };
}

export function personalRecipeErrorMessage(error: unknown) {
  const message = (error as { message?: unknown } | null)?.message;
  if (message === 'recipe_meal_changed') return 'Приём пищи изменился. Обновите дневник и откройте сохранение рецепта заново.';
  if (message === 'recipe_invalid_content') return 'Не удалось сохранить состав этого приёма.';
  if (message === 'recipe_stale') return 'Рецепт изменился в другом окне. Откройте его заново и проверьте порцию.';
  if (message === 'recipe_future_day') return 'Эту порцию можно добавить на сегодня или в прошедший день. Для плана используйте копирование в дневнике.';
  if (message === 'recipe_nutrition_unavailable') return 'В рецепте не хватает данных, чтобы надёжно рассчитать порцию.';
  if (message === 'recipe_already_removed') return 'Предыдущая запись уже удалена. Повтор её не восстановит.';
  return 'Сохранение не подтверждено. Проверьте соединение и повторите с теми же данными.';
}
