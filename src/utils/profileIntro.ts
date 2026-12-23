import type { ExerciseVisualSex, ProfileIntroStatus } from '../types';

export function normalizeExerciseVisualSex(value: unknown): ExerciseVisualSex | null | undefined {
  return value === 'female' || value === 'male' || value === null ? value : undefined;
}
export function normalizeProfileIntroStatus(value: unknown): ProfileIntroStatus | null | undefined {
  return value === 'pending' || value === 'completed' || value === 'skipped' || value === null ? value : undefined;
}

/** Missing schema or timestamps must never force an older account through intro.
 * The server records one migration-time cutoff, all future profile rows inherit it.
 */
export function shouldShowProfileIntro(authCreatedAt?: string, status?: ProfileIntroStatus | null, activationAt?: string | null): boolean {
  if (status !== 'pending' || !authCreatedAt || !activationAt) return false;
  const created = Date.parse(authCreatedAt), activated = Date.parse(activationAt);
  return Number.isFinite(created) && Number.isFinite(activated) && created >= activated;
}
