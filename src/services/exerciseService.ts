import { canAccessPrivateDeviceCache, getPrivateDeviceOwner } from './privateDeviceCache';
import { supabase } from '../lib/supabaseClient';
import { Exercise, ExerciseCategory, Muscle, CreateExerciseData } from '../types/workout';
import { normalizeExerciseMuscleNames } from '../utils/muscleNormalizer';
import { normalizeName } from '../utils/exerciseContentLookup';
import { getCategoryFilterKey, matchesExerciseBrowseCategory } from '../utils/exerciseListFilters';

export function isExerciseDefinitionSchemaGapError(error: { message?: string | null; details?: string | null; code?: string | null } | null | undefined): boolean {
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  return (
    message.includes('exercise_definition_cards') ||
    message.includes('exercise_muscles.role') ||
    message.includes("column 'role'") ||
    message.includes('does not exist') ||
    error?.code === 'PGRST205'
  );
}

export function canEditCustomExercise(exercise: Pick<Exercise, 'is_custom' | 'created_by_user_id'>, sessionUserId: string): boolean {
  return exercise.is_custom === true && exercise.created_by_user_id === sessionUserId;
}

export function canDeleteCustomExercise(exercise: Pick<Exercise, 'is_custom' | 'created_by_user_id'>, sessionUserId: string): boolean {
  return canEditCustomExercise(exercise, sessionUserId);
}

export function canArchiveCustomExercise(exercise: Pick<Exercise, 'is_custom' | 'created_by_user_id'>, sessionUserId: string): boolean {
  return canEditCustomExercise(exercise, sessionUserId);
}

export function canRestoreCustomExercise(exercise: Pick<Exercise, 'is_custom' | 'created_by_user_id'>, sessionUserId: string): boolean {
  return canEditCustomExercise(exercise, sessionUserId);
}

export function isArchivedExercise(exercise: Pick<Exercise, 'archived_at'>): boolean {
  return Boolean(exercise.archived_at);
}

export function isActiveExercise(exercise: Pick<Exercise, 'archived_at'>): boolean {
  return !isArchivedExercise(exercise);
}

export function buildExerciseMuscleLinkRows(exerciseId: string, muscleIds: string[]) {
  return muscleIds.map((muscleId) => ({
    exercise_id: exerciseId,
    muscle_id: muscleId,
  }));
}

const LEGACY_CANONICAL_NAME_MAP: Record<string, string> = {
  отжимания_на_кольцах: 'ring_pushups',
};

class ExerciseService {
  private resolveLegacyCanonicalExerciseId(exerciseName: string, currentCanonicalExerciseId?: string | null, fallbackId?: string | null) {
    const explicitCanonicalId = String(currentCanonicalExerciseId ?? '').trim();
    if (explicitCanonicalId) {
      return explicitCanonicalId;
    }

    const rawExerciseName = exerciseName.toLowerCase();
    const normalizedExerciseName = normalizeName(exerciseName);
    const mappedCanonicalId = LEGACY_CANONICAL_NAME_MAP[normalizedExerciseName];
    if (mappedCanonicalId) {
      return mappedCanonicalId;
    }

    if (
      normalizedExerciseName === 'подтягивания_обратным_хватом'
      && rawExerciseName.includes('chin-ups')
    ) {
      return 'chin_ups_underhand_back';
    }

    return String(fallbackId ?? '').trim() || null;
  }

  private getCategoryExercisesStorageKey(categoryId: string): string {
    return `exercises_${categoryId}`;
  }

  // Populate only after a complete, verified shared view read. Legacy
  // per-category caches do not contain cross-category memberships.
  private getVerifiedBrowseCategoryStorageKey(categoryId: string): string {
    return `exercises_browse_v2_${categoryId}`;
  }

  private getVerifiedBrowseCategoryCache(categoryId: string): Exercise[] | null {
    try {
      const stored = localStorage.getItem(this.getVerifiedBrowseCategoryStorageKey(categoryId));
      if (stored === null) return null;
      const rows = JSON.parse(stored);
      if (!Array.isArray(rows)) return null;
      return rows.filter(ex => ex && isActiveExercise(ex) && ex.is_custom === false && !ex.created_by_user_id);
    } catch { return null; }
  }

  private saveVerifiedBrowseCategoryCache(categoryId: string, exercises: Exercise[]): void {
    try {
      localStorage.setItem(this.getVerifiedBrowseCategoryStorageKey(categoryId), JSON.stringify(exercises.filter(ex => isActiveExercise(ex) && ex.is_custom === false && !ex.created_by_user_id)));
    } catch { /* a cache failure must not invalidate a successful online read */ }
  }

