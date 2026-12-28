export type DiaryMealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type DiaryResolverResult =
  | {
      status: 'resolved';
      canonical_food_id: string;
      matched_by:
        | 'existing_canonical_id'
        | 'barcode'
        | 'normalized_name_brand'
        | 'normalized_name_only'
        | 'alias_exact'
        | 'manual_choice';
      confidence?: number | null;
    }
  | {
      status: 'ambiguous';
      canonical_food_id?: null;
      matched_by?: 'candidate_list';
      confidence?: null;
    }
  | {
      status: 'unresolved';
      canonical_food_id?: null;
      matched_by?: 'none';
      confidence?: null;
    };

export interface CreateDiaryEntryRequest {
  user_id: string;
  date: string;
  meal_type: DiaryMealType;
  weight_g: number;
  product_name: string;
  resolver: DiaryResolverResult;
  idempotency_key?: string | null;
  base_unit?: 'g' | 'г';
  display_unit?: string | null;
  display_amount?: number | null;
  calories?: number | null;
  protein?: number | null;
  fat?: number | null;
  carbs?: number | null;
  fiber?: number | null;
}

export interface DiaryFoodRecord {
  id: string;
  canonical_food_id: string | null;
  source: 'core' | 'brand' | 'user';
  created_by_user_id: string | null;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
}

export interface DiaryEntryRecord {
  id: string;
  user_id: string;
  date: string;
  meal_type: DiaryMealType;
  canonical_food_id: string;
  product_name: string;
  weight: number | null;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
  idempotency_key: string | null;
  created_at: string;
  base_unit?: string | null;
  display_unit?: string | null;
  display_amount?: number | null;
  planned?: boolean | null;
  nutrition_event_id?: string | null;
}

export interface DiaryInsertPayload {
  user_id: string;
  date: string;
  meal_type: DiaryMealType;
  canonical_food_id: string;
  product_name: string;
  weight: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
  idempotency_key: string | null;
  base_unit?: string;
  display_unit?: string | null;
  display_amount?: number | null;
  planned?: boolean | null;
}

export interface DiaryRepository {
  findByUserAndIdempotencyKey(userId: string, idempotencyKey: string): Promise<DiaryEntryRecord | null>;
  insert(payload: DiaryInsertPayload): Promise<DiaryEntryRecord>;
}

// The storage adapter must use a single atomic INSERT, not upsert or a loop.
export interface DiaryBasketRepository {
  findByKeys(userId: string, keys: string[]): Promise<DiaryEntryRecord[]>;
  insertAll(payloads: DiaryInsertPayload[]): Promise<DiaryEntryRecord[]>;
}

export interface FoodsRepository {
  findById(foodId: string): Promise<DiaryFoodRecord | null>;
}

export interface DiaryCreateDeps {
  diaryRepo: DiaryRepository;
  foodsRepo: FoodsRepository;
}

export class DiaryCreateServiceError extends Error {
  constructor(
    public readonly code:
      | 'resolver_not_resolved'
      | 'resolver_ambiguous'
      | 'resolver_unresolved'
      | 'canonical_food_not_found'
      | 'canonical_food_not_visible'
      | 'canonical_food_not_root'
      | 'invalid_weight_g'
      | 'invalid_meal_type'
      | 'invalid_date'
      | 'invalid_food_macros'
      | 'idempotency_conflict_payload_mismatch'
      | 'unauthorized_user_scope'
      | 'invalid_basket'
      | 'copy_source_changed'
      | 'copy_same_meal'
      | 'copy_plan_unavailable',
    message: string
  ) {
    super(message);
    this.name = 'DiaryCreateServiceError';
  }
}

export interface CreateDiaryEntryResult {
  entry: DiaryEntryRecord;
  idempotent_replay: boolean;
}

const VALID_MEAL_TYPES: DiaryMealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

function assertValidDate(date: string): void {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date.startsWith('0000-') ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new DiaryCreateServiceError('invalid_date', 'Invalid date format');
  }
}

function assertValidWeight(weightG: number): void {
  if (!Number.isFinite(weightG) || weightG <= 0) {
    throw new DiaryCreateServiceError('invalid_weight_g', 'weight_g must be finite and greater than zero');
  }
}

function assertValidMealType(mealType: string): asserts mealType is DiaryMealType {
  if (!VALID_MEAL_TYPES.includes(mealType as DiaryMealType)) {
    throw new DiaryCreateServiceError('invalid_meal_type', 'Invalid meal type');
  }
}

