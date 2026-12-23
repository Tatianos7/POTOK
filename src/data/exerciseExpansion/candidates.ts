import type { WorkoutMetricType } from '../../types/workout';

export interface ExerciseExpansionCandidate {
  id: string;
  name: string;
  category: string;
  aliases: string[];
  primaryMuscles: string[];
  secondaryMuscles: string[];
  equipment: string;
  movementPattern: string;
  metricType: WorkoutMetricType;
  techniqueImageUrl: string;
  startPosition: string;
  execution: string;
  mistakes: string[];
  breathing: string;
  safety: string;
  sourceUrls: string[];
}

const ace = 'https://www.acefitness.org/resources/everyone/exercise-library/';
const home = 'bodyweight';
const band = 'resistance_band';
const cable = 'cable';
const directions = (category: string) => ({
  'Ноги': 'legs', 'Пресс': 'abs', 'Плечи': 'shoulders', 'Спина': 'back', 'Руки': 'arms', 'Грудь': 'chest',
} as Record<string, string>)[category] ?? 'legs';

function card(
  id: string, name: string, category: string, aliases: string[],
  primaryMuscles: string[], secondaryMuscles: string[],
  equipment: string, movementPattern: string, metricType: WorkoutMetricType,
  startPosition: string, execution: string, mistakes: string[],
  breathing: string, safety: string, sourceUrls: string[],
): ExerciseExpansionCandidate {
  return { id, name, category, aliases, primaryMuscles, secondaryMuscles, equipment,
    movementPattern, metricType, techniqueImageUrl: '/exercises/' + directions(category) + '/' + id + '.png',
    startPosition, execution, mistakes, breathing, safety, sourceUrls };
}

const stop = 'Работайте в комфортной амплитуде. При боли прекратите упражнение.';
const exhale = 'Выдох при усилии, вдох при возвращении.';

