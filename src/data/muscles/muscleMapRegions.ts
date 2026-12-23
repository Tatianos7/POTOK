import type { MuscleKey, MuscleMapRegionMap } from './types';

export const muscleMapRegions: Record<MuscleKey, MuscleMapRegionMap> = {
  front_neck: { front: ['front_neck'] },
  front_delts: { front: ['front_delts'] },
  middle_delts: { front: ['side_delts'] },
  side_delts: { front: ['side_delts'] },
  rear_delts: { back: ['rear_delts'] },
  chest: { front: ['chest'] },
  upper_chest: { front: ['upper_chest'] },
  biceps: { front: ['biceps'] },
  triceps: { back: ['triceps'] },
  forearms: { front: ['forearms'] },
  forearms_back: { back: ['forearms_back'] },
  abs: { front: ['abs'] },
  obliques: { front: ['obliques_front'] },
  hip_flexors: { front: ['hip_flexors'] },
  core: { front: ['core_front'] },
  core_muscles: { front: ['core_front'] },
  quads: { front: ['quads'] },
  hamstrings: { back: ['hamstrings'] },
  glutes: { back: ['glutes'] },
  adductors: { front: ['adductors'] },
  abductors: { back: ['abductors'] },
  calves_front: { front: ['calves_front'] },
  calves: { back: ['calves'] },
  tibialis_anterior: { front: ['tibialis_anterior'] },
  lats: { back: ['lats'] },
  teres_major: { back: ['teres_major'] },
  trapezoid: { back: ['traps_upper', 'traps_middle', 'trapezoid'] },
  traps: { back: ['traps_upper', 'traps_middle', 'trapezoid'] },
  trapezius: { back: ['traps_upper', 'traps_middle', 'trapezoid'] },
  traps_upper: { back: ['traps_upper'] },
  upper_traps: { back: ['traps_upper'] },
  traps_middle: { back: ['traps_middle'] },
  middle_traps: { back: ['traps_middle'] },
  lower_traps: { back: ['trapezoid'] },
  erectors: { back: ['erectors'] },
  lower_back: { back: ['lower_back'] },
  serratus: { front: ['serratus'] },
  supraspinatus: { back: ['supraspinatus'] },
  rhomboids: { back: ['rhomboids'] },
  cardio: {},
  // Reuse the existing schematic silhouette: the lateral hip region depicts
  // only the exposed portion of gluteus medius. Never paint a deep muscle
  // over a different, superficial muscle.
  gluteus_maximus: { back: ['glutes'] },
  gluteus_medius: { back: ['abductors'] },
  gluteus_minimus: {},
  gastrocnemius: { back: ['calves'] },
  soleus: {},
  brachialis: {},
  transversus_abdominis: {},
  rotator_cuff: {},
};

export const FRONT_MUSCLE_KEYS = Object.keys(muscleMapRegions).filter((key) => {
  return Boolean(muscleMapRegions[key as MuscleKey].front?.length);
}) as MuscleKey[];

export const BACK_MUSCLE_KEYS = Object.keys(muscleMapRegions).filter((key) => {
  return Boolean(muscleMapRegions[key as MuscleKey].back?.length);
}) as MuscleKey[];

/**
 * A surface-only schematic cannot isolate the deeper structures below.
 * Anatomy references:
 * https://openstax.org/books/anatomy-and-physiology-2e/pages/11-4-axial-muscles-of-the-abdominal-wall-and-thorax
 * https://openstax.org/books/anatomy-and-physiology-2e/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs
 * https://openstax.org/books/anatomy-and-physiology-2e/pages/11-6-appendicular-muscles-of-the-pelvic-girdle-and-lower-limbs
 * Only anatomical facts are used; artwork remains the original POTOK schematic.
 */
const DEEP_MUSCLE_KEYS = new Set<MuscleKey>([
  'gluteus_minimus', 'soleus', 'brachialis', 'transversus_abdominis', 'rotator_cuff',
]);

export function isDeepMuscleKey(key: MuscleKey): boolean {
  return DEEP_MUSCLE_KEYS.has(key);
}

export function hasMuscleMapPresentation(key: MuscleKey): boolean {
  return isDeepMuscleKey(key) || Boolean(
    muscleMapRegions[key].front?.length || muscleMapRegions[key].back?.length,
  );
}
