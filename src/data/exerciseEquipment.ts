import type { Exercise } from '../types/workout';
import { exerciseExpansionCandidates } from './exerciseExpansion/candidates';
import { bandEquipmentProfiles } from './exerciseExpansion/bandEquipment';

/** A catalog filter, not a medical/skill eligibility test. Equipment requirements
 * are explicitly reviewed against each card's technique and catalog identity.
 * Each alternative is a complete setup: OR across alternatives, AND within one.
 * "bodyweight" means no special equipment; unknown must never mean bodyweight. */
export const EQUIPMENT_OPTIONS = [
  { id: 'bodyweight', name: 'Свой вес (без инвентаря)' },
  { id: 'dumbbells', name: 'Гантели' },
  { id: 'kettlebell', name: 'Гиря' },
  { id: 'barbell', name: 'Штанга' },
  { id: 'ez_bar', name: 'EZ-гриф' },
  { id: 'mini_loop', name: 'Резинка (короткая петля)' },
  { id: 'long_band', name: 'Резинка (длинная)' },
  { id: 'band_anchor', name: 'Надёжное крепление для резинки' },
  { id: 'fitball', name: 'Фитбол' },
  { id: 'bench', name: 'Горизонтальная скамья' },
  { id: 'incline_bench', name: 'Наклонная скамья (угол вверх)' },
  { id: 'decline_bench', name: 'Скамья с отрицательным наклоном' },
  { id: 'rack', name: 'Стойки для штанги' },
  { id: 'preacher_bench', name: 'Скамья Скотта' },
  { id: 'stable_support', name: 'Устойчивый стул / опора' },
  { id: 'wall', name: 'Стена' },
  { id: 'pullup_bar', name: 'Турник' },
  { id: 'low_bar', name: 'Низкая закреплённая перекладина' },
  { id: 'dip_bars', name: 'Брусья' },
  { id: 'rings', name: 'Гимнастические кольца / подвесные петли' },
  { id: 'unstable_handles', name: 'Неустойчивые рукояти' },
  { id: 'medicine_ball', name: 'Медбол' },
  { id: 'extra_weight', name: 'Дополнительное отягощение' },
  { id: 'cable', name: 'Кроссовер / блочный тренажёр' },
  { id: 'machine', name: 'Силовые тренажёры (по упражнению)' },
  { id: 'smith_machine', name: 'Тренажёр Смита' },
  { id: 'assisted_machine', name: 'Гравитрон' },
  { id: 'captain_chair', name: 'Тренажёр с упором на локти' },
  { id: 't_bar', name: 'Т-гриф / тренажёр для тяги' },
  { id: 'hyperextension_bench', name: 'Скамья для гиперэкстензии' },
  { id: 'ab_wheel', name: 'Ролик для пресса' },
  { id: 'jump_rope', name: 'Скакалка' },
  { id: 'stairs', name: 'Лестница с перилами' },
  { id: 'step_platform', name: 'Степ-платформа' },
  { id: 'treadmill', name: 'Беговая дорожка' },
  { id: 'stationary_bike', name: 'Велотренажёр' },
  { id: 'rowing_machine', name: 'Гребной тренажёр' },
  { id: 'stepper', name: 'Степпер' },
  { id: 'elliptical', name: 'Эллиптический тренажёр' },
  { id: 'bicycle', name: 'Велосипед' },
  { id: 'nordic_poles', name: 'Палки для скандинавской ходьбы' },
  { id: 'ski_equipment', name: 'Лыжи и лыжные палки' },
  { id: 'air_bike', name: 'Велотренажёр AirBike' },
  { id: 'ski_erg', name: 'Лыжный тренажёр SkiErg' },
  { id: 'pool', name: 'Бассейн / безопасная зона плавания' },
  { id: 'unknown', name: 'Инвентарь не указан' },
] as const;
export type EquipmentKey = typeof EQUIPMENT_OPTIONS[number]['id'];
type KnownEquipmentKey = Exclude<EquipmentKey, 'unknown'>;
type EquipmentSet = readonly KnownEquipmentKey[];
export type EquipmentProfile = readonly EquipmentSet[];
const byContent: Record<string, EquipmentProfile> = Object.create(null);

function setup(ids: readonly string[], ...alternatives: EquipmentSet[]) {
  for (const id of ids) {
    if (byContent[id]) throw new Error('Duplicate equipment profile: ' + id);
    byContent[id] = alternatives;
  }
}

