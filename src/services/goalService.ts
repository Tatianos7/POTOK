import { supabase } from '../lib/supabaseClient';
import {isStagingPremiumGoalEnabledV19,type TrainingKindV19} from './stagingPremiumGoalV19';
import { isGoalEnergyConsistent } from '../utils/goalProjection';

export type GoalTrainingPlace = 'none' | 'home' | 'gym';

export interface UserGoal {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  goal_type?: string;
  current_weight?: number;
  target_weight?: number;
  start_date?: string;
  end_date?: string | null;
  months_to_goal?: number;
  bmr?: number;
  tdee?: number;
  training_place?: GoalTrainingPlace;
  gender?: 'male' | 'female';
  age?: number;
  height?: number;
  lifestyle?: string;
  intensity?: string;
  updated_at?: string;
}

export type GoalSaveStatus = 'success_remote' | 'success_local_only' | 'failed';

export interface GoalSaveResult {
  status: GoalSaveStatus;
  remoteSaved: boolean;
  localSaved: boolean;
}

export const getGoalSaveStatus = (remoteSaved: boolean, localSaved: boolean): GoalSaveStatus => {
  if (remoteSaved) return 'success_remote';
  if (localSaved) return 'success_local_only';
  return 'failed';
};

export const resolveStoredGoalEndDate = (
  nextEndDate: UserGoal['end_date'],
  previousEndDate?: string
): string | undefined => {
  if (nextEndDate === null) return undefined;
  return nextEndDate ?? previousEndDate;
};

export const normalizeGoalTrainingPlace = (value: unknown): GoalTrainingPlace => {
  if (value === 'none' || value === 'home' || value === 'gym') return value;
  return 'home';
};

class GoalService {
  private saveErrorLogged = false;
  private readonly LOGGED_ERROR_KEYS = ['code', 'message', 'details', 'hint', 'status'] as const;
  private assertGoalValid(goal: UserGoal): void {
    const values = [goal.calories, goal.protein, goal.fat, goal.carbs];
    const invalid = values.some((value) => !Number.isFinite(value) || value < 0);
    if (invalid) {
      throw new Error('[goalService] Invalid goal values');
    }
    if (!isGoalEnergyConsistent(goal.calories, goal.protein, goal.fat, goal.carbs)) {
      throw new Error('[goalService] Goal energy does not match macros');
    }
  }

  private logSupabaseErrorOnce(context: string, error: unknown): void {
    if (this.saveErrorLogged) return;
    this.saveErrorLogged = true;
    const errorRecord =
      error && typeof error === 'object'
        ? (error as Partial<Record<(typeof this.LOGGED_ERROR_KEYS)[number], unknown>>)
        : {};
    console.warn('[goalService] Supabase error:', {
      context,
      code: errorRecord.code,
      message: errorRecord.message,
      details: errorRecord.details,
      hint: errorRecord.hint,
      status: errorRecord.status,
    });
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
      throw new Error('Пользователь не совпадает с текущей сессией');
    }

