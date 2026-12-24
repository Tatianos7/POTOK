import { exerciseContentMap as existingExerciseContentMap } from './exerciseContentBase';
import type { ExerciseContent as BaseExerciseContent } from './exerciseContentBase';
import { appendExerciseExpansionContent } from './exerciseExpansion/content';
import { applyExerciseMuscleReview } from './exerciseMuscleReview';
import type { BandEquipmentProfile } from './exerciseExpansion/bandEquipment';
import type { WorkoutMetricType } from '../types/workout';

export type ExerciseContent = BaseExerciseContent & {
  equipment?: string;
  reviewed_training_category?: string;
  band_equipment?: BandEquipmentProfile;
  default_metric_type?: WorkoutMetricType;
};

// The generated legacy content stays intact. The approved expansion is an additive layer.
export const exerciseContentMap = applyExerciseMuscleReview(appendExerciseExpansionContent(existingExerciseContentMap));
