import test from 'node:test';
import assert from 'node:assert/strict';
import { collectMeasurementHistory, MEASUREMENT_HISTORY_PAGE_SIZE } from '../measurementHistoryPaging';

test('reads all measurement days beyond one page with a bounded cursor', async () => {
  const size = MEASUREMENT_HISTORY_PAGE_SIZE;
  const rows = Array.from({ length: 427 }, (_, n) => ({ id: String(n + 1000) }));
  const cursors: (string | null)[] = [];
  const result = await collectMeasurementHistory(async (cursor) => {
    cursors.push(cursor);
    return { data: rows.filter((row) => cursor === null || row.id > cursor).slice(0, size), error: null };
  });
  assert.deepEqual(result, { data: rows, error: null });
  assert.deepEqual(cursors, [null, rows[size - 1].id, rows[2 * size - 1].id]);
});

test('second-page failure is a read error, with no misleading partial result', async () => {
  const first = Array.from({ length: MEASUREMENT_HISTORY_PAGE_SIZE }, (_, n) => ({ id: String(n) }));
  const error = new Error('test network failure');
  const result = await collectMeasurementHistory(async (cursor) =>
    cursor === null ? { data: first, error: null } : { data: null, error },
  );
  assert.deepEqual(result, { data: null, error });
});

test('duplicate cursors stop instead of looping or corrupting measurement history', async () => {
  const rows = Array.from({ length: MEASUREMENT_HISTORY_PAGE_SIZE }, (_, n) => ({ id: String(n) }));
  await assert.rejects(collectMeasurementHistory(async () => ({ data: rows, error: null })), /invalid_cursor/);
});
