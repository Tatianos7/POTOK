-- Bind reviewed existing technique cards by exact category and original name.
-- No workout entries, canonical IDs, display names or personal exercises are changed.
-- The ambiguous bare "Мостик" in Пресс deliberately stays without a technique card.
with bindings(category, name, content_id) as (
  values
    ('Кардио', 'Прыжки на месте', 'jumping_jacks'),
    ('Ноги', 'Болгарские сплит-приседания', 'bulgarian_split_squat_bodyweight'),
    ('Ноги', 'Гакк-присед', 'hack_squat'),
    ('Ноги', 'Становая тяга на одной ноге', 'single_leg_rdl'),
    ('Ноги', 'Степ-апы', 'stairs_or_stepups'),
    ('Пресс', '«Мостик» (для включения нижнего пресса в стабилизацию)', 'bridge_for_core_stability')
)
update public.exercises e
set catalog_content_id = b.content_id
from bindings b, public.exercise_categories c
where not e.is_custom and e.created_by_user_id is null
  and e.category_id = c.id and c.name = b.category and e.name = b.name
  and e.catalog_content_id is null;