  private verifiedBrowseCacheOrUnavailable(categoryId: string): Exercise[] {
    const cached = this.getVerifiedBrowseCategoryCache(categoryId);
    if (cached !== null) return cached;
    throw new Error('Не удалось загрузить каталог упражнений. Проверьте соединение и попробуйте снова.');
  }

  private getCustomExercisesStorageKey(userId: string, categoryId?: string): string {
    return categoryId
      ? `custom_exercises_${userId}_${categoryId}`
      : `custom_exercises_${userId}`;
  }

  private saveExercisesByCategoryToLocalStorage(categoryId: string, exercises: Exercise[]): void {
    try {
      localStorage.setItem(this.getCategoryExercisesStorageKey(categoryId), JSON.stringify(exercises.filter(ex => ex.is_custom === false && !ex.created_by_user_id)));
    } catch (error) {
      console.error('[exerciseService] Error saving category exercises to localStorage:', error);
    }
  }

  private saveCustomExercisesToLocalStorage(userId: string, exercises: Exercise[], categoryId?: string): void {
    if (!canAccessPrivateDeviceCache(userId)) return;
    try {
      localStorage.setItem(this.getCustomExercisesStorageKey(userId, categoryId), JSON.stringify(exercises.filter(ex => ex.is_custom && ex.created_by_user_id === userId)));
    } catch (error) {
      console.error('[exerciseService] Error saving custom exercises to localStorage:', error);
    }
  }

  private normalizeMuscles(muscles: Muscle[]): Muscle[] {
    const normalizedMap = new Map<string, string>();

    muscles.forEach((muscle) => {
      const rawName = muscle.name || '';
      const normalizedNames = normalizeExerciseMuscleNames([rawName]);
      normalizedNames.forEach((normalizedName) => {
        if (!normalizedMap.has(normalizedName)) {
          normalizedMap.set(normalizedName, muscle.id || normalizedName);
        }
      });
    });

    return Array.from(normalizedMap.entries()).map(([name, id]) => ({ id, name }));
  }

  private extractNormalizedMusclesFromViewRow(muscles: unknown): Muscle[] {
    if (!Array.isArray(muscles) || muscles.length === 0) {
      return [];
    }

    const rawNames =
      typeof muscles[0] === 'string'
        ? muscles.filter((m): m is string => typeof m === 'string' && m.trim() !== '')
        : muscles
            .map((m: any) => m?.name || m)
            .filter((m: unknown): m is string => typeof m === 'string' && m.trim() !== '');

    return normalizeExerciseMuscleNames(rawNames).map((name) => ({ id: '', name }));
  }

  private mergeExerciseRecords(exercises: Exercise[]): Exercise[] {
    const exercisesMap = new Map<string, Exercise>();

    exercises.forEach((exercise) => {
      const exerciseName = exercise.name.trim();
      if (!exerciseName) return;

      const current: Exercise = {
        ...exercise,
        name: exerciseName,
        muscles: exercise.muscles ? this.normalizeMuscles(exercise.muscles) : [],
      };

      const key = current.is_custom || current.catalog_content_id !== undefined
        ? 'id:' + (current.is_custom ? current.id : current.canonical_exercise_id ?? current.id)
        : 'legacy:' + current.category_id + ':' + exerciseName;
      const existing = exercisesMap.get(key);
      if (!existing) {
        exercisesMap.set(key, current);
        return;
      }

      const existingMuscles = existing.muscles || [];
      const currentMuscles = current.muscles || [];
      const existingHasMuscles = existingMuscles.length > 0;
      const currentHasMuscles = currentMuscles.length > 0;

      if (currentHasMuscles && !existingHasMuscles) {
        exercisesMap.set(key, { ...current, muscles: currentMuscles });
        return;
      }

      if (!currentHasMuscles && existingHasMuscles) {
        return;
      }

      const mergedMuscleNames = normalizeExerciseMuscleNames([
        ...existingMuscles.map((m) => m.name),
        ...currentMuscles.map((m) => m.name),
      ]);

      exercisesMap.set(key, {
        ...existing,
        canonical_exercise_id: existing.canonical_exercise_id ?? current.canonical_exercise_id ?? current.id,
        normalized_name: existing.normalized_name ?? current.normalized_name ?? null,
        movement_pattern: existing.movement_pattern ?? current.movement_pattern ?? undefined,
        equipment_type: existing.equipment_type ?? current.equipment_type ?? null,
        difficulty_level: existing.difficulty_level ?? current.difficulty_level ?? null,
        is_compound: existing.is_compound ?? current.is_compound ?? false,
        energy_system: existing.energy_system ?? current.energy_system ?? undefined,
        metabolic_equivalent: existing.metabolic_equivalent ?? current.metabolic_equivalent ?? null,
        muscles: mergedMuscleNames.map((name) => ({ id: '', name })),
      });
    });

    return Array.from(exercisesMap.values());
  }

