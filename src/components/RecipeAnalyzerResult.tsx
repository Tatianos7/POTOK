import React from 'react';
import { CalculatedIngredient, NutritionTotals } from '../utils/nutritionCalculator';
import RecipeIngredientsTable from './RecipeIngredientsTable';

interface Props {
  items: CalculatedIngredient[];
  totals: NutritionTotals;
  onSaveMenu: () => void;
  onSaveRecipes: () => void;
  onSaveBoth: () => void;
  unresolvedIngredientNames?: string[];
}

const RecipeAnalyzerResult: React.FC<Props> = ({
  items,
  totals,
  onSaveMenu,
  onSaveRecipes,
  onSaveBoth,
  unresolvedIngredientNames = [],
}) => {
  const hasItems = items.length > 0;
  const complete = hasItems && items.every(i => i.resolution_status === 'resolved' && i.canonical_food_id);
  const estimated = complete && items.some(i => i.weightIsEstimate || i.usedCatalogDefault);
  const decimal = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

  return (
    <div className="space-y-4">
      {hasItems ? (
        <>
          <RecipeIngredientsTable items={items} />

          {complete ? (
            <div className="px-2 text-sm text-gray-800" aria-label="Итог рецепта">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">{estimated ? 'Итого (оценка)' : 'ИТОГО'}</span>
                <span className="text-right text-gray-900">{decimal(totals.total.calories)} ккал</span>
              </div>
              <div className="text-[12px] text-gray-600">
                Б {decimal(totals.total.proteins)} / Ж {decimal(totals.total.fats)} / У {decimal(totals.total.carbs)} г
              </div>
              <div className="flex justify-between gap-2 text-[12px] text-gray-600">
                <span>На 100 г ингредиентов</span>
                <span>{`${decimal(totals.per100.proteins)} / ${decimal(totals.per100.fats)} / ${decimal(totals.per100.carbs)} / ${decimal(totals.per100.calories)} ккал`}</span>
              </div>
            </div>
          ) : (
            <p className="px-2 text-sm text-amber-800" role="status">
              Расчёт неполный. Уточните отмеченные ингредиенты и нажмите «Анализировать» снова.
            </p>
          )}
        </>
      ) : (
        <div className="text-center text-sm text-gray-500 pt-4">Здесь появится результат анализа</div>
      )}

      <div className="space-y-3 pt-2">
        <button
          onClick={onSaveMenu}
          disabled={!complete}
          className="w-full h-12 rounded-full border border-gray-800 text-gray-900 text-sm font-semibold disabled:opacity-40"
        >
          СОХРАНИТЬ В ДНЕВНИК
        </button>
        <button
          onClick={onSaveRecipes}
          disabled={!complete}
          className="w-full h-12 rounded-full border border-gray-800 text-gray-900 text-sm font-semibold disabled:opacity-40"
        >
          СОХРАНИТЬ В МОИ РЕЦЕПТЫ
        </button>
        <button
          onClick={onSaveBoth}
          disabled={!complete}
          className="w-full h-12 rounded-full bg-black text-white text-sm font-semibold disabled:opacity-40"
        >
          СОХРАНИТЬ В МОИ РЕЦЕПТЫ И В ДНЕВНИК
        </button>
        {unresolvedIngredientNames.length > 0 && (
          <div className="px-1 text-[11px] text-amber-700">
            Для сохранения нужно подтвердить ингредиенты и их количество. Уточните:
            {' '}
            {unresolvedIngredientNames.slice(0, 3).join(', ')}
            {unresolvedIngredientNames.length > 3 ? '...' : ''}
          </div>
        )}
      </div>
    </div>
  );
};

export default RecipeAnalyzerResult;
