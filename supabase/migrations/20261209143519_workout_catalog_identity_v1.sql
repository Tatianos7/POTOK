-- Restore one stable identity per standard exercise, without updating or deleting any
-- workout, plan, snapshot, exercise link or legacy exercise row ID.
-- Content is independent: two variants may use the same reference card but are not the same exercise.
set local lock_timeout = '5s';
lock table public.exercises in share row exclusive mode;

alter table public.exercises
  add column if not exists canonical_exercise_id uuid references public.exercises(id) on delete restrict,
  add column if not exists catalog_content_id text;

alter table public.exercises add constraint exercises_custom_catalog_fields_check
  check (not is_custom or (
    catalog_content_id is null
    and (canonical_exercise_id is null or canonical_exercise_id = id)
  ));

-- Exact/cosmetic spelling plus separately verified wording variants. In particular,
-- do not trim parentheses, drop equipment or collapse different categories.
create function public.workout_catalog_key_v1(p_name text)
returns text
language sql
immutable strict parallel safe
set search_path = ''
as $$
  select case k
    when 'бабочка (pec deck)' then 'бабочка (машина для сведения рук — pec deck)'
    when 'жим в тренажере лежа' then 'жим в тренажере лежа (грудной тренажер)'
    when 'жим гантелей лежа' then 'жим гантелей лежа (горизонтально)'
    when 'жим штанги под углом вверх' then 'жим штанги под углом вверх (наклонная скамья, 30–45°)'
    when 'жим штанги под углом вниз' then 'жим штанги под углом вниз (скамья с отрицательным наклоном)'
    when 'кабельные скручивания' then 'кабельные скручивания (стоя, трос сверху)'
    when 'кроссовер (сведение рук на высоте груди)' then 'кроссовер (сведение рук в кроссовере на высоте груди)'
    when 'кроссовер — сведение рук сверху вниз' then 'кроссовер — сведение рук сверху вниз (нижний кроссовер)'
    when 'кроссовер—сведение снизу вверх' then 'кроссовер — сведение снизу вверх'
    when 'обратные скручивания' then 'обратные скручивания (подъем таза лежа)'
    when 'отведение ног назад в тренажере' then 'тяга ног назад в тренажере'
    when 'отжимания от пола' then 'отжимания от пола (классические)'
    when 'отжимания с хлопком' then 'отжимания с хлопком (плиометрические)'
    when 'планка на ролике (с колен или стоя)' then 'планка на ролике'
    when 'подъем ног в висе' then 'подъем ног в висе на турнике'
    when 'подъем ног с утяжелителем' then 'подъем ног с утяжелителем между стоп'
    when 'пулловер с гантелью лежа' then 'пулловер с гантелью лежа (через голову)'
    when 'разведение гантелей лежа' then 'разведение гантелей лежа (бабочка с гантелями)'
    when 'русские скручивания с весом' then 'русские скручивания с медболом или гантелью'
    when 'скручивания в тренажере' then 'скручивания в тренажере на пресс'
    when 'тяга каната к колену в кроссовере' then 'тяга каната к колену в кроссовере (стоя в повороте)'
    else k
  end
  from (select trim(regexp_replace(translate(lower(p_name), 'ё«»"', 'е'), '[[:space:]]+', ' ', 'g')) as k) normalized;
$$;

