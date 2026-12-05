import React from 'react';
import { CalculatedIngredient } from '../utils/nutritionCalculator';

interface Props {
  items: CalculatedIngredient[];
}

const RecipeIngredientsTable: React.FC<Props> = ({ items }) => {
  if (!items.length) return null;

  const formatIngredientQuantity = (item: CalculatedIngredient): string =>
    item.amountText || '—';

  return (
    <div className="w-full">
          <div className="grid grid-cols-6 text-[11px] text-gray-500 px-2">
        <div className="col-span-2">Продукт</div>
        <div className="text-right">Кол-во</div>
        <div className="text-right">Белки</div>
        <div className="text-right">Жиры</div>
        <div className="text-right">Углеводы</div>
      </div>
      <div className="divide-y divide-gray-200">
        {items.map((i, idx) => (
          <div key={idx} className="grid grid-cols-6 px-2 py-2 text-sm">
            <div className="col-span-2 text-gray-900">
              <div className="break-words">{i.name}</div>
              {i.resolution_status !== 'resolved' && (
                <div className="mt-0.5 text-[10px] leading-snug text-amber-700">
                  {i.warning || 'Не найдено точное совпадение в каталоге.'}
                  {i.candidate_food_names && i.candidate_food_names.length > 0
                    ? ` Возможные варианты: ${i.candidate_food_names.join(', ')}.`
                    : ''}
                </div>
              )}
              {i.resolution_status === 'resolved' && i.resolved_food_name && i.resolved_food_name !== i.name && (
                <div className="mt-0.5 text-[10px] leading-snug text-gray-500">
                  {i.usedCatalogDefault ? 'Для расчёта: ' : ''}{i.resolved_food_name}
                </div>
              )}
            </div>
            <div
              className="text-right text-green-600 text-xs"
              data-testid={`recipe-ingredient-quantity-${idx}`}
              data-original-amount={i.originalAmount ?? i.displayAmount ?? ''}
              data-original-unit={i.originalUnit ?? i.displayUnit ?? ''}
              data-grams-equivalent={i.quantity_g ?? i.gramsEquivalent ?? i.amountGrams}
            >
              {formatIngredientQuantity(i)}
              {i.resolution_status === 'resolved' && (i.weightIsEstimate || i.measuredMass || i.assumedMeasure) && (
                <div className="mt-1 text-[10px] text-gray-500">
                  {i.assumedMeasure && <div>{i.assumedMeasure}</div>}
                  {i.weightIsEstimate ? '≈ ' : ''}{i.quantity_g.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} г для расчёта
                </div>
              )}
            </div>
            <div className="text-right text-gray-800 text-xs">
              {i.resolution_status === 'resolved' ? (Math.round(i.proteins * 100) / 100).toFixed(2) : '—'}
            </div>
            <div className="text-right text-gray-800 text-xs">
              {i.resolution_status === 'resolved' ? (Math.round(i.fats * 100) / 100).toFixed(2) : '—'}
            </div>
            <div className="text-right text-gray-800 text-xs">
              {i.resolution_status === 'resolved' ? (Math.round(i.carbs * 100) / 100).toFixed(2) : '—'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecipeIngredientsTable;