export const exerciseExpansionCandidates: ExerciseExpansionCandidate[] = [
  card('barbell_hip_thrust', 'Ягодичный мост со штангой на скамье', 'Ноги',
    ['Хип-траст со штангой', 'Barbell hip thrust'],
    ['gluteus_maximus'], ['hamstrings', 'quads', 'gluteus_medius'], 'barbell_bench', 'hinge', 'weight',
    'Лопатки опираются на устойчивую скамью, стопы на полу. Штанга с мягкой накладкой лежит в складке таза; удерживайте её руками.',
    'Поднимите таз, выпрямляя тазобедренные суставы. Вверху корпус и бёдра образуют почти одну линию. Плавно опустите таз.',
    ['Прогиб в пояснице вместо разгибания бедра', 'Стопы скользят', 'Рывок штангой'], exhale,
    'Зафиксируйте скамью и диски, подберите посильный вес. ' + stop,
    ['https://www.acefitness.org/continuing-education/certified/november-2019/7403/understanding-the-barbell-hip-thrust/']),
  card('side_lying_clamshell', 'Ракушка лёжа на боку', 'Ноги', ['Клэмшелл', 'Clamshell'],
    ['gluteus_medius'], ['gluteus_maximus'], home, 'hip_rotation', 'bodyweight',
    'Лягте на бок, согните ноги, держите стопы вместе; таз и плечи расположены друг над другом.',
    'Поднимите верхнее колено, не разъединяя стоп и не разворачивая таз. Медленно сведите колени.',
    ['Откат таза назад', 'Отрыв стоп', 'Рывок'], exhale, stop,
    ['https://www.acefitness.org/resources/pros/expert-articles/6936/6-glute-medius-exercises-for-strength-amp-stability/']),
  card('side_lying_hip_abduction', 'Отведение прямой ноги лёжа на боку', 'Ноги', ['Подъём ноги лёжа на боку', 'Side lying hip abduction'],
    ['gluteus_medius', 'gluteus_minimus'], ['core'], home, 'hip_abduction', 'bodyweight',
    'Лягте на бок, ноги вытянуты, таз не заваливается вперёд или назад.',
    'Поднимите верхнюю прямую ногу в сторону, носок направлен вперёд. Опустите контролируемо.',
    ['Поворот таза', 'Разворот носка к потолку', 'Подъём рывком'], exhale, stop, [ace + '38/side-lying-hip-abduction/']),
  card('side_lying_hip_adduction', 'Приведение нижней ноги лёжа на боку', 'Ноги', ['Подъём нижней ноги лёжа на боку', 'Side lying hip adduction'],
    ['adductors'], ['core'], home, 'hip_adduction', 'bodyweight',
    'Лягте на бок. Поставьте стопу верхней согнутой ноги на пол перед нижней. Нижняя нога прямая.',
    'Ненадолго поднимите нижнюю ногу на удобную высоту и плавно опустите, удерживая таз неподвижным.',
    ['Разворот корпуса', 'Подъём с рывком', 'Сгибание нижнего колена'], exhale, stop, [ace + '39/side-lying-hip-adduction/']),
  card('standing_band_hip_abduction', 'Отведение ноги стоя с фитнес-резинкой', 'Ноги', ['Отведение бедра с резинкой стоя', 'Standing band hip abduction'],
    ['gluteus_medius', 'gluteus_minimus'], ['core'], band, 'hip_abduction', 'bodyweight',
    'Закрепите эластичную петлю вокруг голеней. Стойте прямо, при необходимости держитесь за устойчивую опору.',
    'Отведите одну почти прямую ногу в сторону, не смещая корпус. Верните её, сохраняя контроль над лентой.',
    ['Наклон корпуса', 'Разворот стопы наружу', 'Резкий возврат ноги'], exhale,
    'Проверьте целостность резинки. ' + stop, [ace + '155/standing-hip-abduction/', 'https://www.acefitness.org/getfit/rubrbndwkout.pdf']),
  card('stability_ball_hamstring_curl', 'Сгибание ног на фитболе', 'Ноги', ['Подтягивание фитбола пятками', 'Stability ball hamstring curl'],
    ['hamstrings'], ['gluteus_maximus', 'core'], 'stability_ball', 'knee_flexion', 'bodyweight',
    'Лягте на спину, пятки на мяче, руки на полу. Поднимите таз, сохраняя устойчивость.',
    'Сгибая колени, подтяните мяч к себе пятками. Затем медленно откатите мяч, сохраняя поднятый таз.',
    ['Провисание таза', 'Рывки', 'Переразгибание поясницы'], exhale,
    'Используйте нескользящий коврик и подходящий по размеру фитбол. ' + stop, [ace + '59/stability-ball-hamstring-curl/']),
  card('seated_machine_leg_curl', 'Сгибание ног сидя в тренажёре', 'Ноги', ['Сидячий сгибатель ног', 'Seated leg curl'],
    ['hamstrings'], ['gastrocnemius'], 'machine', 'knee_flexion', 'weight',
    'Настройте спинку и упоры по инструкции тренажёра, совместите ось колена с осью рычага.',
    'Сгибайте колени, отводя валик вниз и назад. Не смещайте таз; плавно вернитесь к исходному положению.',
    ['Неправильная ось тренажёра', 'Отрыв таза', 'Удары грузом'], exhale, stop,
    ['https://www.technogym.com/en-GB/product/artis-leg-curl_MK90EH.html','https://www.acefitness.org/continuing-education/certified/special-research-issue/7228/what-is-the-best-exercise-for-the-hamstrings/']),
  card('standing_band_hamstring_curl', 'Сгибание ноги стоя с резинкой', 'Ноги', ['Сгибание колена с резинкой стоя', 'Standing band hamstring curl'],
    ['hamstrings'], ['gastrocnemius', 'gluteus_medius'], band, 'knee_flexion', 'bodyweight',
    'Встаньте у устойчивой опоры, эластичная петля вокруг голеней, вес на опорной ноге.',
    'Согните рабочее колено, направляя пятку назад. Бедро остаётся неподвижным. Плавно выпрямите ногу.',
    ['Увод бедра вперёд', 'Рывок резинки', 'Потеря опоры'], exhale, 'Проверьте резинку. ' + stop,
    ['https://www.acefitness.org/getfit/rubrbndwkout.pdf','https://www.acefitness.org/resources/pros/expert-articles/9015/the-hamstrings-blueprint-evidence-based-exercises-for-better-function/']),
  card('seated_machine_calf_raise', 'Подъём на носки сидя в тренажёре с упором на бёдра', 'Ноги',
    ['Камбаловидная в тренажёре сидя', 'Seated machine calf raise'],
    ['soleus'], ['gastrocnemius'], 'machine', 'ankle_plantarflexion', 'weight',
    'Сядьте, расположите переднюю часть стоп на платформе, настройте упор на бёдрах и колени примерно под прямым углом.',
    'Поднимите пятки, сохраняя опору на переднюю часть стоп. Медленно опустите пятки в комфортной амплитуде.',
    ['Подпрыгивание на валике', 'Смещение стоп с платформы', 'Переразгибание голеностопа'], exhale,
    'Следуйте инструкции тренажёра и проверьте фиксацию упоров перед началом и после завершения. ' + stop,
    ['https://www.technogym.com/en-US/product/pure-strength-seated-calf_MG46.html', 'https://pubmed.ncbi.nlm.nih.gov/38156065/']),
  card('standing_pallof_press', 'Жим Палофа стоя в кроссовере', 'Пресс', ['Антиротационный жим Палофа', 'Pallof press'],
    ['obliques', 'transversus_abdominis'], ['gluteus_medius', 'abs'], cable, 'anti_rotation', 'weight',
    'Стойте боком к блоку на уровне груди, рукоять у груди обеими руками, стопы устойчивы.',
    'Выпрямите руки перед собой, сопротивляясь повороту к блоку. Верните рукоять к груди. Выполните на обе стороны.',
    ['Поворот корпуса', 'Плечи поднимаются к ушам', 'Слишком большой вес'], exhale, stop, [ace + '332/standing-anti-rotation-press/']),
  card('supine_single_leg_abdominal_press', 'Изометрический упор ладонью в колено лёжа', 'Пресс', ['Упор ладонью в колено на пресс', 'Single-leg abdominal press'],
    ['transversus_abdominis', 'abs'], ['obliques'], home, 'anti_extension', 'time',
    'Лягте на спину, обе ноги согнуты. Поднимите одну ногу и положите ладонь той же стороны на колено.',
    'Слегка давите ладонью на колено, а коленом на ладонь, не двигая ни рукой, ни ногой. Удерживайте с ровным дыханием, затем расслабьтесь.',
    ['Задержка дыхания', 'Подъём головы', 'Прогиб поясницы'], 'Дышите спокойно всё время удержания.', stop,
    ['https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/core-strength/art-20546851']),
  card('cable_rotator_cuff_external_rotation', 'Наружная ротация плеча в кроссовере', 'Плечи', ['Внешнее вращение плеча с нижним блоком', 'Rotator cuff external rotation'],
    ['rotator_cuff'], ['rear_delts'], cable, 'shoulder_external_rotation', 'weight',
    'Встаньте боком к блоку на уровне локтя. Возьмите рукоять дальней рукой, локоть согнут и прижат к боку.',
    'Медленно поверните предплечье наружу, сохраняя локоть у корпуса. Верните руку к животу.',
    ['Локоть отрывается от корпуса', 'Корпус разворачивается', 'Рывок'], exhale,
    'Начните с лёгкого сопротивления и небольшого безболезненного диапазона. ' + stop, [ace + '352/rotator-cuff-external-rotation/']),
  card('standing_band_pull_apart', 'Разведение резинки перед грудью', 'Плечи', ['Растягивание резинки перед собой', 'Band pull apart'],
    ['rear_delts', 'rhomboids', 'traps_middle'], ['rotator_cuff'], band, 'pull', 'bodyweight',
    'Возьмите ленту обеими руками перед грудью, локти мягкие, плечи опущены.',
    'Разведите руки в стороны, натягивая резинку. Сделайте короткую паузу, затем медленно верните руки вперёд.',
    ['Подъём плеч', 'Прогиб корпуса', 'Резкий отпуск ленты'], exhale, 'Осмотрите ленту перед тренировкой. ' + stop,
    ['https://www.acefitness.org/resources/everyone/blog/5606/10-minute-shoulder-workout/']),
  card('standing_cable_high_row', 'Горизонтальная тяга каната к плечам стоя', 'Спина', ['Высокая тяга каната стоя', 'Standing cable high row'],
    ['traps_middle', 'rhomboids', 'rear_delts'], ['biceps', 'rotator_cuff'], cable, 'pull', 'weight',
    'Встаньте лицом к блоку на высоте плеч. Возьмите концы каната и выпрямите руки вперёд.',
    'Потяните локти назад, приближая кисти к плечам. Не отклоняйте корпус. Плавно выпрямите руки.',
    ['Прогиб поясницы', 'Подъём плеч', 'Рывок корпусом'], exhale, stop, [ace + '336/high-row/']),
  card('dumbbell_reverse_curl', 'Подъём гантелей обратным хватом', 'Руки', ['Сгибание рук пронированным хватом', 'Reverse dumbbell curl'],
    ['brachialis', 'forearms'], ['biceps'], 'dumbbells', 'elbow_flexion', 'weight',
    'Встаньте прямо, держите гантели у бёдер ладонями назад.',
    'Не двигая плечами, согните локти, сохраняя кисти нейтральными и ладони направленными вниз. Плавно опустите вес.',
    ['Раскачивание корпуса', 'Излом кистей', 'Выведение локтей вперёд'], exhale, stop,
    ['https://www.acefitness.org/resources/everyone/blog/5605/10-minute-biceps-workout/']),
  card('bent_knee_pushup', 'Отжимания от пола с колен', 'Грудь', ['Отжимания на коленях', 'Bent knee push-up'],
    ['chest', 'triceps'], ['front_delts', 'core'], home, 'push', 'bodyweight',
    'Упритесь ладонями в пол чуть шире плеч, колени на коврике; корпус и бёдра образуют одну линию.',
    'Сгибайте руки, опуская грудную клетку к полу. Затем выпрямите руки, сохраняя положение тела.',
    ['Провисание поясницы', 'Смещение таза назад', 'Резкое распрямление локтей'], 'Вдох при опускании, выдох при подъёме.', stop, [ace + '13/bent-knee-push-up/']),
];