-- Audited live catalogue names, reviewed against the bundled reference cards.
-- NULL explicitly disables guesswork where the source card is unclear.
with bindings(category, name, content_id) as (values
  ('Грудь', 'Бабочка (Pec Deck)', 'pec_deck_fly'),
  ('Грудь', 'Бабочка (машина для сведения рук — Pec Deck)', 'pec_deck_fly'),
  ('Грудь', 'Жим в тренажёре лёжа', 'machine_chest_press_flat'),
  ('Грудь', 'Жим в тренажёре лёжа (грудной тренажёр)', 'machine_chest_press_flat'),
  ('Грудь', 'Жим в тренажёре под углом вверх', 'machine_incline_press'),
  ('Грудь', 'Жим в тренажёре под углом вниз', 'machine_decline_press'),
  ('Грудь', 'Жим гантелей лёжа', 'dumbbell_bench_press_flat'),
  ('Грудь', 'Жим гантелей лёжа (горизонтально)', 'dumbbell_bench_press_flat'),
  ('Грудь', 'Жим гантелей под углом вверх', 'dumbbell_incline_press'),
  ('Грудь', 'Жим гантелей под углом вниз', 'dumbbell_decline_press'),
  ('Грудь', 'Жим штанги лёжа (горизонтальная скамья)', 'barbell_bench_press_flat'),
  ('Грудь', 'Жим штанги лёжа узким хватом', 'close_grip_bench_press'),
  ('Грудь', 'Жим штанги под углом вверх', 'barbell_incline_bench_press'),
  ('Грудь', 'Жим штанги под углом вверх (наклонная скамья, 30–45°)', 'barbell_incline_bench_press'),
  ('Грудь', 'Жим штанги под углом вниз', 'barbell_decline_bench_press'),
  ('Грудь', 'Жим штанги под углом вниз (скамья с отрицательным наклоном)', 'barbell_decline_bench_press'),
  ('Грудь', 'Кроссовер — сведение рук сверху вниз', 'crossover_high_to_low'),
  ('Грудь', 'Кроссовер — сведение рук сверху вниз («нижний кроссовер»)', 'crossover_high_to_low'),
  ('Грудь', 'Кроссовер — сведение снизу вверх', 'crossover_low_to_high'),
  ('Грудь', 'Кроссовер (сведение рук в кроссовере на высоте груди)', 'crossover_mid'),
  ('Грудь', 'Кроссовер (сведение рук на высоте груди)', 'crossover_mid'),
  ('Грудь', 'Кроссовер—сведение снизу вверх', 'crossover_low_to_high'),
  ('Грудь', 'Отжимания на кольцах', 'ring_pushups'),
  ('Грудь', 'Отжимания на кольцах или нестабильной поверхности', 'ring_pushups'),
  ('Грудь', 'Отжимания от пола', 'pushups_classic'),
  ('Грудь', 'Отжимания от пола (классические)', 'pushups_classic'),
  ('Грудь', 'Отжимания с ногами на возвышении', 'decline_pushups'),
  ('Грудь', 'Отжимания с хлопком', 'clap_pushups'),
  ('Грудь', 'Отжимания с хлопком (плиометрические)', 'clap_pushups'),
  ('Грудь', 'Пулловер с гантелью лёжа', 'dumbbell_pullover'),
  ('Грудь', 'Пулловер с гантелью лёжа (через голову)', 'dumbbell_pullover'),
  ('Грудь', 'Разведение гантелей лёжа', 'flat_dumbbell_fly'),
  ('Грудь', 'Разведение гантелей лёжа («бабочка с гантелями»)', 'flat_dumbbell_fly'),
  ('Грудь', 'Разведение гантелей на наклонной скамье вверх', 'incline_dumbbell_fly'),
  ('Грудь', 'Разведение гантелей на наклонной скамье вниз', 'decline_dumbbell_fly'),
  ('Кардио', 'Аэробика', 'aerobics'),
  ('Кардио', 'Бег на дорожке', 'treadmill_running'),
  ('Кардио', 'Бег на улице', 'outdoor_running'),
  ('Кардио', 'Берпи', 'burpee'),
  ('Кардио', 'Быстрая ходьба в гору', 'incline_fast_walking'),
  ('Кардио', 'Велотренажёр', 'stationary_bike'),
  ('Кардио', 'Гребной тренажёр', 'rowing_machine'),
  ('Кардио', 'Интервальный бег', 'interval_running'),
  ('Кардио', 'Круговая тренировка', 'circuit_training_cardio'),
  ('Кардио', 'Плавание', 'swimming'),
  ('Кардио', 'Прыжки на месте', null),
  ('Кардио', 'Прыжки со скакалкой', 'jump_rope_jumps'),
  ('Кардио', 'Скакалка', 'jump_rope'),
  ('Кардио', 'Спринты', 'sprints'),
  ('Кардио', 'Степпер', 'stepper'),
  ('Кардио', 'Танцевальное кардио', 'dance_cardio'),
  ('Кардио', 'Ходьба', 'walking'),
  ('Кардио', 'Эллипсоид', 'elliptical_trainer'),
  ('Ноги', 'Боковые выпады', 'side_lunge'),
  ('Ноги', 'Болгарские сплит-приседания', null),
  ('Ноги', 'Болгарские сплит-приседания с гантелями', 'dumbbell_bulgarian_split_squat'),
  ('Ноги', 'Выпады с гантелями', 'dumbbell_lunge_variations'),
  ('Ноги', 'Выпады со штангой', 'barbell_lunge'),
  ('Ноги', 'Гакк-присед', null),
  ('Ноги', 'Жим ногами', 'leg_press'),
  ('Ноги', 'Махи гирей', 'kettlebell_swing'),
  ('Ноги', 'Махи ногой в сторону на четвереньках', 'quadruped_side_leg_raise'),
  ('Ноги', 'Махи ногой назад на четвереньках', 'quadruped_kickback'),
  ('Ноги', 'Мостик с одной ногой', 'single_leg_glute_bridge'),
  ('Ноги', 'Отведение ног в стороны в тренажёре', 'machine_hip_abduction'),
  ('Ноги', 'Отведение ног назад в тренажёре', 'machine_leg_kickback'),
  ('Ноги', 'Подъёмы на носки с гантелями', 'dumbbell_calf_raise'),
  ('Ноги', 'Подъёмы на носки сидя или стоя', 'calf_raise_variations'),
  ('Ноги', 'Подъёмы на носки у стены', 'wall_calf_raise'),
  ('Ноги', 'Приведение ног в тренажёре', 'machine_hip_adduction'),
  ('Ноги', 'Приседания классические', 'bodyweight_squat'),
  ('Ноги', 'Приседания с гантелью у груди', 'goblet_squat'),
  ('Ноги', 'Приседания со штангой на плечах', 'barbell_back_squat'),
  ('Ноги', 'Приседания со штангой спереди', 'front_squat'),
  ('Ноги', 'Прыжки в приседе', 'jump_squat'),
  ('Ноги', 'Разгибание ног сидя', 'seated_leg_extension'),
  ('Ноги', 'Сгибание ног лёжа', 'lying_leg_curl'),
  ('Ноги', 'Становая тяга на одной ноге', null),
  ('Ноги', 'Становая тяга на прямых ногах', 'stiff_leg_deadlift'),
  ('Ноги', 'Степ-апы', null),
  ('Ноги', 'Стульчик у стены', 'wall_sit'),
  ('Ноги', 'Тяга ног назад в тренажёре', 'machine_leg_kickback'),
  ('Ноги', 'Ягодичный мост', 'glute_bridge'),
  ('Плечи', 'Армейский жим с гантелью (одной рукой)', 'military_press_with_a_kettlebell'),
  ('Плечи', 'Армейский жим с гантелями', 'dumbbell_military_press'),
  ('Плечи', 'Армейский жим с гирей (одной рукой)', 'military_press_with_a_kettlebell'),
  ('Плечи', 'Жим в тренажёре сидя (плечевой жим)', 'seated_machine_press'),
  ('Плечи', 'Жим гантелей за голову', 'dumbbell_overhead_press'),
  ('Плечи', 'Жим гантелей сидя', 'seated_dumbbell_press'),
  ('Плечи', 'Жим гантелей стоя', 'standing_dumbbell_press'),
  ('Плечи', 'Жим штанги за голову', 'barbell_overhead_press'),
  ('Плечи', 'Жим штанги сидя', 'seated_barbell_press'),
  ('Плечи', 'Жим штанги стоя', 'standing_barbell_press'),
  ('Плечи', 'Изолированный подъём рук в тренажёре (махи в стороны)', 'isolated_arm_raises_on_a_machine'),
  ('Плечи', 'Махи гантелей перед собой', 'front_dumbbell_raises'),
  ('Плечи', 'Обратная бабочка (Reverse Pec Deck)', 'reverse_butterfly'),
  ('Плечи', 'Подъёмы на грудь (Push Press) с гантелями', 'push_press_with_a_barbell'),
  ('Плечи', 'Подъёмы на грудь (Push Press) со штангой', 'push_press_with_a_barbell'),
  ('Плечи', 'Разведение гантелей в наклоне', 'bent-over_dumbbell_flyes'),
  ('Плечи', 'Разведение гантелей в стороны', 'dumbbell_lateral_raises'),
  ('Плечи', 'Тяга к подбородку в тренажёре', 'machine_chin-ups'),
  ('Плечи', 'Тяга штанги к подбородку', 'barbell_chin-ups'),
  ('Пресс', '«Альпинист»', 'mountain_climber'),
  ('Пресс', '«Велосипед»', 'bicycle_crunch'),
  ('Пресс', '«Лодочка»', 'boat_pose_hold'),
  ('Пресс', '«Мертвец и ангел»', 'dead_bug'),
  ('Пресс', '«Мостик» (для включения нижнего пресса в стабилизацию)', null),
  ('Пресс', '«Ножницы» ногами лёжа', 'flutter_kicks'),
  ('Пресс', '«Планка с подтягиванием колен»', 'plank_knee_tuck'),
  ('Пресс', '«Птица-собака»', 'bird_dog'),
  ('Пресс', '«Супермен» (лёжа, подъём рук и ног)', 'superman_dynamic'),
  ('Пресс', 'Альпинист', 'mountain_climber'),
  ('Пресс', 'Боковая планка', 'side_plank'),
  ('Пресс', 'Боковые наклоны с гантелью', 'dumbbell_side_bend'),
  ('Пресс', 'Велосипед', 'bicycle_crunch'),
  ('Пресс', 'Кабельные скручивания', 'standing_cable_crunch'),
  ('Пресс', 'Кабельные скручивания (стоя, трос сверху)', 'standing_cable_crunch'),
  ('Пресс', 'Лодочка', 'boat_pose_hold'),
  ('Пресс', 'Мертвец и ангел', 'dead_bug'),
  ('Пресс', 'Мостик', null),
  ('Пресс', 'Ножницы ногами лёжа', 'flutter_kicks'),
  ('Пресс', 'Обратные скручивания', 'reverse_crunch'),
  ('Пресс', 'Обратные скручивания (подъём таза лёжа)', 'reverse_crunch'),
  ('Пресс', 'Планка', 'plank'),
  ('Пресс', 'Планка на ролике', 'ab_wheel_rollout'),
  ('Пресс', 'Планка на ролике (с колен или стоя)', 'ab_wheel_rollout'),
  ('Пресс', 'Планка с подтягиванием колен', 'plank_knee_tuck'),
  ('Пресс', 'Подъём ног в висе', 'hanging_leg_raise'),
  ('Пресс', 'Подъём ног в висе на турнике', 'hanging_leg_raise'),
  ('Пресс', 'Подъём ног лёжа', 'lying_leg_raise'),
  ('Пресс', 'Подъём ног с утяжелителем', 'weighted_leg_raise'),
  ('Пресс', 'Подъём ног с утяжелителем между стоп', 'weighted_leg_raise'),
  ('Пресс', 'Птица-собака', 'bird_dog'),
  ('Пресс', 'Русские скручивания', 'russian_twist_bodyweight'),
  ('Пресс', 'Русские скручивания (без веса)', 'russian_twist_bodyweight'),
  ('Пресс', 'Русские скручивания с весом', 'weighted_russian_twist'),
  ('Пресс', 'Русские скручивания с медболом или гантелью', 'weighted_russian_twist'),
  ('Пресс', 'Скручивания', 'crunch'),
  ('Пресс', 'Скручивания в тренажёре', 'machine_crunch'),
  ('Пресс', 'Скручивания в тренажёре на пресс', 'machine_crunch'),
  ('Пресс', 'Скручивания с гантелью за головой', 'weighted_crunch_behind_head'),
  ('Пресс', 'Супермен (кор)', 'superman_dynamic'),
  ('Пресс', 'Тяга каната к колену в кроссовере', 'rope_to_knee_rotation'),
  ('Пресс', 'Тяга каната к колену в кроссовере (стоя в повороте)', 'rope_to_knee_rotation'),
  ('Руки', 'Жим в тренажёре на трицепс', 'dip_machine_press'),
  ('Руки', 'Жим лёжа узким хватом', 'close_grip_bench_press'),
  ('Руки', 'Изометрические удержания в подтягиваниях', 'chin_up_top_hold'),
  ('Руки', 'Концентрированный подъём гантели (сидя, локоть на бедре)', 'concentration_dumbbell_curl'),
  ('Руки', 'Концентрированный подъём со штангой', 'barbell_concentration_curl'),
  ('Руки', 'Молотковый подъём гантелей', 'hammer_dumbbell_curl'),
  ('Руки', 'Отжимания на брусьях', 'weighted_dips'),
  ('Руки', 'Отжимания на брусьях (без отягощения)', 'bodyweight_dips'),
  ('Руки', 'Отжимания от скамьи', 'bench_dips'),
  ('Руки', 'Отжимания узким хватом', 'diamond_push_ups'),
  ('Руки', 'Подтягивания обратным хватом', 'chin_ups_underhand'),
  ('Руки', 'Подъём EZ-штанги на бицепс', 'ez_bar_biceps_curl'),
  ('Руки', 'Подъём гантелей на бицепс', 'dumbbell_biceps_curl'),
  ('Руки', 'Подъём гантелей на наклонной скамье', 'incline_dumbbell_curl'),
  ('Руки', 'Подъём гантелей с супинацией', 'supinating_dumbbell_curl'),
  ('Руки', 'Подъём штанги на бицепс', 'standing_barbell_biceps_curl'),
  ('Руки', 'Разгибание гантели в наклоне', 'triceps_kickback'),
  ('Руки', 'Разгибание гантели из-за головы одной рукой', 'single_arm_overhead_dumbbell_extension'),
  ('Руки', 'Разгибание рук в блоке сверху', 'overhead_cable_triceps_extension'),
  ('Руки', 'Разгибание с прямой рукоятью в блоке сверху', 'straight_bar_pushdown'),
  ('Руки', 'Сгибание рук в кроссовере', 'cable_biceps_curl'),
  ('Руки', 'Сгибание рук в тренажёре на бицепс', 'machine_biceps_curl'),
  ('Руки', 'Французский жим лёжа', 'lying_french_press'),
  ('Руки', 'Французский жим одной гантелью', 'two_hand_dumbbell_overhead_extension'),
  ('Руки', 'Французский жим стоя или сидя', 'overhead_french_press'),
  ('Спина', 'Австралийские подтягивания', 'australian_pull_ups'),
  ('Спина', 'Вертикальная тяга узким хватом', 'lat_pulldown_close_or_underhand'),
  ('Спина', 'Вертикальная тяга широким хватом', 'lat_pulldown_wide_grip'),
  ('Спина', 'Гиперэкстензия', 'bench_or_ball_hyperextension'),
  ('Спина', 'Гиперэкстензия в тренажёре', 'machine_hyperextension'),
  ('Спина', 'Горизонтальная тяга в тренажёре', 'chest_supported_row'),
  ('Спина', 'Горизонтальная тяга сидя', 'seated_cable_row'),
  ('Спина', 'Обратная гиперэкстензия', 'reverse_hyperextension'),
  ('Спина', 'Подтягивания обратным хватом', 'chin_ups_underhand_back'),
  ('Спина', 'Подтягивания средним хватом', 'pull_ups_medium_grip'),
  ('Спина', 'Подтягивания широким хватом', 'pull_ups_wide_grip'),
  ('Спина', 'Пулловер с гантелью лёжа', 'dumbbell_pullover'),
  ('Спина', 'Румынская становая тяга', 'romanian_deadlift'),
  ('Спина', 'Становая тяга (классическая)', 'deadlift_classic'),
  ('Спина', 'Супермен', 'superman_hold'),
  ('Спина', 'Тяга в тренажёре Горка', 'inverted_row_machine'),
  ('Спина', 'Тяга верхнего блока к груди', 'upper_block_row_to_chest'),
  ('Спина', 'Тяга гантели в наклоне одной рукой', 'one_arm_dumbbell_row'),
  ('Спина', 'Тяга двух гантелей в наклоне', 'double_dumbbell_row'),
  ('Спина', 'Тяга каната к поясу в наклоне', 'rope_row_bent_over'),
  ('Спина', 'Тяга нижнего блока одной рукой', 'single_arm_low_cable_row'),
  ('Спина', 'Тяга Т-грифа', 't_bar_row'),
  ('Спина', 'Тяга штанги в наклоне', 'barbell_row'),
  ('Спина', 'Шраги с гантелями', 'dumbbell_shrug'),
  ('Спина', 'Шраги со штангой', 'barbell_shrug')
)
update public.exercises e
set catalog_content_id = b.content_id
from bindings b, public.exercise_categories c
where not e.is_custom and e.created_by_user_id is null
  and c.id = e.category_id and b.category = c.name and b.name = e.name
  and e.catalog_content_id is distinct from b.content_id;