// Legacy card catalog. Explicit ID groups, not text-pattern guesses.
setup([
  'diamond_push_ups','pushups_classic','clap_pushups','superman_hold',
  'bodyweight_squat','bodyweight_lunges','glute_bridge','single_leg_glute_bridge','jump_squat',
  'aerobics','outdoor_running','burpee','interval_running','jumping_jacks','sprints','dance_cardio','walking',
  'side_lunge','quadruped_side_leg_raise','quadruped_kickback','crunch','reverse_crunch','lying_leg_raise',
  'bicycle_crunch','plank','side_plank','russian_twist_bodyweight','flutter_kicks','plank_knee_tuck',
  'bridge_for_core_stability','mountain_climber','superman_dynamic','dead_bug','bird_dog','boat_pose_hold',
], ['bodyweight']);
setup([
  'standing_dumbbell_press','dumbbell_military_press','front_dumbbell_raises','dumbbell_lateral_raises',
  'bent-over_dumbbell_flyes','dumbbell_biceps_curl','supinating_dumbbell_curl','hammer_dumbbell_curl',
  'two_hand_dumbbell_overhead_extension','triceps_kickback','single_arm_overhead_dumbbell_extension',
  'double_dumbbell_row','dumbbell_shrug','dumbbell_lunge_variations','goblet_squat','dumbbell_calf_raise',
  'weighted_crunch_behind_head','dumbbell_side_bend',
], ['dumbbells']);
setup([
  'standing_barbell_press','barbell_chin-ups','standing_barbell_biceps_curl','barbell_row','deadlift_classic',
  'romanian_deadlift','barbell_shrug','stiff_leg_deadlift',
], ['barbell']);
setup(['barbell_back_squat','front_squat','barbell_lunge','barbell_overhead_press'], ['barbell','rack']);
setup(['seated_barbell_press'], ['barbell','rack','incline_bench']);
setup(['seated_dumbbell_press'], ['dumbbells','incline_bench']);
setup(['dumbbell_overhead_press'], ['dumbbells','stable_support']);
setup(['military_press_with_a_kettlebell'], ['kettlebell'], ['dumbbells']);
setup(['push_press_with_a_barbell'], ['barbell','rack'], ['dumbbells']);
setup(['ez_bar_biceps_curl'], ['ez_bar']);
setup(['barbell_concentration_curl'], ['barbell','stable_support']);
setup(['concentration_dumbbell_curl'], ['dumbbells','stable_support']);
setup(['incline_dumbbell_curl'], ['dumbbells','incline_bench']);
setup(['lying_french_press'], ['barbell','bench']);
// Technique allows standing; the illustrated implement is a dumbbell.
setup(['overhead_french_press'], ['dumbbells']);
setup(['close_grip_bench_press','barbell_bench_press_flat'], ['barbell','bench','rack']);
setup(['barbell_incline_bench_press'], ['barbell','incline_bench','rack']);
setup(['barbell_decline_bench_press'], ['barbell','decline_bench','rack']);
setup(['dumbbell_bench_press_flat','flat_dumbbell_fly','dumbbell_pullover','dumbbell_pullover_back',
  'one_arm_dumbbell_row'], ['dumbbells','bench']);
setup(['dumbbell_incline_press','incline_dumbbell_fly'], ['dumbbells','incline_bench']);
setup(['dumbbell_decline_press','decline_dumbbell_fly'], ['dumbbells','decline_bench']);
setup(['dumbbell_bulgarian_split_squat'], ['dumbbells','stable_support']);
setup(['single_leg_rdl'], ['bodyweight'], ['dumbbells']);
setup(['kettlebell_swing'], ['kettlebell']);
setup(['weighted_russian_twist'], ['medicine_ball'], ['dumbbells']);
setup(['weighted_leg_raise'], ['extra_weight']);
setup(['weighted_dips'], ['dip_bars','extra_weight']);
setup(['bodyweight_dips'], ['dip_bars']);
setup(['bench_dips','decline_pushups','incline_or_deep_pushups','bulgarian_split_squat_bodyweight'], ['stable_support']);
setup(['ring_pushups'], ['rings'], ['unstable_handles']);
setup(['chin_ups_underhand','chin_up_top_hold','pull_ups_wide_grip','pull_ups_medium_grip',
  'chin_ups_underhand_back','hanging_leg_raise'], ['pullup_bar']);
