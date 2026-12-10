import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readWorkoutHistoryEntryBatches,
  readWorkoutHistoryPages,
  WORKOUT_HISTORY_DAY_BATCH_SIZE as batchSize,
  WORKOUT_HISTORY_PAGE_SIZE as pageSize,
} from '../workoutHistoryPagination';

const makeRows = (count: number) => Array.from({ length: count }, (_, i) => ({ id: String(i).padStart(6, '0') }));

test('workout history drains exact and partial pages with a strict cursor', async () => {
  for (const count of [0, pageSize, 1001]) {
    const expected = makeRows(count);
    const cursors: Array<string | null> = [];
    const result = await readWorkoutHistoryPages((after) => {
      cursors.push(after);
      const data = expected.filter((row) => after === null || row.id > after).slice(0, pageSize);
      return Promise.resolve({ data, error: null });
    });
    assert.deepEqual(result, { data: expected, error: null });
    assert.equal(cursors.length, Math.floor(count / pageSize) + 1);
  }
});

test('a later page failure never exposes a partial history', async () => {
  const err = { code: '503', message: 'connection lost' };
  const result = await readWorkoutHistoryPages((after) => Promise.resolve(after === null
    ? { data: makeRows(pageSize), error: null }
    : { data: null, error: err }));
  assert.deepEqual(result, { data: null, error: err });
});

test('repeating the first page is an error, never a successful truncated read', async () => {
  await assert.rejects(() => readWorkoutHistoryPages(() =>
    Promise.resolve({ data: makeRows(pageSize), error: null })), /Не удалось дочитать/);
});

test('long histories use bounded URL batches without skipping workout days', async () => {
  const ids = makeRows(batchSize * 2 + 5).map((row) => row.id);
  const sizes: number[] = [];
  const result = await readWorkoutHistoryEntryBatches(ids, (batch, after) => {
    assert.equal(after, null);
    sizes.push(batch.length);
    return Promise.resolve({ data: batch.map((id) => ({ id })), error: null });
  });
  assert.deepEqual(sizes, [batchSize, batchSize, 5]);
  assert.deepEqual(result.data?.map((row) => row.id), ids);
});
