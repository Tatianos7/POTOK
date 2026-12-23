import { exerciseExpansionCandidates } from './candidates';
import { bandEquipmentProfiles, getBandEquipmentLabel } from './bandEquipment';
import type { ExerciseContent } from '../exerciseContent';

// The candidate package is append-only. Exact server catalog_content_id binds the card.
const categorySlug: Record<string, string> = { Ноги: 'legs', Пресс: 'abs', Плечи: 'shoulders', Спина: 'back', Руки: 'arms', Грудь: 'chest', Кардио: 'cardio' };
const expansionEquipmentLabels: Record<string, string> = {
  bodyweight: 'Без оборудования', resistance_band: 'Фитнес-резинка',
  cable: 'Кроссовер', machine: 'Тренажёр', barbell_bench: 'Штанга и скамья',
  stability_ball: 'Фитбол', dumbbells: 'Гантели',
  wall: 'Стена', bench: 'Устойчивая скамья или опора', dumbbells_bench: 'Гантели и скамья',
  kettlebell: 'Гиря', smith_machine: 'Тренажёр Смита', assisted_machine: 'Гравитрон',
  ez_bench: 'EZ-гриф и скамья Скотта', captain_chair: 'Тренажёр с упором на локти', fixed_bar: 'Надёжно закреплённая перекладина',
};
// Equipment labels for cardio cards are separate from safety/route prerequisites.
const cardioEquipmentLabels: Record<string, string> = {
  bicycle: 'Велосипед, шлем', nordic_poles: 'Палки для скандинавской ходьбы',
  ski_equipment: 'Беговые лыжи, ботинки и палки', stairs: 'Устойчивая лестница с перилами',
  treadmill: 'Беговая дорожка', step_platform: 'Степ-платформа',
  air_bike: 'Велотренажёр с подвижными рукоятями', ski_erg: 'Лыжный тренажёр',
};
Object.assign(expansionEquipmentLabels, cardioEquipmentLabels);
const expansionContentMap: Record<string, ExerciseContent> = Object.fromEntries(
  exerciseExpansionCandidates.map((candidate) => [candidate.id, {
    exercise_id: candidate.id, exercise_name: candidate.name, aliases: [...candidate.aliases],
    category: categorySlug[candidate.category] ?? candidate.category,
    technique_image_url: candidate.techniqueImageUrl,
    primary_muscles: [...candidate.primaryMuscles], secondary_muscles: [...candidate.secondaryMuscles],
    equipment: bandEquipmentProfiles[candidate.id] ? getBandEquipmentLabel(bandEquipmentProfiles[candidate.id]) : expansionEquipmentLabels[candidate.equipment],
    ...(bandEquipmentProfiles[candidate.id] ? { band_equipment: bandEquipmentProfiles[candidate.id] } : {}),
    default_metric_type: candidate.metricType,
    start_position: candidate.startPosition, execution: candidate.execution,
    mistakes: [...candidate.mistakes], breathing: candidate.breathing, safety: candidate.safety,
  }]),
);
export function appendExerciseExpansionContent(existing: Record<string, ExerciseContent>): Record<string, ExerciseContent> {
  return { ...existing, ...Object.fromEntries(Object.entries(expansionContentMap).filter(([key]) => !(key in existing))) };
}
