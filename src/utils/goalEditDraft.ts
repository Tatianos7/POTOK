import { isGoalEnergyConsistent, type GoalEditValues } from './goalProjection';

const key = (owner: string) => `potok_goal_macro_draft_v1_${owner}`;

export interface GoalEditDraft {
  attempt: string;
  values: GoalEditValues;
}

export const readGoalEditDraft = (owner: string): GoalEditDraft | null => {
  try {
    const draft = JSON.parse(localStorage.getItem(key(owner)) ?? 'null') as GoalEditDraft | null;
    if (!draft || typeof draft.attempt !== 'string' || !draft.values) return null;
    const { calories, proteins, fats, carbs } = draft.values;
    if (![calories, proteins, fats, carbs].every((v) => typeof v === 'string' && /^\d+$/.test(v))) return null;
    return isGoalEnergyConsistent(+calories, +proteins, +fats, +carbs) ? draft : null;
  } catch {
    return null;
  }
};

export const storeGoalEditDraft = (owner: string, values: GoalEditValues): string | null => {
  try {
    const attempt = crypto.randomUUID();
    localStorage.setItem(key(owner), JSON.stringify({ attempt, values }));
    return attempt;
  } catch {
    return null;
  }
};

export const clearGoalEditDraft = (owner: string, attempt: string): void => {
  try {
    if (readGoalEditDraft(owner)?.attempt === attempt) localStorage.removeItem(key(owner));
  } catch {
    // Confirmed server state does not depend on browser storage.
  }
};