function assertResolvedResolver(
  resolver: DiaryResolverResult
): asserts resolver is Extract<DiaryResolverResult, { status: 'resolved' }> {
  if (resolver.status === 'ambiguous') {
    throw new DiaryCreateServiceError('resolver_ambiguous', 'Resolver returned ambiguous');
  }
  if (resolver.status === 'unresolved') {
    throw new DiaryCreateServiceError('resolver_unresolved', 'Resolver returned unresolved');
  }
  if (!resolver.canonical_food_id) {
    throw new DiaryCreateServiceError('resolver_not_resolved', 'Resolver must include canonical food id');
  }
}

function assertVisibleCanonicalFood(food: DiaryFoodRecord, authUserId: string): void {
  if (food.canonical_food_id !== food.id) {
    throw new DiaryCreateServiceError('canonical_food_not_root', 'Food must be canonical root');
  }

  const isShared = food.source === 'core' || food.source === 'brand';
  const isOwnedUserFood = food.source === 'user' && food.created_by_user_id === authUserId;

  if (!isShared && !isOwnedUserFood) {
    throw new DiaryCreateServiceError('canonical_food_not_visible', 'Food is not visible to current user');
  }
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// PostgREST numeric values may be strings. Missing/invalid required nutrients
// must reach validation as invalid, never be silently replaced with zero.
export function parseDiaryNutrient(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim()) return Number(value);
  return NaN;
}

export function calculateDiarySnapshot(food: DiaryFoodRecord, weightG: number) {
  assertValidWeight(weightG);
  const macros = [food.calories, food.protein, food.fat, food.carbs];
  if (food.fiber !== null) macros.push(food.fiber);
  if (macros.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new DiaryCreateServiceError('invalid_food_macros', 'Food nutrition must be finite and non-negative');
  }
  const factor = weightG / 100;

  const snapshot = {
    calories: round2(food.calories * factor),
    protein: round2(food.protein * factor),
    fat: round2(food.fat * factor),
    carbs: round2(food.carbs * factor),
    fiber: food.fiber == null ? null : round2(food.fiber * factor),
  };
  if (Object.values(snapshot).some((value) => value !== null && !Number.isFinite(value))) {
    throw new DiaryCreateServiceError('invalid_food_macros', 'Calculated nutrition exceeds the numeric range');
  }
  return snapshot;
}

function matchesSemanticPayload(existing: DiaryEntryRecord, request: CreateDiaryEntryRequest, canonicalFoodId: string): boolean {
  return (
    existing.date === request.date &&
    existing.meal_type === request.meal_type &&
    existing.canonical_food_id === canonicalFoodId &&
    Number(existing.weight) === Number(request.weight_g) &&
    existing.product_name === request.product_name
  );
}

// Match PostgreSQL numeric(8,2) rounding on positive decimal gram values.
const storageWeight = (weight: number): number => Math.round(Number(`${weight}e2`)) / 100;

function validateDiaryRequest(authUserId: string, request: CreateDiaryEntryRequest): void {
  if (authUserId !== request.user_id) {
    throw new DiaryCreateServiceError('unauthorized_user_scope', 'User scope mismatch');
  }

  assertValidDate(request.date);
  assertValidMealType(request.meal_type);
  assertValidWeight(request.weight_g);
  assertResolvedResolver(request.resolver);
}

export async function createDiaryBasket(
  authUserId: string,
  requests: CreateDiaryEntryRequest[],
  deps: { diaryRepo: DiaryBasketRepository; foodsRepo: FoodsRepository },
): Promise<CreateDiaryEntryResult[]> {
  const keys = new Set<string>();
  const first = requests[0];
  if (!first) return [];

  for (const request of requests) {
    validateDiaryRequest(authUserId, request);
    const key = request.idempotency_key;
    const amount = request.display_amount ?? request.weight_g;
    const storedWeight = storageWeight(request.weight_g);
    if (!key || keys.has(key) || request.date !== first.date || request.meal_type !== first.meal_type
      || !(storedWeight > 0 && storedWeight <= 999999.99) || !Number.isFinite(amount) || amount <= 0) {
      throw new DiaryCreateServiceError('invalid_basket', 'Invalid or duplicate basket entry');
    }
    keys.add(key);
  }

  return persistDiaryBatch(authUserId, requests.map((request) => ({
    key: request.idempotency_key!,
    matches: (row) => matchesSemanticPayload(
      row, { ...request, weight_g: storageWeight(request.weight_g) }, request.resolver.canonical_food_id!
    ) && matchesDisplayPortion(row, request.base_unit, request.display_unit, request.display_amount ?? request.weight_g),
    build: () => buildDiaryInsertPayload(authUserId, request, deps.foodsRepo),
  })), deps.diaryRepo);
}

function matchesDisplayPortion(row: DiaryEntryRecord, base: string | null | undefined, unit: string | null | undefined, amount: number): boolean {
  return (row.base_unit ?? 'г') === (base ?? 'г')
    && (row.display_unit ?? 'г') === (unit ?? base ?? 'г')
    && Number(row.display_amount ?? row.weight) === amount;
}

