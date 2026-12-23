import reviewedOriginals from './exerciseIllustrationReviewedOriginals.json';
import reviewedVariants from './exerciseIllustrationReviewedVariants.json';

// Reviewed illustrations are static project assets, never personal user media.
// Absence is explicit: don't derive a path or pretend an unreviewed asset exists.
export type ExerciseIllustrationSex = 'female' | 'male';
export type ExerciseIllustrationPair = Readonly<Partial<Record<ExerciseIllustrationSex, string>>>;
const content: Record<string, ExerciseIllustrationPair> = Object.fromEntries(
  reviewedOriginals.map(({contentId, techniqueImageUrl}) => [contentId,{male:techniqueImageUrl}]),
);
const rows: Record<string, ExerciseIllustrationPair> = {};
for (const variant of reviewedVariants) {
  const target = variant.identity === 'row' ? rows : content;
  const sex = variant.sex as ExerciseIllustrationSex;
  target[variant.id] = {...target[variant.id], [sex]:variant.path};
}
export const exerciseIllustrationVariants: Readonly<Record<string, ExerciseIllustrationPair>> = content;
// UUID-specific variations supersede shared content IDs when equipment differs.
export const exerciseIllustrationRowVariants: Readonly<Record<string, ExerciseIllustrationPair>> = rows;
