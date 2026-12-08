type AttemptIdentity = {
  owner: string; day: string; meal: string; foodId: string; unit: string; amount: number;
};
type PendingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// A new confirmed submission gets a new identity, even with identical food and
// portion. Transport errors leave the identity intact (including after reload).
export async function saveWithDiaryAddIntent<T>(
  identity: AttemptIdentity,
  save: (operation: string) => Promise<T>,
  storage: PendingStorage = sessionStorage,
): Promise<T> {
  const key = 'potok_diary_add_intent_v1:' + JSON.stringify([
    identity.owner, identity.day, identity.meal, identity.foodId, identity.unit, identity.amount,
  ]);
  let operation = storage.getItem(key);
  if (!operation || !/^diary-add:[0-9a-f-]{36}$/.test(operation)) {
    operation = 'diary-add:' + crypto.randomUUID();
    storage.setItem(key, operation);
  }
  const result = await save(operation);
  if (storage.getItem(key) === operation) storage.removeItem(key);
  return result;
}