with active as (
  select e.id,
    first_value(e.id) over (
      partition by e.category_id, public.workout_catalog_key_v1(e.name)
      order by (e.canonical_exercise_id = e.id) desc nulls last,
        (e.catalog_content_id is not null) desc,
        exists (select 1 from public.exercise_muscles em where em.exercise_id = e.id) desc,
        e.created_at nulls last, e.id
    ) as representative
  from public.exercises e
  where not e.is_custom and e.created_by_user_id is null and e.archived_at is null
)
update public.exercises e
set canonical_exercise_id = a.representative
from active a
where e.id = a.id and e.canonical_exercise_id is distinct from a.representative;

-- Historical rows survive and their foreign keys still work; neither a seed with
-- ON CONFLICT DO NOTHING nor a concurrent insert can create a second active card.
create unique index exercises_standard_catalog_key_v1
  on public.exercises (category_id, public.workout_catalog_key_v1(name)) nulls not distinct
  where not is_custom and created_by_user_id is null and archived_at is null
    and (canonical_exercise_id is null or canonical_exercise_id = id);

create index exercises_canonical_catalog_lookup_v1
  on public.exercises (canonical_exercise_id)
  where canonical_exercise_id is not null;

-- Keep the existing production API's leading columns and return only active cards.
-- On staging the view may not exist yet. Never bypass source table RLS for a new view.
create or replace view public.exercises_full_view with (security_invoker = true) as
select e.id, e.name as exercise_name, c.name as category,
  coalesce(array_agg(distinct m.name order by m.name)
    filter (where m.name is not null), array[]::text[]) as muscles,
  e.canonical_exercise_id, e.catalog_content_id
from public.exercises e
join public.exercise_categories c on c.id = e.category_id
left join public.exercise_muscles em on em.exercise_id = e.id
left join public.muscles m on m.id = em.muscle_id
where not e.is_custom and e.created_by_user_id is null and e.archived_at is null
  and (e.canonical_exercise_id is null or e.canonical_exercise_id = e.id)
group by e.id, e.name, c.name
order by e.name, c.name;
grant select on public.exercises_full_view to authenticated;
