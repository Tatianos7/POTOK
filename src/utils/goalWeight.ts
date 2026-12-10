import type { MeasurementHistory } from '../services/measurementsService';
import { parseRecordedMeasurement } from './measurementValues';

import type { GoalMode } from './goalProjection';
import { toIsoDay } from './dateKey';

export const normalizeGoalMode = (goalType?: string): GoalMode => {
  const value = (goalType || '').toLowerCase();
  if (value.includes('похуд') || value === 'weight-loss') return 'weight-loss';
  if (value.includes('набор') || value === 'gain') return 'gain';
  return 'maintain';
};

/** Use the latest recorded weight since the goal began; never rewrite the original goal. */
export const latestRecordedWeight = (
  history: MeasurementHistory[],
  goalStartDate?: string,
  day = toIsoDay(new Date()),
): number | null => {
  const ordered = [...history]
    .filter((entry) => entry.date <= day && (!goalStartDate || entry.date >= goalStartDate))
    .sort((a, b) => b.date.localeCompare(a.date));
  for (const entry of ordered) {
    const raw = entry.measurements.find((measurement) => measurement.id === 'weight')?.value;
    const weight = parseRecordedMeasurement(raw);
    if (weight !== null && weight <= 500) return weight;
  }
  return null;
};

export const weightLeftToGoal = (mode: 'weight-loss' | 'gain' | 'maintain', current: number, target: number): number | null => {
  if (!Number.isFinite(current) || !Number.isFinite(target) || current <= 0 || target <= 0) return null;
  if (mode === 'gain') return Math.max(0, target - current);
  if (mode === 'weight-loss') return Math.max(0, current - target);
  return Math.abs(current - target);
};