    return data.user.id;
  }

  private async getLocalSessionUserId(userId: string): Promise<string | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.user?.id || data.session.user.id !== userId) return null;
    return data.session.user.id;
  }

  // Get user goal from Supabase or localStorage
  async getUserGoal(userId: string, options: { confirmedOnly?: boolean } = {}): Promise<UserGoal | null> {
    const sessionUserId = userId ? await this.getLocalSessionUserId(userId).catch(() => null) : null;
    if (!sessionUserId) {
      if (options.confirmedOnly) throw new Error('diary_goal_unavailable');
      return null;
    }

    let canUseLocalFallback = true;

    // Try Supabase first
    if (supabase) {
      try {
        const sessionUserId = await this.getSessionUserId(userId);
        const { data, error } = await supabase
          .from('user_goals')
          .select('*')
          .eq('user_id', sessionUserId)
          .maybeSingle();

        if (options.confirmedOnly) {
          if (error || (data && ![data.calories, data.protein, data.fat, data.carbs].every(value =>
            (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
            Number.isFinite(Number(value)) && Number(value) >= 0
          ))) throw new Error('diary_goal_unavailable');
        }

        // Игнорируем ошибки 406 (Not Acceptable) и PGRST116 (no rows returned)
        if (error) {
          // PGRST116 = no rows returned - это нормально
          // 406 = Not Acceptable - может быть из-за RLS или других проблем, игнорируем
          if (error.code !== 'PGRST116' && error.code !== 'PGRST406') {
            console.error('[goalService] Supabase error:', error);
          } else {
            // Legitimate "no data" from backend should not be replaced by stale local cache.
            canUseLocalFallback = false;
          }
        } else if (data) {
          const goal: UserGoal = {
            calories: Number(data.calories) || 0,
            protein: Number(data.protein) || 0,
            fat: Number(data.fat) || 0,
            carbs: Number(data.carbs) || 0,
            goal_type: data.goal_type || undefined,
            current_weight: data.current_weight ? Number(data.current_weight) : undefined,
            target_weight: data.target_weight ? Number(data.target_weight) : undefined,
            start_date: data.start_date || undefined,
            end_date: data.end_date || undefined,
            months_to_goal: data.months_to_goal ? Number(data.months_to_goal) : undefined,
            bmr: data.bmr ? Number(data.bmr) : undefined,
            tdee: data.tdee ? Number(data.tdee) : undefined,
            training_place: normalizeGoalTrainingPlace(data.training_place),
            gender: data.gender === 'male' ? 'male' : data.gender === 'female' ? 'female' : undefined,
            age: data.age ? Number(data.age) : undefined,
            height: data.height ? Number(data.height) : undefined,
            lifestyle: data.lifestyle || undefined,
            intensity: data.intensity || undefined,
            updated_at: data.updated_at,
          };
          return goal;
        } else {
          canUseLocalFallback = false;
          return null;
        }
      } catch (err) {
        if (options.confirmedOnly) throw err;
        // Игнорируем ошибки подключения, используем localStorage
        // Не логируем, чтобы не засорять консоль
      }
    }

    if (options.confirmedOnly) throw new Error('diary_goal_unavailable');
    if (!canUseLocalFallback) {
      return null;
    }

    // Fallback to localStorage
    try {
      const stored = localStorage.getItem(`goal_${sessionUserId}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        const calories = Number(parsed.calories);
        const protein = Number(parsed.proteins ?? parsed.protein);
        const fat = Number(parsed.fats ?? parsed.fat);
        const carbs = Number(parsed.carbs);
        const hasValues = [calories, protein, fat, carbs].every((v) => Number.isFinite(v));
        if (hasValues) {
          return {
            calories,
            protein,
            fat,
            carbs,
            goal_type: parsed.goalType || undefined,
            current_weight: parsed.currentWeight ? Number(parsed.currentWeight) : undefined,
            target_weight: parsed.targetWeight ? Number(parsed.targetWeight) : undefined,
            start_date: parsed.startDate || undefined,
            end_date: parsed.endDate || undefined,
            months_to_goal: parsed.monthsToGoal ? Number(parsed.monthsToGoal) : undefined,
            bmr: parsed.bmr ? Number(parsed.bmr) : undefined,
            tdee: parsed.tdee ? Number(parsed.tdee) : undefined,
            training_place: normalizeGoalTrainingPlace(parsed.trainingPlace),
            gender: parsed.gender === 'male' ? 'male' : parsed.gender === 'female' ? 'female' : undefined,
            age: parsed.age ? Number(parsed.age) : undefined,
            height: parsed.height ? Number(parsed.height) : undefined,
            lifestyle: parsed.lifestyle || undefined,
            intensity: parsed.intensity || undefined,
          };
        }
      }
    } catch (error) {
      console.warn('[goalService] localStorage fallback failed:', error);
    }

    return null;
  }

  // Save user goal to Supabase and localStorage
  async saveUserGoal(userId: string, goal: UserGoal, options: { confirmedOnly?: boolean; macrosOnly?: boolean; stagingPremiumContext?:{trainingKind:TrainingKindV19;bodyFat:number|null} } = {}): Promise<GoalSaveResult> {
    let remoteSaved = false;
    let localSaved = false;

    try {
      this.assertGoalValid(goal);
    } catch (error) {
      console.warn('[goalService] Invalid goal values:', error);
      return {
        status: 'failed',
        remoteSaved,
        localSaved,
      };
    }

    const localSessionUserId = await this.getLocalSessionUserId(userId).catch(() => null);
    if (!localSessionUserId) return { status: 'failed', remoteSaved, localSaved };

    // Try to save to Supabase
    if (supabase) {
      try {
        const sessionUserId = await this.getSessionUserId(userId);
        interface UserGoalUpsertPayload {
          user_id: string;
          calories: number;
          protein: number;
          fat: number;
          carbs: number;
          updated_at: string;
          goal_type?: string;
          current_weight?: number;
          target_weight?: number;
          start_date?: string;
          end_date?: string | null;
          months_to_goal?: number;
          bmr?: number;
          tdee?: number;
          training_place?: GoalTrainingPlace;
          gender?: 'male' | 'female';
          age?: number;
          height?: number;
          lifestyle?: string;
          intensity?: string;
          premium_training_kind?:TrainingKindV19;
          premium_body_fat?:number|null;
          premium_goal_policy_revision?:null;
        }

        const payload: UserGoalUpsertPayload = {
          user_id: sessionUserId,
          calories: Math.round(goal.calories),
          protein: goal.protein,
          fat: goal.fat,
          carbs: goal.carbs,
          updated_at: new Date().toISOString(),
        };
        if (goal.goal_type !== undefined) payload.goal_type = goal.goal_type;
        if (goal.current_weight !== undefined) payload.current_weight = goal.current_weight;
        if (goal.target_weight !== undefined) payload.target_weight = goal.target_weight;
        if (goal.start_date !== undefined) payload.start_date = goal.start_date;
        if (goal.end_date !== undefined) payload.end_date = goal.end_date;
        if (goal.months_to_goal !== undefined) payload.months_to_goal = goal.months_to_goal;
        if (goal.bmr !== undefined) payload.bmr = goal.bmr;
        if (goal.tdee !== undefined) payload.tdee = goal.tdee;
        if (goal.training_place !== undefined) payload.training_place = goal.training_place;
        if (goal.gender !== undefined) payload.gender = goal.gender;
        if (goal.age !== undefined) payload.age = goal.age;
        if (goal.height !== undefined) payload.height = goal.height;
        if (goal.lifestyle !== undefined) payload.lifestyle = goal.lifestyle;
        if (goal.intensity !== undefined) payload.intensity = goal.intensity;
        if(options.stagingPremiumContext&&isStagingPremiumGoalEnabledV19()&&!options.macrosOnly){
          const {trainingKind,bodyFat}=options.stagingPremiumContext;
          if(!['none','cardio','strength','mixed'].includes(trainingKind)||(goal.training_place==='none')!==(trainingKind==='none')||bodyFat!==null&&(!Number.isFinite(bodyFat)||bodyFat<=0||bodyFat>=100))throw Error('V19_PROFILE');
          payload.premium_training_kind=trainingKind;payload.premium_body_fat=bodyFat;payload.premium_goal_policy_revision=null;
        }
        const goals = supabase.from('user_goals');
        const write = options.macrosOnly
          ? goals.update({
              calories: payload.calories,
              protein: payload.protein,
              fat: payload.fat,
              carbs: payload.carbs,
              updated_at: payload.updated_at,
            }).eq('user_id', sessionUserId)
          : goals.upsert(payload, { onConflict: 'user_id' });
        const { data: savedGoal, error } = await write.select('user_id').maybeSingle();

        if (error || savedGoal?.user_id !== sessionUserId) {
          this.logSupabaseErrorOnce('user_goals upsert', error ?? new Error('goal_write_unconfirmed'));
        } else {
          remoteSaved = true;
        }

      } catch (err) {
        this.logSupabaseErrorOnce('goalService save connection', err);
      }
    }

    if (!remoteSaved && options.confirmedOnly) {
      return { status: 'failed', remoteSaved, localSaved };
    }

    // Cache confirmed goals; retain legacy fallback only for callers that request it.
    try {
      if (await this.getLocalSessionUserId(userId) !== localSessionUserId) {
        return { status: getGoalSaveStatus(remoteSaved, false), remoteSaved, localSaved: false };
      }
      const existing = localStorage.getItem(`goal_${localSessionUserId}`);
      const parsed = existing ? JSON.parse(existing) : {};
      const updated = {
        ...parsed,
        calories: Math.round(goal.calories).toString(),
        proteins: goal.protein.toString(),
        fats: goal.fat.toString(),
        carbs: goal.carbs.toString(),
        goalType: goal.goal_type ?? parsed.goalType,
        currentWeight: goal.current_weight?.toString() ?? parsed.currentWeight,
        targetWeight: goal.target_weight?.toString() ?? parsed.targetWeight,
        startDate: goal.start_date ?? parsed.startDate,
        endDate: resolveStoredGoalEndDate(goal.end_date, parsed.endDate),
        monthsToGoal: goal.months_to_goal ?? parsed.monthsToGoal,
        bmr: goal.bmr ?? parsed.bmr,
        tdee: goal.tdee ?? parsed.tdee,
        trainingPlace: goal.training_place ?? parsed.trainingPlace ?? 'home',
        gender: goal.gender ?? parsed.gender,
        age: goal.age ?? parsed.age,
        height: goal.height ?? parsed.height,
        lifestyle: goal.lifestyle ?? parsed.lifestyle,
        intensity: goal.intensity ?? parsed.intensity,
      };
      localStorage.setItem(`goal_${localSessionUserId}`, JSON.stringify(updated));
      localSaved = true;
    } catch (error) {
      console.warn('[goalService] Failed to persist local goal cache:', error);
    }

    return {
      status: getGoalSaveStatus(remoteSaved, localSaved),
      remoteSaved,
      localSaved,
    };
  }

}

export const goalService = new GoalService();
