import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import BaseInput from './ui/BaseInput';
import LowGoalCaloriesWarning from './LowGoalCaloriesWarning';
import { finalizeGoalCaloriesEdit, hasLowGoalCalories, isGoalEnergyConsistent, updateGoalEditValues } from '../utils/goalProjection';

interface EditGoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: { calories: string; proteins: string; fats: string; carbs: string }) => Promise<void> | void;
  initialData: {
    calories: string;
    proteins: string;
    fats: string;
    carbs: string;
  };
  bmr?: number | null;
  weight?: number | null;
}

const EditGoalModal = ({ isOpen, onClose, onSave, initialData, bmr, weight }: EditGoalModalProps) => {
  const [formData, setFormData] = useState({
    calories: initialData.calories || '',
    proteins: initialData.proteins || '',
    fats: initialData.fats || '',
    carbs: initialData.carbs || '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const values = [formData.calories, formData.proteins, formData.fats, formData.carbs];
  const hasAllValues = values.every((value) => /^\d+$/.test(value));
  const energyConsistent = hasAllValues && isGoalEnergyConsistent(
    Number(formData.calories), Number(formData.proteins), Number(formData.fats), Number(formData.carbs)
  );

  const bmrValue = Number(bmr);
  const caloriesValue = Number(formData.calories);
  const showLowCaloriesWarning = hasLowGoalCalories(caloriesValue);
  const showBmrWarning = !showLowCaloriesWarning &&
    Number.isFinite(bmrValue) &&
    Number.isFinite(caloriesValue) &&
    bmrValue > 0 &&
    caloriesValue > 0 &&
    caloriesValue < bmrValue;

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      setSaveError(null);
      // Обновляем данные формы при открытии модального окна
      setFormData({
        calories: initialData.calories || '',
        proteins: initialData.proteins || '',
        fats: initialData.fats || '',
        carbs: initialData.carbs || '',
      });
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen, initialData.calories, initialData.proteins, initialData.fats, initialData.carbs]);

  if (!isOpen) return null;

  const handleChange = (field: keyof typeof formData) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    // Разрешаем только числа
    if (value === '' || /^\d+$/.test(value)) {
      setSaveError(null);
      setFormData((prev) => updateGoalEditValues(prev, field, value));
    }
  };

  const handleCaloriesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (value !== '' && !/^\d+$/.test(value)) return;
    setSaveError(null);

    setFormData((prev) => updateGoalEditValues(prev, 'calories', value));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !energyConsistent) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSave(formData);
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось сохранить цель. Попробуйте ещё раз.');
    } finally {
      setIsSaving(false);
    }
  };

  const inputClasses =
    'w-full max-w-full px-2 min-[376px]:px-3 py-1.5 min-[376px]:py-2 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs min-[376px]:text-sm';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-2 min-[376px]:p-4">
      <div className="bg-white dark:bg-gray-900 rounded-xl w-full max-w-[calc(100vw-16px)] min-[376px]:max-w-md max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <header className="px-2 min-[376px]:px-4 py-3 min-[376px]:py-4 flex items-center justify-between border-b border-gray-200 dark:border-gray-700 sticky top-0 bg-white dark:bg-gray-900 z-10 w-full max-w-full overflow-hidden">
          <div className="flex-1"></div>
          <h1 className="text-base min-[376px]:text-lg font-semibold text-gray-900 dark:text-white flex-1 text-center uppercase whitespace-nowrap">
            РЕДАКТИРОВАТЬ ЦЕЛЬ
          </h1>
          <div className="flex-1 flex justify-end">
            <button
              disabled={isSaving}
              onClick={onClose}
              className="p-1.5 min-[376px]:p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors flex-shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5 min-[376px]:w-6 min-[376px]:h-6 text-gray-700 dark:text-gray-300" />
            </button>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="px-2 min-[376px]:px-4 py-4 min-[376px]:py-6 space-y-4 min-[376px]:space-y-6 w-full max-w-full overflow-hidden">
          {/* Calories */}
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5 min-[376px]:mb-2">
              Калории
            </label>
            <BaseInput
              type="text"
              inputMode="numeric"
              aria-describedby={showLowCaloriesWarning ? 'manual-low-goal-calories' : undefined}
              value={formData.calories}
              onChange={handleCaloriesChange}
              onBlur={() => setFormData((prev) => finalizeGoalCaloriesEdit(prev, weight))}
              className={inputClasses}
              placeholder="0"
            />
            <LowGoalCaloriesWarning id="manual-low-goal-calories" calories={caloriesValue} />
            {showBmrWarning && (
              <div className="mt-1 text-[11px] text-red-600">
                Это ниже базового обмена. Может быть опасно для здоровья.
              </div>
            )}
            {formData.calories !== '' && !energyConsistent && hasAllValues && (
              <p className="mt-1 text-[11px] text-red-600" role="alert">
                Калории и БЖУ не совпадают. Измените калории или один из показателей БЖУ.
              </p>
            )}
          </div>

          {/* Proteins */}
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5 min-[376px]:mb-2">
              Белки (г)
            </label>
            <BaseInput
              type="text"
              inputMode="numeric"
              value={formData.proteins}
              onChange={handleChange('proteins')}
              className={inputClasses}
              placeholder="0"
            />
          </div>

          {/* Fats */}
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5 min-[376px]:mb-2">
              Жиры (г)
            </label>
            <BaseInput
              type="text"
              inputMode="numeric"
              value={formData.fats}
              onChange={handleChange('fats')}
              className={inputClasses}
              placeholder="0"
            />
          </div>

          {/* Carbs */}
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5 min-[376px]:mb-2">
              Углеводы (г)
            </label>
            <BaseInput
              type="text"
              inputMode="numeric"
              value={formData.carbs}
              onChange={handleChange('carbs')}
              className={inputClasses}
              placeholder="0"
            />
          </div>

          {/* Save Button */}
          {!hasAllValues && <p className="text-sm text-red-600" role="alert">Заполните калории и все значения БЖУ.</p>}
          {saveError && <p className="text-sm text-red-600" role="alert">{saveError}</p>}
          <button
            type="submit"
            disabled={!energyConsistent || isSaving}
            className="w-full max-w-full py-3 min-[376px]:py-4 rounded-xl font-semibold text-xs min-[376px]:text-base uppercase bg-gray-900 text-white dark:bg-white dark:text-gray-900 hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ boxSizing: 'border-box' }}
          >
            {isSaving ? 'СОХРАНЯЕМ…' : 'СОХРАНИТЬ'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default EditGoalModal;
