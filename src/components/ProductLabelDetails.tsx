import type { Food } from '../types';
import type { NativeManualFoodLabelV1 } from '../services/nativeManualFoodLabelsV1';

type ProductIdentityFields = Readonly<{ name: string; brand?: string | null; barcode?: string | null }>;
type NutritionFields = Readonly<Record<'calories' | 'protein' | 'fat' | 'carbs', number | string | null | undefined>>;
const wrap = { overflowWrap: 'anywhere' } as const;
const displayNumber = new Intl.NumberFormat('ru-RU', { useGrouping: false, maximumFractionDigits: 3 });

/** Render persisted fields independently: never append the brand to the saved name. */
export function ProductIdentity({ name, brand, barcode, showBarcode = true, nameClassName = 'text-sm font-semibold' }: ProductIdentityFields & {
  showBarcode?: boolean;
  nameClassName?: string;
}) {
  const cleanBrand = brand?.trim();
  const cleanBarcode = barcode?.trim();
  return <span data-product-identity className="block min-w-0 max-w-full" style={wrap}>
    <span data-product-name className={`block min-w-0 max-w-full text-gray-900 dark:text-white ${nameClassName}`} style={wrap}>{name}</span>
    {cleanBrand && <span data-product-brand className="mt-0.5 block min-w-0 max-w-full text-xs text-gray-600 dark:text-gray-300" style={wrap}>Марка: {cleanBrand}</span>}
    {showBarcode && cleanBarcode && <span data-product-barcode className="mt-0.5 block min-w-0 max-w-full text-xs text-gray-500 dark:text-gray-400" style={wrap}>Штрихкод: {cleanBarcode}</span>}
  </span>;
}

export function formatProductLabelNumber(value: NutritionFields[keyof NutritionFields]) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return '—';
  const n = Number(value);
  return Number.isFinite(n) ? displayNumber.format(n) : '—';
}

/** Values are from the canonical gram label or the original native basis; no conversion here. */
export function ProductLabelNutrition({ values, basis }: { values: NutritionFields; basis: '100 г' | '100 мл' | '1 порцию' }) {
  return <span data-product-nutrition className="mt-1 block min-w-0 max-w-full text-xs text-gray-600 dark:text-gray-300" style={wrap}>
    <span className="block font-medium">КБЖУ на {basis}</span>
    <span className="mt-0.5 flex flex-wrap gap-x-2 gap-y-1">
      <span>{formatProductLabelNumber(values.calories)} ккал</span>
      <span>Б: {formatProductLabelNumber(values.protein)} г</span>
      <span>Ж: {formatProductLabelNumber(values.fat)} г</span>
      <span>У: {formatProductLabelNumber(values.carbs)} г</span>
    </span>
  </span>;
}

export function GramProductDetails({ food, nameClassName, showBarcode = true }: { food: Food; nameClassName?: string; showBarcode?: boolean }) {
  return <span className="block min-w-0 max-w-full">
    <ProductIdentity name={food.name} brand={food.brand} barcode={food.barcode} showBarcode={showBarcode} nameClassName={nameClassName} />
    <ProductLabelNutrition values={food} basis="100 г" />
  </span>;
}

export function NativeProductDetails({ label, barcode, nameClassName }: { label: NativeManualFoodLabelV1; barcode?: string; nameClassName?: string }) {
  return <span className="block min-w-0 max-w-full">
    <ProductIdentity name={label.name} brand={label.brand} barcode={barcode} nameClassName={nameClassName} />
    <ProductLabelNutrition values={label.perBasis} basis={label.unit === 'ml' ? '100 мл' : '1 порцию'} />
  </span>;
}