setup(['australian_pull_ups'], ['low_bar'], ['machine']);
setup(['wall_calf_raise','wall_sit'], ['wall']);
setup(['calf_raise_variations'], ['bodyweight'], ['stable_support']);
setup(['reverse_hyperextension'], ['bench'], ['machine']);
setup(['bench_or_ball_hyperextension'], ['hyperextension_bench'], ['fitball']);
setup(['t_bar_row'], ['t_bar']);
setup([
  'seated_machine_press','machine_chin-ups','isolated_arm_raises_on_a_machine','reverse_butterfly',
  'machine_biceps_curl','dip_machine_press','machine_chest_press_flat','machine_incline_press',
  'machine_decline_press','pec_deck_fly','chest_supported_row','machine_hyperextension','inverted_row_machine',
  'hack_squat','leg_press','lying_leg_curl','seated_leg_extension','machine_leg_kickback','machine_glute_kickback',
  'machine_hip_abduction','machine_hip_adduction','machine_crunch',
], ['machine']);
setup([
  'cable_biceps_curl','overhead_cable_triceps_extension','straight_bar_pushdown',
  'crossover_mid','crossover_high_to_low','crossover_low_to_high','lat_pulldown_wide_grip',
  'lat_pulldown_close_or_underhand','seated_cable_row','upper_block_row_to_chest','single_arm_low_cable_row',
  'rope_row_bent_over','rope_to_knee_rotation','standing_cable_crunch',
], ['cable']);
setup(['run_sprint_bike'], ['bodyweight'], ['treadmill'], ['stationary_bike']);
setup(['treadmill_running'], ['treadmill']);
setup(['incline_fast_walking'], ['bodyweight'], ['treadmill']);
setup(['stationary_bike'], ['stationary_bike']);
setup(['rowing_machine'], ['rowing_machine']);
setup(['swimming'], ['pool']);
setup(['jump_rope_jumps','jump_rope'], ['jump_rope']);
setup(['stepper'], ['stepper']);
setup(['elliptical_trainer'], ['elliptical']);
setup(['stairs_or_stepups'], ['stairs'], ['step_platform']);
setup(['ab_wheel_rollout'], ['ab_wheel']);

// A freeform circuit specifies no single setup; the old plank-with-board
// card's text/illustration disagree about the support. Fail closed instead of
// mislabeling either as suitable for a guessed piece of equipment.
const reviewedUnknownContentIds = new Set(['circuit_training_cardio','plank_with_board']);

// Expansion equipment types are reviewed structured data from the catalog itself.
// Specific exceptions refine generic bench/cardio requirements without guessing names.
const expansionTypes: Readonly<Record<string, EquipmentProfile>> = {
  bodyweight: [['bodyweight']],
  barbell_bench: [['barbell','bench']],
  stability_ball: [['fitball']],
  machine: [['machine']],
  cable: [['cable']],
  dumbbells: [['dumbbells']],
  wall: [['wall']],
  bench: [['stable_support']],
  dumbbells_bench: [['dumbbells','bench']],
  kettlebell: [['kettlebell']],
  smith_machine: [['smith_machine']],
  assisted_machine: [['assisted_machine']],
  ez_bench: [['ez_bar','preacher_bench']],
  captain_chair: [['captain_chair']],
  fixed_bar: [['low_bar']],
  bicycle: [['bicycle']],
  nordic_poles: [['nordic_poles']],
  ski_equipment: [['ski_equipment']],
  stairs: [['stairs']],
  treadmill: [['treadmill']],
  step_platform: [['step_platform']],
  air_bike: [['air_bike']],
  ski_erg: [['ski_erg']],
};
const expansionOverrides: Readonly<Record<string, EquipmentProfile>> = {
  arnold_press: [['dumbbells','stable_support']],
  chest_supported_dumbbell_row: [['dumbbells','incline_bench']],
  // The wrist-curl cards explicitly prescribe the bench/forearm support.
  dumbbell_wrist_curl: [['dumbbells','bench']],
  dumbbell_reverse_wrist_curl: [['dumbbells','bench']],
};
for (const candidate of exerciseExpansionCandidates) {
  const band = bandEquipmentProfiles[candidate.id];
  const requirements: KnownEquipmentKey[] = band ? [
    band.kind,
    ...(band.externalAnchor === 'required' ? ['band_anchor' as const] : []),
    ...(band.additionalSupport ? ['stable_support' as const] : []),
  ] : [];
  const profile = expansionOverrides[candidate.id] ?? (band ? [requirements] : expansionTypes[candidate.equipment]);
  if (profile) setup([candidate.id], ...profile);
}

/** Runtime has explicit separate canonical records that share a generic technique
 * card. These exact reviewed card IDs and display values select the narrower
 * equipment variant. A generic name elsewhere retains the declared alternatives.
 * No substring-based inference, and custom/explicitly unbound rows stay unknown. */