  private mapExerciseFromViewRow(categoryId: string, ex: any): Exercise | null {
    const exerciseName = (ex.exercise_name || '').trim();
    if (!exerciseName) return null;

    return {
      id: ex.id,
      name: exerciseName,
      category_id: categoryId,
      description: undefined,
      category: { id: categoryId, name: ex.category, order: 0 },
      is_custom: false,
      created_by_user_id: undefined,
      archived_at: null,
      canonical_exercise_id: this.resolveLegacyCanonicalExerciseId(exerciseName, ex.canonical_exercise_id, ex.id),
      catalog_content_id: ex.catalog_content_id,
      normalized_name: ex.normalized_name ?? null,
      movement_pattern: ex.movement_pattern ?? null,
      equipment_type: ex.equipment_type ?? null,
      difficulty_level: ex.difficulty_level ?? null,
      is_compound: ex.is_compound ?? false,
      energy_system: ex.energy_system ?? null,
      metabolic_equivalent: ex.metabolic_equivalent ?? null,
      muscles: this.extractNormalizedMusclesFromViewRow(ex.muscles),
    };
  }

  private mapExerciseFromDirectRow(ex: any): Exercise {
    const muscles = ex.exercise_muscles?.map((em: any) => em.muscle).filter(Boolean) || [];
    const exerciseName = String(ex.name ?? '').trim();

    return {
      id: ex.id,
      name: exerciseName,
      category_id: ex.category_id,
      description: ex.description,
      is_custom: ex.is_custom,
      created_by_user_id: ex.created_by_user_id,
      archived_at: ex.archived_at ?? null,
      catalog_content_id: ex.catalog_content_id,
      canonical_exercise_id: ex.is_custom ? ex.id : this.resolveLegacyCanonicalExerciseId(exerciseName, ex.canonical_exercise_id, ex.id),
      normalized_name: ex.normalized_name ?? null,
      movement_pattern: ex.movement_pattern ?? null,
      equipment_type: ex.equipment_type ?? null,
      difficulty_level: ex.difficulty_level ?? null,
      is_compound: ex.is_compound ?? false,
      energy_system: ex.energy_system ?? null,
      metabolic_equivalent: ex.metabolic_equivalent ?? null,
      category: ex.category,
      muscles: this.normalizeMuscles(muscles),
    };
  }

  private mapExerciseDefinitionCardRow(ex: any): Exercise | null {
    const exerciseName = (ex?.name || '').trim();
    if (!exerciseName) return null;

    const media = Array.isArray(ex.media)
      ? ex.media
          .map((item: any) => ({
            type: item?.type === 'video' ? 'video' : 'image',
            url: typeof item?.url === 'string' ? item.url : '',
            order: Number.isFinite(item?.order) ? item.order : 0,
          }))
          .filter((item: { url: string }) => item.url !== '')
      : [];

    return {
      id: ex.id,
      name: exerciseName,
      category_id: ex.category_id || '',
      description: ex.description ?? null,
      mistakes: ex.mistakes ?? null,
      primary_muscles: Array.isArray(ex.primary_muscles) ? ex.primary_muscles : [],
      secondary_muscles: Array.isArray(ex.secondary_muscles) ? ex.secondary_muscles : [],
      muscle_map_image_url: ex.muscle_map_image_url ?? null,
      media,
      is_custom: ex.is_custom ?? false,
      created_by_user_id: ex.created_by_user_id ?? null,
      archived_at: ex.archived_at ?? null,
      canonical_exercise_id: this.resolveLegacyCanonicalExerciseId(exerciseName, ex.canonical_exercise_id, ex.id),
      normalized_name: ex.normalized_name ?? null,
      movement_pattern: ex.movement_pattern ?? null,
      equipment_type: ex.equipment_type ?? null,
      difficulty_level: ex.difficulty_level ?? null,
      is_compound: ex.is_compound ?? false,
      energy_system: ex.energy_system ?? null,
      metabolic_equivalent: ex.metabolic_equivalent ?? null,
      aliases: Array.isArray(ex.aliases) ? ex.aliases : null,
      safety_flags: ex.safety_flags ?? null,
      muscles: this.extractNormalizedMusclesFromViewRow(ex.primary_muscles),
    };
  }

