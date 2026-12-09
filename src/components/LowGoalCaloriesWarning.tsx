import { hasLowGoalCalories } from '../utils/goalProjection';

interface LowGoalCaloriesWarningProps {
  calories?: number | null;
  id?: string;
}

export default function LowGoalCaloriesWarning({ calories, id }: LowGoalCaloriesWarningProps) {
  if (!hasLowGoalCalories(calories)) return null;

  return (
    <p
      id={id}
      role="status"
      className="my-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm leading-snug text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <strong>Дневная цель ниже 1000 ккал.</strong>{' '}
      Это очень низкая калорийность. POTOK не рекомендует такую цель. Обсудите её с врачом или диетологом.
    </p>
  );
}
