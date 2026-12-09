export const GOAL_LOSS_INTENSITIES = ['10', '15', '20'] as const;
export const GOAL_TARGET_MAX = 150;
export const GOAL_LOSS_TARGET_MIN = 40;

export const GOAL_TARGET_STEP = 0.1;

// The adult BMI screening floor limits new weight-change targets, not existing goals.
const MIN_TARGET_BMI = 18.5;
const ceilTenth = (value: number) => Math.ceil(value * 10 - 1e-9) / 10;
const floorTenth = (value: number) => Math.floor(value * 10 + 1e-9) / 10;
const formatKg = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });

export const getGoalTargetRange = (goal: 'weight-loss' | 'gain', weight: number, height: number) => {
  if (!Number.isFinite(weight) || weight < 30 || weight > 300 ||
      !Number.isFinite(height) || height < 120 || height > 250) return null;
  const bmiFloor = ceilTenth(MIN_TARGET_BMI * (height / 100) ** 2);
  if (goal === 'weight-loss') {
    const min = Math.max(GOAL_LOSS_TARGET_MIN, bmiFloor);
    const max = Math.min(GOAL_TARGET_MAX, ceilTenth(weight) - GOAL_TARGET_STEP);
    const normalizedMax = floorTenth(max);
    return {
      min, max: normalizedMax, bmiFloor,
      unavailable: min > normalizedMax ? (bmiFloor >= weight
        ? `Для вашего роста нет целевого веса ниже текущего в допустимом диапазоне (от ${formatKg(bmiFloor)} кг). Похудение недоступно.`
        : 'В доступном диапазоне нет целевого веса ниже текущего.') : null,
    };
  }
  const max = floorTenth(Math.min(weight + 30, GOAL_TARGET_MAX));
  const min = Math.max(bmiFloor, Math.min(ceilTenth(weight + 1), max));
  return {
    min, max, bmiFloor,
    unavailable: max <= weight ? 'В доступном диапазоне нет целевого веса выше текущего.'
      : min > max ? `Для вашего роста цель начинается от ${formatKg(bmiFloor)} кг, выше доступного диапазона набора.` : null,
  };
};

export const isGoalTargetStep = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-8;

export type GoalInputGoal = 'weight-loss' | 'maintain' | 'gain';
export type GoalInputLifestyle = 'sedentary' | 'light' | 'moderate' | 'high' | 'very-high';

export interface GoalInputLike {
  age: string;
  weight: string;
  height: string;
  lifestyle: string;
  goal: string;
  targetWeight?: string;
}

export type GoalInputField = keyof GoalInputLike;

export interface GoalValidationResult {
  isValid: boolean;
  errors: Partial<Record<GoalInputField, string>>;
}

const SUPPORTED_LIFESTYLES = new Set<GoalInputLifestyle>([
  'sedentary',
  'light',
  'moderate',
  'high',
  'very-high',
]);

const SUPPORTED_GOALS = new Set<GoalInputGoal>(['weight-loss', 'maintain', 'gain']);

const parseRequiredNumber = (value: string): number | null => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const validateGoalInput = (input: GoalInputLike): GoalValidationResult => {
  const errors: Partial<Record<GoalInputField, string>> = {};

  const age = parseRequiredNumber(input.age);
  if (age === null || age < 18 || age > 100) {
    errors.age = 'Укажите возраст от 18 до 100 лет.';
  }

  const weight = parseRequiredNumber(input.weight);
  if (weight === null || weight < 30 || weight > 300) {
    errors.weight = 'Укажите вес от 30 до 300 кг.';
  }

  const height = parseRequiredNumber(input.height);
  if (height === null || height < 120 || height > 250) {
    errors.height = 'Укажите рост от 120 до 250 см.';
  }

  if (!SUPPORTED_LIFESTYLES.has(input.lifestyle as GoalInputLifestyle)) {
    errors.lifestyle = 'Выберите уровень активности.';
  }

  if (!SUPPORTED_GOALS.has(input.goal as GoalInputGoal)) {
    errors.goal = 'Выберите цель.';
  }

  const targetWeight = parseRequiredNumber(input.targetWeight ?? '');
  if (weight !== null && height !== null && (input.goal === 'weight-loss' || input.goal === 'gain')) {
    const range = getGoalTargetRange(input.goal, weight, height);
    if (range?.unavailable) {
      errors.targetWeight = range.unavailable;
    } else if (range) {
      if (targetWeight !== null && (input.goal === 'weight-loss' ? targetWeight >= weight : targetWeight <= weight)) {
        errors.targetWeight = input.goal === 'weight-loss'
          ? 'Для похудения целевой вес должен быть меньше текущего.'
          : 'Для набора массы целевой вес должен быть больше текущего.';
      } else if (targetWeight !== null && targetWeight < range.bmiFloor) {
        errors.targetWeight = `При вашем росте минимальный целевой вес в калькуляторе: ${formatKg(range.bmiFloor)} кг (ИМТ 18,5).`;
      } else if (targetWeight === null || targetWeight < range.min || targetWeight > range.max) {
        errors.targetWeight = `Выберите целевой вес от ${formatKg(range.min)} до ${formatKg(range.max)} кг.`;
      } else if (!isGoalTargetStep(targetWeight)) {
        errors.targetWeight = 'Укажите целевой вес с точностью до 0,1 кг.';
      }
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
};