  private async getSessionUserId(userId?: string): Promise<string> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user?.id) {
      throw new Error('Пользователь не авторизован');
    }

    if (userId && userId !== data.user.id) {
      throw new Error('Аккаунт изменился. Откройте раздел снова.');
    }

    return data.user.id;
  }
  /**
   * Получить все категории упражнений
   */
  async getCategories(): Promise<ExerciseCategory[]> {
    if (!supabase) {
      // Fallback to localStorage
      return this.getCategoriesFromLocalStorage();
    }

    try {
      const { data, error } = await supabase
        .from('exercise_categories')
        .select('*')
        .order('order', { ascending: true });

      if (error) {
        console.error('[exerciseService] Error fetching categories:', error);
        return this.getCategoriesFromLocalStorage();
      }


      // Сохраняем в localStorage для offline
      if (data) {
        localStorage.setItem('exercise_categories', JSON.stringify(data));
      }

      return data || [];
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return this.getCategoriesFromLocalStorage();
    }
  }

  /**
   * Получить все мышцы
   */
  async getMuscles(): Promise<Muscle[]> {
    if (!supabase) {
      return this.getMusclesFromLocalStorage();
    }

    try {
      const { data, error } = await supabase
        .from('muscles')
        .select('*')
        .order('name', { ascending: true });

      if (error) {
        console.error('[exerciseService] Error fetching muscles:', error);
        return this.getMusclesFromLocalStorage();
      }

      // Сохраняем в localStorage для offline
      if (data) {
        localStorage.setItem('muscles', JSON.stringify(data));
      }

      return data || [];
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return this.getMusclesFromLocalStorage();
    }
  }

  /**
   * Получить упражнения по категории (используя exercises_full_view)
   */
  async getExercisesByCategory(categoryId: string, userId?: string): Promise<Exercise[]> {
    const cachedCategory = this.getCategoriesFromLocalStorage().find(category => category.id === categoryId);
    let isMuscleBrowse = getCategoryFilterKey(cachedCategory) !== null;
    if (!supabase) {
      return isMuscleBrowse ? this.verifiedBrowseCacheOrUnavailable(categoryId) : this.getExercisesByCategoryFromLocalStorage(categoryId);
    }

    try {
      const categories = await this.getCategories();
      const categoryData = categories.find(category => category.id === categoryId);
      if (!categoryData) return this.verifiedBrowseCacheOrUnavailable(categoryId);

      const categoryByName = new Map(categories.map(category => [category.name, category]));
      isMuscleBrowse = getCategoryFilterKey(categoryData) !== null;
      // The secured shared view exposes only canonical active rows. Fetch all
      // relevant candidates for muscle browsing without changing the storage
      // category or fetching any user's custom records. Paginate deterministically.
      const pageSize = 500;
      const mapped: Exercise[] = [];
      for (let offset = 0; ; offset += pageSize) {
        let query = supabase.from('exercises_full_view').select('*');
        if (!isMuscleBrowse) query = query.eq('category', categoryData.name);
        const { data, error } = await query.order('exercise_name', { ascending: true })
          .order('id', { ascending: true }).range(offset, offset + pageSize - 1);
        if (error) {
          console.error('[exerciseService] Error fetching exercises from view:', error);
          return isMuscleBrowse ? this.verifiedBrowseCacheOrUnavailable(categoryId) : this.getExercisesByCategoryDirect(categoryId, userId);
        }
        for (const row of data ?? []) {
          const originalCategory = categoryByName.get(row.category);
          if (!originalCategory) throw new Error('Категории каталога не совпадают с упражнениями');
          const exercise = this.mapExerciseFromViewRow(originalCategory.id, row);
          if (exercise && matchesExerciseBrowseCategory(exercise, categoryData, 'all')) mapped.push(exercise);
        }
        if ((data?.length ?? 0) < pageSize) break;
      }
      const deduplicated = this.mergeExerciseRecords(mapped);
      if (isMuscleBrowse) this.saveVerifiedBrowseCategoryCache(categoryId, deduplicated);
      else this.saveExercisesByCategoryToLocalStorage(categoryId, deduplicated);
      return deduplicated;
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return isMuscleBrowse || !cachedCategory ? this.verifiedBrowseCacheOrUnavailable(categoryId) : this.getExercisesByCategoryDirect(categoryId, userId);
    }
  }

  /**
   * Прямой запрос к таблице exercises (fallback)
   */
  private async getExercisesByCategoryDirect(categoryId: string, userId?: string): Promise<Exercise[]> {
    if (!supabase) {
      return this.getExercisesByCategoryFromLocalStorage(categoryId);
    }

    try {
      const limit = 500;
      const sessionUserId = await this.getSessionUserId(userId);
      let query = supabase
        .from('exercises')
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .eq('category_id', categoryId)
        .order('name', { ascending: true })
        .limit(limit);

      // Включаем стандартные упражнения и пользовательские упражнения текущего пользователя
      query = query.or(`is_custom.eq.false,created_by_user_id.eq.${sessionUserId}`);
      query = query.is('archived_at', null);

      const { data, error } = await query;

      if (error) {
        console.error('[exerciseService] Error fetching exercises:', error);
        return this.getExercisesByCategoryFromLocalStorage(categoryId);
      }

      const deduplicated = this.mergeExerciseRecords((data || [])
        .filter((ex: any) => ex.is_custom || !ex.canonical_exercise_id || ex.id === ex.canonical_exercise_id)
        .map((ex: any) => this.mapExerciseFromDirectRow(ex)));
      this.saveExercisesByCategoryToLocalStorage(categoryId, deduplicated);
      this.saveCustomExercisesToLocalStorage(sessionUserId, deduplicated, categoryId);
      return deduplicated;
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return this.getExercisesByCategoryFromLocalStorage(categoryId);
    }
  }

  /**
   * Поиск упражнений по названию
   */
  async searchExercises(searchTerm: string, categoryId?: string, userId?: string): Promise<Exercise[]> {
    if (!supabase) {
      return this.searchExercisesFromLocalStorage(searchTerm, categoryId);
    }

    try {
      const limit = 200;
      const sessionUserId = await this.getSessionUserId(userId);
      let query = supabase
        .from('exercises')
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .ilike('name', `%${searchTerm}%`)
        .order('name', { ascending: true })
        .limit(limit);

      if (categoryId) {
        query = query.eq('category_id', categoryId);
      }

      // Включаем стандартные упражнения и пользовательские упражнения текущего пользователя
      query = query.or(`is_custom.eq.false,created_by_user_id.eq.${sessionUserId}`);
      query = query.is('archived_at', null);

      const { data, error } = await query;

      if (error) {
        console.error('[exerciseService] Error searching exercises:', error);
        return [];
      }

      // Преобразуем данные и дедуплицируем
      return this.mergeExerciseRecords((data || []).map((ex: any) => this.mapExerciseFromDirectRow(ex)));
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return [];
    }
  }

  async getCustomExercises(userId: string, categoryId?: string): Promise<Exercise[]> {
    if (!supabase) {
      return this.getCustomExercisesFromLocalStorage(userId, categoryId);
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);
      let query = supabase
        .from('exercises')
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .eq('is_custom', true)
        .eq('created_by_user_id', sessionUserId)
        .is('archived_at', null)
        .order('name', { ascending: true })
        .limit(500);

      if (categoryId) {
        query = query.eq('category_id', categoryId);
      }

      const { data, error } = await query;

      if (error) {
        console.error('[exerciseService] Error fetching custom exercises:', error);
        return this.getCustomExercisesFromLocalStorage(sessionUserId, categoryId);
      }

      const customExercises = this.mergeExerciseRecords(
        (data || []).map((ex: any) => this.mapExerciseFromDirectRow(ex)),
      );
      this.saveCustomExercisesToLocalStorage(sessionUserId, customExercises, categoryId);
      return customExercises;
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return this.getCustomExercisesFromLocalStorage(userId, categoryId);
    }
  }

  async getArchivedCustomExercises(userId: string, categoryId?: string): Promise<Exercise[]> {
    if (!supabase) {
      return this.getArchivedCustomExercisesFromLocalStorage(userId, categoryId);
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);
      let query = supabase
        .from('exercises')
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .eq('is_custom', true)
        .eq('created_by_user_id', sessionUserId)
        .not('archived_at', 'is', null)
        .order('name', { ascending: true })
        .limit(500);

      if (categoryId) {
        query = query.eq('category_id', categoryId);
      }

      const { data, error } = await query;

      if (error) {
        console.error('[exerciseService] Error fetching archived custom exercises:', error);
        return this.getArchivedCustomExercisesFromLocalStorage(sessionUserId, categoryId);
      }

      return this.mergeExerciseRecords(
        (data || []).map((ex: any) => this.mapExerciseFromDirectRow(ex)),
      ).filter(isArchivedExercise);
    } catch (error) {
      console.error('[exerciseService] Error:', error);
      return this.getArchivedCustomExercisesFromLocalStorage(userId, categoryId);
    }
  }

  async getExerciseDefinitionCard(exerciseId: string): Promise<Exercise | null> {
    if (!supabase) {
      return this.findExerciseInLocalStorage(exerciseId);
    }

    try {
      const { data, error } = await supabase
        .from('exercise_definition_cards')
        .select('*')
        .eq('id', exerciseId)
        .maybeSingle();

      if (!error && data) {
        return this.mapExerciseDefinitionCardRow(data);
      }

      if (error && !isExerciseDefinitionSchemaGapError(error)) {
        console.warn('[exerciseService] Error fetching exercise definition card:', error);
      }

      const { data: fallback, error: fallbackError } = await supabase
        .from('exercises')
        .select(`
          *,
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .eq('id', exerciseId)
        .maybeSingle();

      if (fallbackError) {
        if (!isExerciseDefinitionSchemaGapError(fallbackError)) {
          console.error('[exerciseService] Error fetching fallback exercise definition:', fallbackError);
        }
        return this.findExerciseInLocalStorage(exerciseId);
      }

      return fallback ? this.mapExerciseFromDirectRow(fallback) : this.findExerciseInLocalStorage(exerciseId);
    } catch (error) {
      if (!isExerciseDefinitionSchemaGapError(error as { message?: string | null; details?: string | null; code?: string | null })) {
        console.error('[exerciseService] Error loading exercise definition card:', error);
      }
      return this.findExerciseInLocalStorage(exerciseId);
    }
  }

  /**
   * Создать пользовательское упражнение
   */
  async createCustomExercise(userId: string, data: CreateExerciseData): Promise<Exercise> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);

      // Создаем упражнение
      const { data: exercise, error: exerciseError } = await supabase
        .from('exercises')
        .insert({
          name: data.name,
          category_id: data.category_id,
          description: data.description,
          is_custom: true,
          created_by_user_id: sessionUserId,
        })
        .select(`
          *,
          category:exercise_categories(*)
        `)
        .single();

      if (exerciseError || !exercise) {
        throw new Error(exerciseError?.message || 'Ошибка создания упражнения');
      }

      // Создаем связи с мышцами
      if (data.muscle_ids.length > 0) {
        const exerciseMuscles = buildExerciseMuscleLinkRows(exercise.id, data.muscle_ids);

        const { error: linkError } = await supabase
          .from('exercise_muscles')
          .insert(exerciseMuscles);

        if (linkError) {
          console.error('[exerciseService] Error creating muscle links:', linkError);
          await supabase
            .from('exercises')
            .delete()
            .eq('id', exercise.id)
            .eq('created_by_user_id', sessionUserId);
          throw new Error('Не удалось сохранить целевые мышцы упражнения');
        }
      }

      // Получаем полные данные с мышцами
      const { data: fullExercise, error: fetchError } = await supabase
        .from('exercises')
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .eq('id', exercise.id)
        .single();

      if (fetchError || !fullExercise) {
        return {
          ...exercise,
          muscles: [],
        };
      }

      return {
        id: fullExercise.id,
        name: fullExercise.name,
        category_id: fullExercise.category_id,
        description: fullExercise.description,
        is_custom: fullExercise.is_custom,
        created_by_user_id: fullExercise.created_by_user_id,
        category: fullExercise.category,
        muscles: fullExercise.exercise_muscles?.map((em: any) => em.muscle).filter(Boolean) || [],
      };
    } catch (error) {
      console.error('[exerciseService] Error creating exercise:', error);
      throw error;
    }
  }

  async updateCustomExercise(userId: string, exerciseId: string, data: CreateExerciseData): Promise<Exercise> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);

      const { data: fullExercise, error } = await supabase.rpc('update_workout_custom_exercise_v1', {
        p_exercise_id: exerciseId,
        p_name: data.name,
        p_category_id: data.category_id,
        p_description: data.description ?? null,
        p_muscle_ids: data.muscle_ids,
      });
      if (error || !fullExercise) {
        if (error?.code === '42501') throw new Error('Можно редактировать только свои упражнения');
        if (error?.code === '22023') throw new Error('Проверь название, категорию и выбранные мышцы');
        if (error?.code === '23505') throw new Error('Упражнение с таким названием уже есть');
        throw new Error('Не удалось подтвердить сохранение. Попробуй ещё раз');
      }

      const updatedExercise = this.mapExerciseFromDirectRow(fullExercise);
      const cachedCustomExercises = this.getCustomExercisesFromLocalStorage(sessionUserId);
      const nextCachedCustomExercises = cachedCustomExercises.some((exercise) => exercise.id === updatedExercise.id)
        ? cachedCustomExercises.map((exercise) => (exercise.id === updatedExercise.id ? updatedExercise : exercise))
        : [...cachedCustomExercises, updatedExercise];
      this.saveCustomExercisesToLocalStorage(sessionUserId, this.mergeExerciseRecords(nextCachedCustomExercises));
      this.saveCustomExercisesToLocalStorage(
        sessionUserId,
        this.mergeExerciseRecords(
          nextCachedCustomExercises.filter((exercise) => exercise.category_id === updatedExercise.category_id),
        ),
        updatedExercise.category_id,
      );

      return updatedExercise;
    } catch (error) {
      console.error('[exerciseService] Error updating custom exercise:', error);
      throw error;
    }
  }

  async archiveCustomExercise(userId: string, exerciseId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);

      const { data: existingExercise, error: existingError } = await supabase
        .from('exercises')
        .select('id, is_custom, created_by_user_id, category_id')
        .eq('id', exerciseId)
        .single();

      if (existingError || !existingExercise) {
        throw new Error(existingError?.message || 'Упражнение не найдено');
      }

      if (!canArchiveCustomExercise(existingExercise, sessionUserId)) {
        throw new Error('Можно архивировать только свои пользовательские упражнения');
      }

      const { error: archiveError } = await supabase
        .from('exercises')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', exerciseId)
        .eq('created_by_user_id', sessionUserId)
        .eq('is_custom', true);

      if (archiveError) {
        throw new Error(archiveError.message || 'Не удалось архивировать упражнение');
      }

      const cachedCustomExercises = this.getCustomExercisesFromLocalStorage(sessionUserId);
      const nextCachedCustomExercises = cachedCustomExercises.filter((exercise) => exercise.id !== exerciseId);
      this.saveCustomExercisesToLocalStorage(sessionUserId, nextCachedCustomExercises);
      this.saveCustomExercisesToLocalStorage(
        sessionUserId,
        nextCachedCustomExercises.filter((exercise) => exercise.category_id === existingExercise.category_id),
        existingExercise.category_id,
      );
    } catch (error) {
      console.error('[exerciseService] Error archiving custom exercise:', error);
      throw error;
    }
  }

  async restoreCustomExercise(userId: string, exerciseId: string): Promise<Exercise> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);

      const { data: existingExercise, error: existingError } = await supabase
        .from('exercises')
        .select('id, is_custom, created_by_user_id')
        .eq('id', exerciseId)
        .single();

      if (existingError || !existingExercise) {
        throw new Error(existingError?.message || 'Упражнение не найдено');
      }

      if (!canRestoreCustomExercise(existingExercise, sessionUserId)) {
        throw new Error('Можно восстановить только свои пользовательские упражнения');
      }

      const { data: restoredExercise, error: restoreError } = await supabase
        .from('exercises')
        .update({ archived_at: null })
        .eq('id', exerciseId)
        .eq('created_by_user_id', sessionUserId)
        .eq('is_custom', true)
        .select(`
          *,
          category:exercise_categories(*),
          exercise_muscles(
            muscle:muscles(*)
          )
        `)
        .single();

      if (restoreError || !restoredExercise) {
        throw new Error(restoreError?.message || 'Не удалось восстановить упражнение');
      }

      const mapped = this.mapExerciseFromDirectRow(restoredExercise);
      const cachedCustomExercises = this.getCustomExercisesFromLocalStorage(sessionUserId);
      const nextCachedCustomExercises = cachedCustomExercises.some((exercise) => exercise.id === mapped.id)
        ? cachedCustomExercises.map((exercise) => (exercise.id === mapped.id ? mapped : exercise))
        : [...cachedCustomExercises, mapped];
      this.saveCustomExercisesToLocalStorage(
        sessionUserId,
        this.mergeExerciseRecords(nextCachedCustomExercises.filter(isActiveExercise)),
      );
      this.saveCustomExercisesToLocalStorage(
        sessionUserId,
        this.mergeExerciseRecords(
          nextCachedCustomExercises.filter((exercise) => exercise.category_id === mapped.category_id && isActiveExercise(exercise)),
        ),
        mapped.category_id,
      );

      return mapped;
    } catch (error) {
      console.error('[exerciseService] Error restoring custom exercise:', error);
      throw error;
    }
  }

  async deleteCustomExercise(userId: string, exerciseId: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase не инициализирован');
    }

    try {
      const sessionUserId = await this.getSessionUserId(userId);

      const { data: existingExercise, error: existingError } = await supabase
        .from('exercises')
        .select('id, is_custom, created_by_user_id, category_id')
        .eq('id', exerciseId)
        .single();

      if (existingError || !existingExercise) {
        throw new Error(existingError?.message || 'Упражнение не найдено');
      }

      if (!canDeleteCustomExercise(existingExercise, sessionUserId)) {
        throw new Error('Можно удалять только свои пользовательские упражнения');
      }

      const { count: referencesCount, error: referencesError } = await supabase
        .from('workout_entries')
        .select('id', { count: 'exact', head: true })
        .eq('exercise_id', exerciseId);

      if (referencesError) {
        throw new Error(referencesError.message || 'Не удалось проверить использование упражнения в тренировках');
      }

      if ((referencesCount || 0) > 0) {
        throw new Error('Нельзя удалить упражнение, которое уже использовалось в тренировках');
      }

      const { error: deleteError } = await supabase
        .from('exercises')
        .delete()
        .eq('id', exerciseId)
        .eq('created_by_user_id', sessionUserId)
        .eq('is_custom', true);

      if (deleteError) {
        throw new Error(deleteError.message || 'Не удалось удалить упражнение');
      }

      const cachedCustomExercises = this.getCustomExercisesFromLocalStorage(sessionUserId);
      const nextCachedCustomExercises = cachedCustomExercises.filter((exercise) => exercise.id !== exerciseId);
      this.saveCustomExercisesToLocalStorage(sessionUserId, nextCachedCustomExercises);
      this.saveCustomExercisesToLocalStorage(
        sessionUserId,
        nextCachedCustomExercises.filter((exercise) => exercise.category_id === existingExercise.category_id),
        existingExercise.category_id,
      );
    } catch (error) {
      console.error('[exerciseService] Error deleting custom exercise:', error);
      throw error;
    }
  }

  // Fallback методы для localStorage
  private getCategoriesFromLocalStorage(): ExerciseCategory[] {
    try {
      const stored = localStorage.getItem('exercise_categories');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  }

  private getMusclesFromLocalStorage(): Muscle[] {
    try {
      const stored = localStorage.getItem('muscles');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  }

  private getExercisesByCategoryFromLocalStorage(categoryId: string): Exercise[] {
    try {
      const stored = localStorage.getItem(this.getCategoryExercisesStorageKey(categoryId));
      const publicRows = stored ? (JSON.parse(stored) as Exercise[]).filter(ex => isActiveExercise(ex) && ex.is_custom === false && !ex.created_by_user_id) : [];
      const owner = getPrivateDeviceOwner();
      return owner ? this.mergeExerciseRecords([...publicRows, ...this.getCustomExercisesFromLocalStorage(owner, categoryId)]) : publicRows;
    } catch {
      return [];
    }
  }

  private findExerciseInLocalStorage(exerciseId: string): Exercise | null {
    try {
      const owner = getPrivateDeviceOwner();
      const customPrefix = owner ? this.getCustomExercisesStorageKey(owner) : null;
      const keys = Object.keys(localStorage).filter(key => key.startsWith('exercises_') ||
        (customPrefix && (key === customPrefix || key.startsWith(customPrefix + '_'))));
      for (const key of keys) {
        const rawValue = localStorage.getItem(key);
        if (!rawValue) continue;
        const parsed = JSON.parse(rawValue);
        if (!Array.isArray(parsed)) continue;
        const found = parsed.find((item: Exercise) => item?.id === exerciseId &&
          ((item.is_custom === false && !item.created_by_user_id) ||
            (!!owner && item.is_custom === true && item.created_by_user_id === owner)));
        if (found) {
          return found as Exercise;
        }
      }
    } catch (error) {
      console.error('[exerciseService] Error reading exercise from localStorage:', error);
    }

    return null;
  }

  private searchExercisesFromLocalStorage(searchTerm: string, categoryId?: string): Exercise[] {
    // Простая реализация для offline
    const exercises = this.getExercisesByCategoryFromLocalStorage(categoryId || '');
    return exercises.filter(ex => 
      isActiveExercise(ex) &&
      ex.name.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }

  private getCustomExercisesFromLocalStorage(userId: string, categoryId?: string): Exercise[] {
    if (!canAccessPrivateDeviceCache(userId)) return [];
    try {
      const specific = localStorage.getItem(this.getCustomExercisesStorageKey(userId, categoryId));
      if (specific) {
        return (JSON.parse(specific) as Exercise[]).filter(ex => isActiveExercise(ex) && ex.is_custom && ex.created_by_user_id === userId);
      }

      const allCustom = localStorage.getItem(this.getCustomExercisesStorageKey(userId));
      if (!allCustom) {
        return [];
      }

      const parsed = (JSON.parse(allCustom) as Exercise[]).filter(ex => ex.is_custom && ex.created_by_user_id === userId);
      if (!categoryId) {
        return parsed.filter(isActiveExercise);
      }

      return parsed.filter((exercise) => exercise.category_id === categoryId && isActiveExercise(exercise));
    } catch {
      return [];
    }
  }

  private getArchivedCustomExercisesFromLocalStorage(userId: string, categoryId?: string): Exercise[] {
    if (!canAccessPrivateDeviceCache(userId)) return [];
    try {
      const keys = categoryId
        ? [this.getCustomExercisesStorageKey(userId, categoryId), this.getCustomExercisesStorageKey(userId)]
        : [this.getCustomExercisesStorageKey(userId)];
      const exercises: Exercise[] = [];

      keys.forEach((key) => {
        const rawValue = localStorage.getItem(key);
        if (!rawValue) return;
        const parsed = JSON.parse(rawValue);
        if (!Array.isArray(parsed)) return;
        exercises.push(...parsed.filter((ex: Exercise) => ex.is_custom && ex.created_by_user_id === userId));
      });

      const scoped = categoryId
        ? exercises.filter((exercise) => exercise.category_id === categoryId)
        : exercises;

      return this.mergeExerciseRecords(scoped.filter(isArchivedExercise));
    } catch {
      return [];
    }
  }
}

export const exerciseService = new ExerciseService();