interface DiaryBatchItem {
  key: string;
  matches(row: DiaryEntryRecord): boolean;
  build(): Promise<DiaryInsertPayload>;
}

async function persistDiaryBatch(
  authUserId: string, items: DiaryBatchItem[], diaryRepo: DiaryBasketRepository,
): Promise<CreateDiaryEntryResult[]> {
  if (!items.length) return [];
  const keys = items.map((item) => item.key);
  if (new Set(keys).size !== keys.length) {
    throw new DiaryCreateServiceError('invalid_basket', 'A batch cannot contain duplicate diary keys');
  }

  const readExisting = async () => {
    const rows = await diaryRepo.findByKeys(authUserId, keys);
    const byKey = new Map(rows.map((row) => [row.idempotency_key, row]));
    for (const item of items) {
      const row = byKey.get(item.key);
      if (row && (row.user_id !== authUserId || !item.matches(row))) {
        throw new DiaryCreateServiceError(
          'idempotency_conflict_payload_mismatch', 'The destination already has a different product or portion'
        );
      }
    }
    return byKey;
  };
  const existing = await readExisting();
  const missing = items.filter(({ key }) => !existing.has(key));
  const result = (inserted: Map<string | null, DiaryEntryRecord>, replays: Map<string | null, DiaryEntryRecord>) =>
    items.map(({ key }): CreateDiaryEntryResult => {
      const entry = inserted.get(key) ?? replays.get(key);
      if (!entry || entry.user_id !== authUserId) throw new Error('incomplete_diary_basket_response');
      return { entry, idempotent_replay: !inserted.has(key) };
    });
  if (!missing.length) return result(new Map(), existing);

  const payloads = await Promise.all(missing.map((item) => item.build()));
  try {
    const inserted = await diaryRepo.insertAll(payloads);
    return result(new Map(inserted.map((row) => [row.idempotency_key, row])), existing);
  } catch (writeError) {
    // A concurrent retry or a lost response may have already committed the batch.
    // Never attempt another write here, and never accept a partially matching batch.
    let recovered: Map<string | null, DiaryEntryRecord>;
    try {
      recovered = await readExisting();
    } catch (readError) {
      if (readError instanceof DiaryCreateServiceError) throw readError;
      throw writeError;
    }
    if (recovered.size === items.length) return result(new Map(), recovered);
    throw writeError;
  }
}

export async function copyDiaryEntries(
  authUserId: string,
  source: { date: string; meal: DiaryMealType; ids: readonly string[]; rows: DiaryEntryRecord[] },
  target: { date: string; meal: DiaryMealType; today: string },
  deps: { diaryRepo: DiaryBasketRepository; foodsRepo: FoodsRepository },
): Promise<CreateDiaryEntryResult[]> {
  assertValidDate(source.date);
  assertValidDate(target.date);
  assertValidMealType(source.meal);
  assertValidMealType(target.meal);
  if (source.date === target.date && source.meal === target.meal) {
    throw new DiaryCreateServiceError('copy_same_meal', 'Source and target are the same meal');
  }
  const byId = new Map(source.rows.map((row) => [row.id, row]));
  if (!source.ids.length || new Set(source.ids).size !== source.ids.length) {
    throw new DiaryCreateServiceError('copy_source_changed', 'No unique source entries were selected');
  }
  const planning = target.date > target.today;
  const items = source.ids.map((id): DiaryBatchItem => {
    const row = byId.get(id);
    if (!row || row.user_id !== authUserId || row.date !== source.date || row.meal_type !== source.meal
      || (row.planned === true && !planning)) {
      throw new DiaryCreateServiceError('copy_source_changed', 'Source entry is not in the selected diary meal');
    }
    if (row.nutrition_event_id) throw new DiaryCreateServiceError('copy_source_changed', 'Protected plan fact cannot be copied as a manual product');
    if (planning && !('planned' in row)) {
      throw new DiaryCreateServiceError('copy_plan_unavailable', 'Future planned diary entries are not supported');
    }
    const canonicalId = row.canonical_food_id;
    if (!canonicalId) throw new DiaryCreateServiceError('resolver_not_resolved', 'Source entry has no canonical product');
    const key = `${target.date}:${target.meal}:${canonicalId}`;
    const weight = parseDiaryNutrient(row.weight);
    assertValidWeight(weight);
    const amount = parseDiaryNutrient(row.display_amount ?? weight);
    assertValidWeight(amount);
    const snapshot = {
      calories: parseDiaryNutrient(row.calories), protein: parseDiaryNutrient(row.protein),
      fat: parseDiaryNutrient(row.fat), carbs: parseDiaryNutrient(row.carbs),
      fiber: row.fiber == null ? null : parseDiaryNutrient(row.fiber),
    };
    if (Object.values(snapshot).some((value) => value !== null && (!Number.isFinite(value) || value < 0))) {
      throw new DiaryCreateServiceError('invalid_food_macros', 'Source diary snapshot is invalid');
    }
    return {
      key,
      matches: (existing) => existing.date === target.date && existing.meal_type === target.meal
        && (existing.planned === true) === planning && existing.canonical_food_id === canonicalId
        && existing.product_name === row.product_name && Number(existing.weight) === weight
        && matchesDisplayPortion(existing, row.base_unit, row.display_unit, amount)
        && parseDiaryNutrient(existing.calories) === snapshot.calories
        && parseDiaryNutrient(existing.protein) === snapshot.protein
        && parseDiaryNutrient(existing.fat) === snapshot.fat
        && parseDiaryNutrient(existing.carbs) === snapshot.carbs
        && (existing.fiber == null ? null : parseDiaryNutrient(existing.fiber)) === snapshot.fiber,
      build: async () => {
        const food = await deps.foodsRepo.findById(canonicalId);
        if (!food) throw new DiaryCreateServiceError('canonical_food_not_found', 'Canonical food not found');
        assertVisibleCanonicalFood(food, authUserId);
        return {
          user_id: authUserId, date: target.date, meal_type: target.meal, canonical_food_id: canonicalId,
          product_name: row.product_name, idempotency_key: key,
          weight, ...snapshot, base_unit: row.base_unit ?? 'г',
          display_unit: row.display_unit ?? 'г', display_amount: amount,
          ...('planned' in row ? { planned: planning } : {}),
        };
      },
    };
  });
  return persistDiaryBatch(authUserId, items, deps.diaryRepo);
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: string }).code ?? '').toUpperCase();
  const message = String((error as { message?: string }).message ?? '').toLowerCase();

  return (
    code === '23505' ||
    message.includes('duplicate key value violates unique constraint') ||
    message.includes('unique constraint')
  );
}

