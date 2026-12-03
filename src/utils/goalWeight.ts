import type { MeasurementHistory } from '../services/measurementsService';

/** Use the latest recorded weight since the goal began; never rewrite the original goal. */
export const latestRecordedWeight = (history: MeasurementHistory[], goalStartDate?: string): number | null => {
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const ordered = [...history]
    .filter((entry) => entry.date <= day && (!goalStartDate || entry.date >= goalStartDate))
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const entry of ordered) {
    const raw = entry.measurements.find((measurement) => measurement.id === 'weight')?.value;
    if (!raw) continue;
    const weight = Number(String(raw).replace(',', '.'));
    if (Number.isFinite(weight) && weight > 0 && weight <= 500) return weight;
  }
  return null;
};

export const weightLeftToGoal = (mode: 'weight-loss' | 'gain' | 'maintain', current: number, target: number): number | null => {
  if (!Number.isFinite(current) || !Number.isFinite(target) || current <= 0 || target <= 0) return null;
  if (mode === 'gain') return Math.max(0, target - current);
  if (mode === 'weight-loss') return Math.max(0, current - target);
  return Math.abs(current - target);
};
