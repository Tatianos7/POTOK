import { exerciseContentMap as existingExerciseContentMap } from './exerciseContentBase';
import type { ExerciseContent as BaseExerciseContent } from './exerciseContentBase';
import { appendExerciseExpansionContent } from './exerciseExpansion/content';
import type { WorkoutMetricType } from '../types/workout';

export type ExerciseContent = BaseExerciseContent & {
  equipment?: string;
  default_metric_type?: WorkoutMetricType;
};

// The generated legacy content stays intact. The approved expansion is an additive layer.
export const exerciseContentMap = appendExerciseExpansionContent(existingExerciseContentMap);
