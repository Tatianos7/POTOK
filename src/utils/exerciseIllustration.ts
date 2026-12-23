import { exerciseIllustrationVariants, exerciseIllustrationRowVariants, type ExerciseIllustrationSex } from '../data/exerciseIllustrationVariants';
import { exerciseTechniqueRowVariants } from '../data/exerciseTechniqueRowVariants';

export interface ExerciseIllustrationSelection {
  url: string;
  isPersonalized: boolean;
  isUnreviewedFallback: boolean;
}
type Source = {
  id?: string | null;
  exercise_id?: string | null;
  canonical_exercise_id?: string | null;
  is_custom?: boolean | null;
  exercise?: Source | null;
} | null | undefined;

function ownAssetUrl(path: string) {
  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}${path}`;
}

export function selectExerciseIllustration(
  source: Source,
  contentId: string | null | undefined,
  preference: ExerciseIllustrationSex | null | undefined,
  originalUrl: string,
): ExerciseIllustrationSelection {
  const original = { url: originalUrl, isPersonalized: false, isUnreviewedFallback: false };
  if (!contentId || source?.is_custom === true || source?.exercise?.is_custom === true) return original;
  const ids = [source?.exercise_id, source?.exercise?.id, source?.id, source?.exercise?.canonical_exercise_id, source?.canonical_exercise_id];
  const exactRowVariant = ids.find(id => id && Object.prototype.hasOwnProperty.call(exerciseTechniqueRowVariants,id) && exerciseTechniqueRowVariants[id].contentId===contentId);
  if (exactRowVariant) {
    const path = exerciseIllustrationRowVariants[exactRowVariant]?.[preference ?? 'male'];
    return path ? {url:ownAssetUrl(path),isPersonalized:Boolean(preference),isUnreviewedFallback:false} : {url:'',isPersonalized:false,isUnreviewedFallback:false};
  }
  const pair = Object.prototype.hasOwnProperty.call(exerciseIllustrationVariants,contentId) ? exerciseIllustrationVariants[contentId] : undefined;
  if (!preference) return pair?.male && (!originalUrl || pair.male.startsWith('/exercises-variants/')) ? {url:ownAssetUrl(pair.male),isPersonalized:false,isUnreviewedFallback:false} : original;
  const path = pair?.[preference];
  if (!path) return { ...original, isUnreviewedFallback: Boolean(originalUrl) };
  return { url: ownAssetUrl(path), isPersonalized: true, isUnreviewedFallback: false };
}