export class DiaryCreateService {
  constructor(private readonly deps: DiaryCreateDeps) {}

  async create(authUserId: string, request: CreateDiaryEntryRequest): Promise<CreateDiaryEntryResult> {
    validateDiaryRequest(authUserId, request);

    if (request.idempotency_key) {
      const existing = await this.deps.diaryRepo.findByUserAndIdempotencyKey(request.user_id, request.idempotency_key);
      if (existing) {
        if (!matchesSemanticPayload(existing, request, request.resolver.canonical_food_id!)) {
          throw new DiaryCreateServiceError(
            'idempotency_conflict_payload_mismatch',
            'Existing idempotency key has a different payload'
          );
        }

        return {
          entry: existing,
          idempotent_replay: true,
        };
      }
    }

    const insertPayload = await buildDiaryInsertPayload(authUserId, request, this.deps.foodsRepo);

    let inserted: DiaryEntryRecord;
    try {
      inserted = await this.deps.diaryRepo.insert(insertPayload);
    } catch (error) {
      if (!request.idempotency_key || !isUniqueViolation(error)) {
        throw error;
      }

      const existing = await this.deps.diaryRepo.findByUserAndIdempotencyKey(request.user_id, request.idempotency_key);
      if (!existing) {
        throw error;
      }
      if (!matchesSemanticPayload(existing, request, insertPayload.canonical_food_id)) {
        throw new DiaryCreateServiceError(
          'idempotency_conflict_payload_mismatch',
          'Existing idempotency key has a different payload'
        );
      }

      return {
        entry: existing,
        idempotent_replay: true,
      };
    }

    return {
      entry: inserted,
      idempotent_replay: false,
    };
  }
}

export async function buildDiaryInsertPayload(
  authUserId: string,
  request: CreateDiaryEntryRequest,
  foodsRepo: FoodsRepository
): Promise<DiaryInsertPayload> {
  validateDiaryRequest(authUserId, request);
  assertResolvedResolver(request.resolver);

  const food = await foodsRepo.findById(request.resolver.canonical_food_id);
  if (!food) {
    throw new DiaryCreateServiceError('canonical_food_not_found', 'Canonical food not found');
  }

  assertVisibleCanonicalFood(food, authUserId);

  const snapshot = calculateDiarySnapshot(food, request.weight_g);

  return {
    user_id: request.user_id,
    date: request.date,
    meal_type: request.meal_type,
    canonical_food_id: food.id,
    product_name: request.product_name,
    weight: request.weight_g,
    calories: snapshot.calories,
    protein: snapshot.protein,
    fat: snapshot.fat,
    carbs: snapshot.carbs,
    fiber: snapshot.fiber,
    idempotency_key: request.idempotency_key ?? null,
    base_unit: request.base_unit ?? 'г',
    display_unit: request.display_unit ?? request.base_unit ?? 'г',
    display_amount: request.display_amount ?? request.weight_g,
  };
}