const variantByContent: Readonly<Record<string, Readonly<Record<string, EquipmentProfile>>>> = {
  military_press_with_a_kettlebell: {
    'Армейский жим с гантелью (одной рукой)': [['dumbbells']],
    'Армейский жим с гирей (одной рукой)': [['kettlebell']],
  },
  push_press_with_a_barbell: {
    'Подъёмы на грудь (Push Press) с гантелями': [['dumbbells']],
    'Подъёмы на грудь (Push Press) со штангой': [['barbell','rack']],
  },
  ring_pushups: {
    'Отжимания на кольцах': [['rings']],
  },
};
const variantByCanonicalId: Readonly<Record<string, { contentId: string; profile: EquipmentProfile }>> = {
  'a32965da-8596-4457-ac8e-2da7a056e8bd': { contentId: 'military_press_with_a_kettlebell', profile: [['dumbbells']] },
  '0078e768-1afd-4824-9f99-b4b8f3628982': { contentId: 'military_press_with_a_kettlebell', profile: [['kettlebell']] },
  'c3fc0e3c-6295-4ac1-afec-4845c5cdb0bb': { contentId: 'push_press_with_a_barbell', profile: [['dumbbells']] },
  '4fd1e5c3-0bce-4236-9568-03b094441e78': { contentId: 'push_press_with_a_barbell', profile: [['barbell','rack']] },
  'e86aeb75-ecee-4198-9cd6-9d498b76de2d': { contentId: 'ring_pushups', profile: [['rings']] },
};
export const reviewedEquipmentContentIds: ReadonlySet<string> = new Set([...Object.keys(byContent), ...reviewedUnknownContentIds]);

export function getExerciseEquipmentProfile(exercise: Exercise): EquipmentProfile | undefined {
  if (exercise.is_custom || exercise.created_by_user_id) return undefined;
  // A migrated explicit null means not reviewed. Legacy exact ID lookup is
  // permissible, but deliberately never looks up equipment by the name.
  const contentId = exercise.catalog_content_id === undefined
    ? exercise.canonical_exercise_id ?? exercise.id
    : exercise.catalog_content_id;
  if (!contentId) return undefined;
  const canonicalId = exercise.canonical_exercise_id ?? exercise.id;
  const exactVariant = Object.prototype.hasOwnProperty.call(variantByCanonicalId, canonicalId) ? variantByCanonicalId[canonicalId] : undefined;
  if (exactVariant?.contentId === contentId) return exactVariant.profile;
  const variants = Object.prototype.hasOwnProperty.call(variantByContent, contentId) ? variantByContent[contentId] : undefined;
  return (variants && Object.prototype.hasOwnProperty.call(variants, exercise.name) ? variants[exercise.name] : undefined)
    ?? byContent[contentId];
}

function availableSetup(selected: ReadonlySet<EquipmentKey>): Set<EquipmentKey> {
  const available = new Set(selected);
  // A flat bench is also a stable support. This does not imply a chair can
  // support a barbell bench press, or that a high pull-up bar is a low bar.
  if (selected.has('bench')) available.add('stable_support');
  return available;
}

export function matchesExerciseEquipment(exercise: Exercise, selected: ReadonlySet<EquipmentKey>): boolean {
  if (selected.size === 0) return true;
  const profile = getExerciseEquipmentProfile(exercise);
  if (!profile) return selected.has('unknown');
  const available = availableSetup(selected);
  return profile.some((requirements) => requirements.every((id) => available.has(id)));
}

export function deriveAvailableEquipment(exercises: readonly Exercise[], includeArchived = false) {
  const options = new Set<EquipmentKey>();
  for (const exercise of exercises) {
    if (!includeArchived && exercise.archived_at) continue;
    const profile = getExerciseEquipmentProfile(exercise);
    if (!profile) options.add('unknown');
    else for (const requirement of profile) for (const id of requirement) options.add(id);
  }
  return EQUIPMENT_OPTIONS.filter((option) => options.has(option.id));
}

export function getExerciseEquipmentLabel(exercise: Exercise): string {
  const profile = getExerciseEquipmentProfile(exercise);
  if (!profile) return 'Инвентарь не указан';
  const labels = new Map<string,string>(EQUIPMENT_OPTIONS.map(({id,name}) => [id,name]));
  return profile.map(requirements => requirements.map(id => labels.get(id) ?? id).join(' + ')).join(' или ');
}
