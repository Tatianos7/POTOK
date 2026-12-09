import test from 'node:test';
import assert from 'node:assert/strict';

import { workoutDayNotesService } from '../workoutDayNotesService';

type NoteRow = { text: string; workout_day_id?: string };

function createSelectClientMock(options: {
  rows?: NoteRow[];
  error?: { code?: string; message?: string } | null;
}) {
  const rows = options.rows ?? [];
  const error = options.error ?? null;

  return {
    auth: {
      getUser: async () => ({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    },
    from(table: string) {
      assert.equal(table, 'workout_day_notes');
      return {
        select(_fields: string) {
          const filters: Record<string, string> = {};
          return {
            eq(field: string, value: string) {
              filters[field] = value;
              return this;
            },
            maybeSingle() {
              assert.deepEqual(filters, {
                user_id: '11111111-1111-4111-8111-111111111111',
                workout_day_id: '22222222-2222-4222-8222-222222222222',
              });
              return Promise.resolve({ data: rows[0] ?? null, error });
            },
          };
        },
      };
    },
  };
}

function createMutationClientMock(options?: {
  upsertError?: { code?: string; message?: string } | null;
  deleteError?: { code?: string; message?: string } | null;
}) {
  const upsertError = options?.upsertError ?? null;
  const deleteError = options?.deleteError ?? null;
  const calls: Array<{ type: 'upsert' | 'delete'; payload?: Record<string, unknown> }> = [];

  return {
    calls,
    auth: {
      getUser: async () => ({
        data: { user: { id: '11111111-1111-4111-8111-111111111111' } },
        error: null,
      }),
    },
    from(table: string) {
      assert.equal(table, 'workout_day_notes');
      return {
        upsert(payload: Record<string, unknown>) {
          calls.push({ type: 'upsert', payload });
          return Promise.resolve({ error: upsertError });
        },
        delete() {
          calls.push({ type: 'delete' });
          return {
            eq(_field: string, _value: string) {
              return {
                eq(_field2: string, _value2: string) {
                  return Promise.resolve({ error: deleteError });
                },
              };
            },
          };
        },
      };
    },
  };
}

test('workout day note save works for WorkoutDay', async () => {
  const service = workoutDayNotesService as any;
  const originalGetSupabaseClient = service.getSupabaseClient;
  const client = createMutationClientMock();

  service.getSupabaseClient = () => client;

  try {
    await workoutDayNotesService.saveNote(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '   Хорошая тренировка, но мало сна   ',
    );

    assert.equal(client.calls.length, 1);
    assert.equal(client.calls[0].type, 'upsert');
    assert.equal(client.calls[0].payload?.text, 'Хорошая тренировка, но мало сна');
    assert.equal(client.calls[0].payload?.workout_day_id, '22222222-2222-4222-8222-222222222222');
  } finally {
    service.getSupabaseClient = originalGetSupabaseClient;
  }
});

test('workout day note delete works for WorkoutDay', async () => {
  const service = workoutDayNotesService as any;
  const originalGetSupabaseClient = service.getSupabaseClient;
  const client = createMutationClientMock();

  service.getSupabaseClient = () => client;

  try {
    await workoutDayNotesService.deleteNote(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    );

    assert.equal(client.calls.length, 1);
    assert.equal(client.calls[0].type, 'delete');
  } finally {
    service.getSupabaseClient = originalGetSupabaseClient;
  }
});

test('no-note read path is safe and does not surface false errors', async () => {
  const service = workoutDayNotesService as any;
  const originalGetSupabaseClient = service.getSupabaseClient;
  const originalConsoleError = console.error;
  const loggedErrors: unknown[] = [];

  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };

  service.getSupabaseClient = () => createSelectClientMock({ rows: [] });

  try {
    const result = await workoutDayNotesService.getNoteByWorkoutDayId(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    );

    assert.equal(result, null);
    assert.equal(loggedErrors.length, 0);
  } finally {
    console.error = originalConsoleError;
    service.getSupabaseClient = originalGetSupabaseClient;
  }
});


test('workout day note load error does not look like an empty note', async () => {
  const service = workoutDayNotesService as any;
  const original = service.getSupabaseClient;
  const failure = { code: '503', message: 'Unavailable' };
  service.getSupabaseClient = () => createSelectClientMock({ error: failure });
  try {
    await assert.rejects(() => workoutDayNotesService.getNoteByWorkoutDayId(
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ), (error) => error === failure);
  } finally {
    service.getSupabaseClient = original;
  }
});

test('scoped workout day note read refuses a different account', async () => {
  const service = workoutDayNotesService as any;
  const original = service.getSupabaseClient;
  service.getSupabaseClient = () => createSelectClientMock({});
  try {
    await assert.rejects(() => workoutDayNotesService.getNoteByWorkoutDayId(
      '33333333-3333-4333-8333-333333333333',
      '22222222-2222-4222-8222-222222222222',
    ), /Аккаунт изменился/);
  } finally {
    service.getSupabaseClient = original;
  }
});
