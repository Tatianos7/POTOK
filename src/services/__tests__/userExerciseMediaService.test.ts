import test from 'node:test';
import assert from 'node:assert/strict';

import {
  USER_EXERCISE_MEDIA_ALLOWED_IMAGE_TYPES,
  USER_EXERCISE_MEDIA_ALLOWED_VIDEO_TYPES,
  USER_EXERCISE_MEDIA_BUCKET,
  USER_EXERCISE_MEDIA_IMAGE_UPLOAD_TIMEOUT_MS,
  USER_EXERCISE_MEDIA_MAX_IMAGE_BYTES,
  USER_EXERCISE_MEDIA_MAX_VIDEO_BYTES,
  USER_EXERCISE_MEDIA_VIDEO_UPLOAD_TIMEOUT_MS,
  UserExerciseMediaService,
  buildUserExerciseMediaStoragePath,
  getUserExerciseMediaErrorDiagnostics,
  getUserExerciseMediaFileKind,
  isExistingStorageObject,
  mapPersistedWorkoutExerciseMediaItems,
  toUserExerciseMediaErrorMessage,
  validateMediaFile,
  type UserExerciseMediaGateway,
} from '../userExerciseMediaService';
import type { UserExerciseMedia } from '../../types/workout';

class FakeUserExerciseMediaGateway implements UserExerciseMediaGateway {
  rows: UserExerciseMedia[] = [];
  uploadedPaths: string[] = [];
  insertedRows: Array<{ user_id: string; exercise_id: string; workout_entry_id?: string | null; workout_date?: string | null; file_path: string; file_type: 'image' | 'video' }> = [];
  uploadShouldHang = false;
  uploadShouldFail = false;
  insertShouldFail = false;
  loseInsertReply = false;
  signedPathsToFail = new Set<string>();
  owner = 'user-1';
  listShouldFail = false;
  failReloadOnly = false;
  hideRowsAfterInsert = false;
  removeShouldFail = false;
  restoredRows: UserExerciseMedia[] = [];
  removedPaths: string[] = [];
  listCalls = 0;

  async getSessionUserId(): Promise<string> {
    return this.owner;
  }

  async listMediaRows(userId: string, workoutEntryId: string): Promise<UserExerciseMedia[]> {
    this.listCalls += 1;
    if (this.listShouldFail) {
      throw new Error('raw list error');
    }
    if (this.failReloadOnly && this.listCalls > 1) {
      throw new Error('raw reload error');
    }
    if (this.hideRowsAfterInsert && this.listCalls > 1) {
      return [];
    }
    return this.rows.filter((row) => row.user_id === userId && row.workout_entry_id === workoutEntryId);
  }

  async listMediaRowsForWorkoutEntries(userId: string, workoutEntryIds: string[]): Promise<UserExerciseMedia[]> {
    if (this.listShouldFail) {
      throw new Error('raw list error');
    }
    return this.rows.filter((row) => row.user_id === userId && Boolean(row.workout_entry_id) && workoutEntryIds.includes(row.workout_entry_id!));
  }

  async uploadFile(path: string): Promise<void> {
    if (this.uploadShouldHang) {
      return new Promise(() => undefined);
    }
    if (this.uploadShouldFail) {
      throw new Error('storage upload failed');
    }
    this.uploadedPaths.push(path);
  }

  async insertMediaRows(rows: Array<{ id: string; user_id: string; exercise_id: string; workout_entry_id?: string | null; workout_date?: string | null; file_path: string; file_type: 'image' | 'video' }>): Promise<UserExerciseMedia[]> {
    if (this.insertShouldFail) {
      throw new Error('raw insert error');
    }
    this.insertedRows.push(...rows);
    const now = '2026-04-13T10:00:00.000Z';
    const insertedRows = rows.filter((row) => !this.rows.some((old) => old.id === row.id)).map((row) => ({
      id: row.id,
        user_id: row.user_id,
        exercise_id: row.exercise_id,
        workout_entry_id: row.workout_entry_id ?? null,
        workout_date: row.workout_date ?? null,
        file_path: row.file_path,
        file_type: row.file_type,
        created_at: now,
    }));
    this.rows.unshift(...insertedRows);
    if (this.loseInsertReply) throw new Error('test server committed, then connection dropped');
    return insertedRows;
  }

  async deleteMediaRow(mediaId: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.id !== mediaId);
  }

  async restoreMediaRow(row: UserExerciseMedia): Promise<void> {
    this.restoredRows.push(row);
    this.rows.unshift(row);
  }

  async createSignedUrl(path: string): Promise<string> {
    if (this.signedPathsToFail.has(path)) throw new Error('missing object');
    return `https://signed.example/${path}`;
  }

  async removeFiles(paths: string[] = []): Promise<void> {
    if (this.removeShouldFail) {
      throw new Error('storage remove failed');
    }
    this.removedPaths.push(...paths);
  }
}

test('saving draft media uploads files and creates user media records', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  const files = [
    new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 }),
    new File(['vid'], 'video.mp4', { type: 'video/mp4', lastModified: 2 }),
  ];

  const items = await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files,
  });

  assert.equal(gateway.uploadedPaths.length, 2);
  assert.equal(gateway.insertedRows.length, 2);
  assert.equal(gateway.insertedRows[0].exercise_id, 'exercise-1');
  assert.equal(items.length, 2);
  assert.match(items[0].previewUrl, /^https:\/\/signed\.example\//);
});

test('persisted workout exercise media is loaded when card opens', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [
    {
      id: 'media-1',
      user_id: 'user-1',
      exercise_id: 'exercise-1',
      workout_entry_id: 'entry-1',
      workout_date: '2026-04-13',
      file_path: 'user-1/exercise-1/file-1.jpg',
      file_type: 'image',
      created_at: '2026-04-13T10:00:00.000Z',
    },
  ];
  const service = new UserExerciseMediaService(gateway);

  const items = await service.listWorkoutExerciseMedia('entry-1');

  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'image');
  assert.equal(items[0].previewUrl, 'https://signed.example/user-1/exercise-1/file-1.jpg');
});

test('saved media remains after closing and reopening workout exercise card', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
  });

  const reopenedItems = await service.listWorkoutExerciseMedia('entry-1');

  assert.equal(reopenedItems.length, 1);
  assert.equal(reopenedItems[0].exercise_id, 'exercise-1');
});

test('saving state always resolves no infinite pending', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.uploadShouldHang = true;
  const service = new UserExerciseMediaService(gateway, { imageUploadTimeoutMs: 25 });

  const startedAt = Date.now();
  await assert.rejects(
    () => service.saveWorkoutExerciseMediaDrafts({
      exerciseId: 'exercise-1',
      workoutEntryId: 'entry-1',
      workoutDate: '2026-04-13',
      files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
    }),
    new Error(toUserExerciseMediaErrorMessage('save')),
  );
  assert.ok(Date.now() - startedAt < 1000);
});

test('video upload gets longer timeout and remains reopen-safe after save', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);

  const saved = await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files: [new File(['vid'], 'video.mp4', { type: 'video/mp4', lastModified: 1 })],
  });

  const reopened = await service.listWorkoutExerciseMedia('entry-1');

  assert.equal(saved.length, 1);
  assert.equal(saved[0].kind, 'video');
  assert.equal(reopened.length, 1);
  assert.equal(reopened[0].kind, 'video');
  assert.equal(USER_EXERCISE_MEDIA_IMAGE_UPLOAD_TIMEOUT_MS, 60000);
  assert.equal(USER_EXERCISE_MEDIA_VIDEO_UPLOAD_TIMEOUT_MS, 180000);
});

test('failed save does not clear draft contract and returns controlled error instead of raw backend text', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.insertShouldFail = true;
  const service = new UserExerciseMediaService(gateway);

  await assert.rejects(
    () => service.saveWorkoutExerciseMediaDrafts({
      exerciseId: 'exercise-1',
      workoutEntryId: 'entry-1',
      workoutDate: '2026-04-13',
      files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
    }),
    new Error('Не удалось сохранить файлы'),
  );
});

test('oversized video returns controlled size error before upload starts', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  const file = new File(['vid'], 'video.mp4', { type: 'video/mp4', lastModified: 1 });
  Object.defineProperty(file, 'size', { configurable: true, value: USER_EXERCISE_MEDIA_MAX_VIDEO_BYTES + 1 });

  await assert.rejects(
    () => service.saveWorkoutExerciseMediaDrafts({
      exerciseId: 'exercise-1',
      workoutEntryId: 'entry-1',
      workoutDate: '2026-04-13',
      files: [file],
    }),
    new Error('Файл слишком большой'),
  );

  assert.equal(gateway.uploadedPaths.length, 0);
  assert.equal(gateway.insertedRows.length, 0);
});

test('validateMediaFile enforces supported image and video contracts', () => {
  assert.deepEqual(USER_EXERCISE_MEDIA_ALLOWED_IMAGE_TYPES, ['image/jpeg', 'image/png', 'image/webp']);
  assert.deepEqual(USER_EXERCISE_MEDIA_ALLOWED_VIDEO_TYPES, ['video/mp4', 'video/quicktime']);

  assert.doesNotThrow(() => validateMediaFile({ type: 'image/jpeg', size: USER_EXERCISE_MEDIA_MAX_IMAGE_BYTES }));
  assert.doesNotThrow(() => validateMediaFile({ type: 'video/mp4', size: USER_EXERCISE_MEDIA_MAX_VIDEO_BYTES }));

  assert.throws(() => validateMediaFile({ type: 'image/gif', size: 1024 }), new Error('Неподдерживаемый формат файла'));
  assert.throws(() => validateMediaFile({ type: 'video/webm', size: 1024 }), new Error('Неподдерживаемый формат файла'));
  assert.throws(() => validateMediaFile({ type: 'image/png', size: USER_EXERCISE_MEDIA_MAX_IMAGE_BYTES + 1 }), new Error('Файл слишком большой'));
});

test('save fails when remote read-after-write cannot verify inserted media', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.failReloadOnly = true;
  const service = new UserExerciseMediaService(gateway);

  await assert.rejects(
    () => service.saveWorkoutExerciseMediaDrafts({
      exerciseId: 'exercise-1',
      workoutEntryId: 'entry-1',
      workoutDate: '2026-04-13',
      files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
    }),
    new Error(toUserExerciseMediaErrorMessage('save')),
  );

  assert.equal(gateway.rows.length, 1);
  assert.equal(gateway.removedPaths.length, 0);
});

test('save fails when read-after-write returns no rows for the workout entry', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.hideRowsAfterInsert = true;
  const service = new UserExerciseMediaService(gateway);

  await assert.rejects(
    () => service.saveWorkoutExerciseMediaDrafts({
      exerciseId: 'exercise-1',
      workoutEntryId: 'entry-1',
      workoutDate: '2026-04-13',
      files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
    }),
    new Error(toUserExerciseMediaErrorMessage('save')),
  );

  assert.equal(gateway.rows.length, 1);
  assert.equal(gateway.removedPaths.length, 0);
});

test('user exercise media helpers keep storage and signed mapping contract stable', async () => {
  const file = new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 });
  const path = buildUserExerciseMediaStoragePath('user-1', 'exercise-1', file);

  assert.equal(USER_EXERCISE_MEDIA_BUCKET, 'user-exercise-media');
  assert.match(path, /^user-1\/exercise-1\/.+\.jpg$/);
  assert.equal(getUserExerciseMediaFileKind(file), 'image');

  const mapped = await mapPersistedWorkoutExerciseMediaItems(
    [{
      id: 'media-1',
      user_id: 'user-1',
      exercise_id: 'exercise-1',
      workout_entry_id: 'entry-1',
      workout_date: '2026-04-13',
      file_path: 'user-1/exercise-1/file-1.jpg',
      file_type: 'image',
      created_at: '2026-04-13T10:00:00.000Z',
    }],
    async () => 'https://signed.example/file-1.jpg',
  );

  assert.equal(mapped[0].previewUrl, 'https://signed.example/file-1.jpg');
});

test('user exercise media diagnostics expose Supabase storage error fields', () => {
  const diagnostics = getUserExerciseMediaErrorDiagnostics({
    code: '42501',
    message: 'new row violates row-level security policy',
    details: 'bucket policy rejected insert',
    hint: 'check storage.objects policy',
    statusCode: 403,
    name: 'StorageApiError',
  });

  assert.deepEqual(diagnostics, {
    code: '42501',
    message: 'new row violates row-level security policy',
    details: 'bucket policy rejected insert',
    hint: 'check storage.objects policy',
    status: 403,
    name: 'StorageApiError',
    cause: null,
  });
});

test('persisted media is available on first reopen after successful save', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);

  await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
  });

  gateway.listShouldFail = true;

  const reopenedItems = await service.listWorkoutExerciseMedia('entry-1');

  assert.equal(reopenedItems.length, 1);
  assert.match(reopenedItems[0].previewUrl, /^https:\/\/signed\.example\//);
});


test('newly saved media stays scoped to its workout entry and does not merge older entry media', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [{
    id: 'media-old',
    user_id: 'user-1',
    exercise_id: 'exercise-1',
    workout_entry_id: 'entry-old',
    workout_date: '2026-04-12',
    file_path: 'user-1/exercise-1/old.jpg',
    file_type: 'image',
    created_at: '2026-04-12T10:00:00.000Z',
  }];
  const service = new UserExerciseMediaService(gateway);

  const saved = await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-new',
    workoutDate: '2026-04-13',
    files: [new File(['img'], 'new.jpg', { type: 'image/jpeg', lastModified: 1 })],
  });

  assert.equal(saved.length, 1);
  assert.match(saved[0].file_path, /new\.|exercise-1\//);

  const reopened = await service.listWorkoutExerciseMedia('entry-new');
  const oldEntry = await service.listWorkoutExerciseMedia('entry-old');
  assert.equal(reopened.length, 1);
  assert.equal(reopened[0].file_path, saved[0].file_path);
  assert.equal(oldEntry.length, 1);
  assert.equal(oldEntry[0].id, 'media-old');
});

test('console-noise-causing load failures are handled safely with cached persisted items', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg', lastModified: 1 })],
  });

  gateway.listShouldFail = true;
  const items = await service.listWorkoutExerciseMedia('entry-1');
  assert.equal(items.length, 1);
});

test('multi-file save keeps both new files inside the same workout entry only', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [{
    id: 'media-old',
    user_id: 'user-1',
    exercise_id: 'exercise-1',
    workout_entry_id: 'entry-old',
    workout_date: '2026-04-12',
    file_path: 'user-1/exercise-1/old.jpg',
    file_type: 'image',
    created_at: '2026-04-12T10:00:00.000Z',
  }];
  const service = new UserExerciseMediaService(gateway);

  await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-new',
    workoutDate: '2026-04-13',
    files: [
      new File(['img-1'], 'new-1.jpg', { type: 'image/jpeg', lastModified: 1 }),
      new File(['img-2'], 'new-2.jpg', { type: 'image/jpeg', lastModified: 2 }),
    ],
  });

  const reopened = await service.listWorkoutExerciseMedia('entry-new');
  const oldEntry = await service.listWorkoutExerciseMedia('entry-old');

  assert.equal(reopened.length, 2);
  assert.equal(oldEntry.length, 1);
  assert.equal(oldEntry[0].id, 'media-old');
});

test('successful persisted delete removes media and it does not return after reopen', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [{
    id: 'media-1',
    user_id: 'user-1',
    exercise_id: 'exercise-1',
    workout_entry_id: 'entry-1',
    workout_date: '2026-04-13',
    file_path: 'user-1/exercise-1/file-1.jpg',
    file_type: 'image',
    created_at: '2026-04-13T10:00:00.000Z',
  }];
  const service = new UserExerciseMediaService(gateway);

  await service.listWorkoutExerciseMedia('entry-1');
  const next = await service.deleteWorkoutExerciseMedia(gateway.rows[0]);
  const reopened = await service.listWorkoutExerciseMedia('entry-1');

  assert.equal(next.length, 0);
  assert.equal(reopened.length, 0);
});

test('failed persisted delete restores db row when storage delete fails', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [{
    id: 'media-1',
    user_id: 'user-1',
    exercise_id: 'exercise-1',
    workout_entry_id: 'entry-1',
    workout_date: '2026-04-13',
    file_path: 'user-1/exercise-1/file-1.jpg',
    file_type: 'image',
    created_at: '2026-04-13T10:00:00.000Z',
  }];
  gateway.removeShouldFail = true;
  const service = new UserExerciseMediaService(gateway);

  await service.listWorkoutExerciseMedia('entry-1');

  await assert.rejects(
    () => service.deleteWorkoutExerciseMedia(gateway.rows[0]),
    new Error('Не удалось удалить файл'),
  );

  assert.equal(gateway.restoredRows.length, 1);
  assert.equal(gateway.rows.length, 1);
  assert.equal(gateway.rows[0].id, 'media-1');
});

test('old legacy media without workout_entry_id is ignored by the new read path', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [{
    id: 'media-legacy',
    user_id: 'user-1',
    exercise_id: 'exercise-1',
    workout_entry_id: null,
    workout_date: '2026-04-12',
    file_path: 'user-1/exercise-1/legacy.jpg',
    file_type: 'image',
    created_at: '2026-04-12T10:00:00.000Z',
  }];
  const service = new UserExerciseMediaService(gateway);

  const items = await service.listWorkoutExerciseMedia('entry-new');

  assert.equal(items.length, 0);
});

test('media read path for progress respects workout_entry binding and does not mix entries', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.rows = [
    {
      id: 'media-1',
      user_id: 'user-1',
      exercise_id: 'exercise-1',
      workout_entry_id: 'entry-1',
      workout_date: '2026-04-13',
      file_path: 'user-1/exercise-1/file-1.jpg',
      file_type: 'image',
      created_at: '2026-04-13T10:00:00.000Z',
    },
    {
      id: 'media-2',
      user_id: 'user-1',
      exercise_id: 'exercise-1',
      workout_entry_id: 'entry-2',
      workout_date: '2026-04-12',
      file_path: 'user-1/exercise-1/file-2.jpg',
      file_type: 'image',
      created_at: '2026-04-12T10:00:00.000Z',
    },
    {
      id: 'media-3',
      user_id: 'user-1',
      exercise_id: 'exercise-1',
      workout_entry_id: 'entry-foreign',
      workout_date: '2026-04-11',
      file_path: 'user-1/exercise-1/file-3.jpg',
      file_type: 'image',
      created_at: '2026-04-11T10:00:00.000Z',
    },
  ];
  const service = new UserExerciseMediaService(gateway);

  const { status, items } = await service.listWorkoutExerciseMediaForEntries(['entry-1', 'entry-2']);
  assert.equal(status, 'complete');

  assert.equal(items.length, 2);
  assert.deepEqual(items.map((item) => item.workout_entry_id), ['entry-1', 'entry-2']);
});

test('committed insert with a lost reply preserves files and a reselected retry is idempotent', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const input = {
    exerciseId: 'exercise-1',
    workoutEntryId: 'entry-1',
    workoutDate: '2026-04-13',
    files: [new File(['same-image-bytes'], 'photo.jpg', { type: 'image/jpeg' })],
  };
  gateway.loseInsertReply = true;
  const first = await new UserExerciseMediaService(gateway).saveWorkoutExerciseMediaDrafts(input);
  assert.equal(first.length, 1);
  assert.equal(gateway.removedPaths.length, 0);
  assert.equal(gateway.rows.length, 1);
  // A fresh service (e.g. after full reload) and newly selected File confirm
  // exactly the same attachment without an additional upload or insert.
  const second = await new UserExerciseMediaService(gateway).saveWorkoutExerciseMediaDrafts({
    ...input, files: [new File(['same-image-bytes'], 'reselected.jpeg', { type: 'image/jpeg' })],
  });
  assert.equal(second[0].id, first[0].id);
  assert.equal(second[0].file_path, first[0].file_path);
  assert.equal(gateway.uploadedPaths.length, 1);
  assert.equal(gateway.insertedRows.length, 1);
});

test('retry after metadata verification is unavailable reconciles without changing saved files', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  gateway.failReloadOnly = true;
  gateway.loseInsertReply = true;
  const input = {
    exerciseId: 'exercise-1', workoutEntryId: 'entry-1',
    files: [new File(['test'], 'photo.png', { type: 'image/png' })],
  };
  await assert.rejects(() => new UserExerciseMediaService(gateway).saveWorkoutExerciseMediaDrafts(input));
  assert.equal(gateway.rows.length, 1);
  assert.deepEqual(gateway.removedPaths, []);
  gateway.failReloadOnly = false;
  const items = await new UserExerciseMediaService(gateway).saveWorkoutExerciseMediaDrafts(input);
  assert.equal(items.length, 1);
  assert.equal(gateway.rows.length, 1);
  assert.equal(gateway.uploadedPaths.length, 1);
});

test('a broken photo link does not hide healthy photos or roll back an attachment save', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const broken: UserExerciseMedia = {
    id: 'legacy-broken', user_id: 'user-1', exercise_id: 'exercise-1',
    workout_entry_id: 'entry-1', workout_date: '2026-04-13',
    file_path: 'user-1/exercise-1/broken.jpg', file_type: 'image', created_at: '2026-04-13T10:00:00Z',
  };
  const old = { ...broken, id: 'legacy-healthy', file_path: 'user-1/exercise-1/healthy.jpg' };
  gateway.rows = [broken, old];
  gateway.signedPathsToFail.add(broken.file_path);
  const service = new UserExerciseMediaService(gateway);
  const album = await service.listWorkoutExerciseMediaForEntries(['entry-1']);
  assert.equal(album.status, 'partial');
  assert.deepEqual(album.items.map((item) => item.id), [old.id]);
  assert.deepEqual((await service.listWorkoutExerciseMedia('entry-1')).map((item) => item.id), [old.id]);
  const saved = await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1', workoutEntryId: 'entry-1',
    files: [new File(['new-image'], 'photo.png', { type: 'image/png' })],
  });
  assert.equal(saved.length, 2);
  assert.equal(gateway.rows.length, 3);
  assert.deepEqual(gateway.removedPaths, []);
});

test('preview-signing failure after confirmed save does not delete the file or metadata', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const sign = gateway.createSignedUrl.bind(gateway);
  gateway.createSignedUrl = async () => { throw new Error('test preview failure'); };
  const service = new UserExerciseMediaService(gateway);
  const input = { exerciseId: 'exercise-1', workoutEntryId: 'entry-1', files: [new File(['photo'], 'a.png', { type: 'image/png' })] };
  assert.deepEqual(await service.saveWorkoutExerciseMediaDrafts(input), []);
  assert.equal(gateway.rows.length, 1);
  assert.deepEqual(gateway.removedPaths, []);
  gateway.createSignedUrl = sign;
  assert.equal((await service.listWorkoutExerciseMedia('entry-1')).length, 1);
});

test('failed file-list does not show another account cached signed URLs', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  await service.saveWorkoutExerciseMediaDrafts({
    exerciseId: 'exercise-1', workoutEntryId: 'entry-1',
    files: [new File(['a'], 'photo.png', { type: 'image/png' })],
  });
  gateway.owner = 'user-2';
  gateway.listShouldFail = true;
  await assert.rejects(() => service.listWorkoutExerciseMedia('entry-1'));
  await assert.rejects(() => service.listWorkoutExerciseMediaForEntries(['entry-1']));
});


test('storage replay recognises documented duplicate errors, not permissions or other conflicts', () => {
  assert.ok(isExistingStorageObject({ code: 'ResourceAlreadyExists', status: 409 }));
  assert.ok(isExistingStorageObject({ status: 409, statusCode: 'Duplicate', message: 'Asset already exists' }));
  assert.ok(isExistingStorageObject({ status: 400, statusCode: '409', message: 'The resource already exists.' }));
  assert.equal(isExistingStorageObject({ status: 409, message: 'storage is in a conflicting state' }), false);
  assert.equal(isExistingStorageObject({ status: 403, message: 'new row violates row-level security policy' }), false);
});

test('same file does not share the upload or attachment between exercises, entries, or owners', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  const input = {
    exerciseId: 'exercise-1', workoutEntryId: 'entry-1',
    files: [new File(['test'], 'photo.png', { type: 'image/png' })],
  };
  const [first] = await service.saveWorkoutExerciseMediaDrafts(input);
  const [second] = await service.saveWorkoutExerciseMediaDrafts({ ...input, workoutEntryId: 'entry-2' });
  const third = (await service.saveWorkoutExerciseMediaDrafts({ ...input, exerciseId: 'exercise-2' }))
    .find((item) => item.exercise_id === 'exercise-2')!;
  gateway.owner = 'user-2';
  const [fourth] = await service.saveWorkoutExerciseMediaDrafts(input);
  assert.equal(new Set([first.id, second.id, third.id, fourth.id]).size, 4);
  assert.equal(new Set([first.file_path, second.file_path, third.file_path, fourth.file_path]).size, 4);
});

test('album fallback is explicitly partial and a fresh retry can confirm the whole album', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const row: UserExerciseMedia = {
    id: 'media-a', user_id: 'user-1', exercise_id: 'exercise-1', workout_entry_id: 'entry-1',
    workout_date: '2026-04-13', file_path: 'user-1/exercise-1/a.jpg', file_type: 'image',
    created_at: '2026-04-13T10:00:00Z',
  };
  gateway.rows = [row, { ...row, id: 'media-b', workout_entry_id: 'entry-2', file_path: 'user-1/exercise-1/b.jpg' }];
  const service = new UserExerciseMediaService(gateway);
  await service.listWorkoutExerciseMedia('entry-1');
  gateway.listShouldFail = true;
  const fallback = await service.listWorkoutExerciseMediaForEntries(['entry-1', 'entry-2']);
  assert.equal(fallback.status, 'partial');
  assert.deepEqual(fallback.items.map((item) => item.id), ['media-a']);
  gateway.listShouldFail = false;
  const refreshed = await service.listWorkoutExerciseMediaForEntries(['entry-1', 'entry-2']);
  assert.equal(refreshed.status, 'complete');
  assert.deepEqual(refreshed.items.map((item) => item.id).sort(), ['media-a', 'media-b']);
});

test('a successful empty album is complete, unlike a failed fetch with no cached pictures', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway);
  assert.deepEqual(await service.listWorkoutExerciseMediaForEntries(['entry-1']), { status: 'complete', items: [] });
  gateway.listShouldFail = true;
  await assert.rejects(() => service.listWorkoutExerciseMediaForEntries(['entry-1']), /Не удалось загрузить/);
});

test('protected workout preview returns metadata for images/videos without signing or prefetching', async () => {
  const gateway = new FakeUserExerciseMediaGateway();
  const service = new UserExerciseMediaService(gateway, { privateMediaPreview: true, privateMediaEnrollment:async()=>true });
  let signed=0;gateway.createSignedUrl=async()=>{signed++;throw Error('must not sign')};
  const items=await service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[
    new File(['image'], 'photo.jpg', {type:'image/jpeg'}),
    new File(['video'], 'video.mp4', {type:'video/mp4'}),
  ]});
  assert.equal(items.length,2);assert.equal(signed,0);
  for(const item of items){assert.equal(item.previewUrl,'');assert.deepEqual(item.privateMediaSelection,{owner:'user-1',mediaId:item.id})}
  const multi=await service.listWorkoutExerciseMediaForEntries(['entry-1']);
  assert.equal(multi.status,'complete');assert.equal(multi.items.length,2);assert.equal(signed,0);
  gateway.listShouldFail=true;
  await assert.rejects(service.listWorkoutExerciseMedia('entry-1'),/Не удалось загрузить сохранённые файлы/);
  await assert.rejects(service.listWorkoutExerciseMediaForEntries(['entry-1']),/Не удалось загрузить сохранённые файлы/);
});

test('protected workout metadata does not return stale data if owner changes during read',async()=>{
 const gateway=new FakeUserExerciseMediaGateway();
 const service=new UserExerciseMediaService(gateway,{privateMediaPreview:true,privateMediaEnrollment:async()=>true});
 await service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[new File(['image'],'photo.jpg',{type:'image/jpeg'})]});
 const read=gateway.listMediaRows.bind(gateway);
 gateway.listMediaRows=async(...args)=>{const rows=await read(...args);gateway.owner='user-2';return rows};
 await assert.rejects(service.listWorkoutExerciseMedia('entry-1'),/Не удалось загрузить сохранённые файлы/);
});

test('protected preview denied or unavailable enrollment fails closed before any metadata or storage access', async()=>{
 for(const enrollment of [async()=>false,async()=>{throw Error('offline')}]) {
  const gateway=new FakeUserExerciseMediaGateway();
  const service=new UserExerciseMediaService(gateway,{privateMediaPreview:true,privateMediaEnrollment:enrollment});
  await assert.rejects(service.listWorkoutExerciseMedia('entry-1'),/Не удалось загрузить сохранённые файлы/);
  await assert.rejects(service.listWorkoutExerciseMediaForEntries(['entry-1']),/Не удалось загрузить сохранённые файлы/);
  await assert.rejects(service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[new File(['image'],'photo.jpg',{type:'image/jpeg'})]}),/Не удалось сохранить файлы/);
  const item:UserExerciseMedia={id:'media-1',user_id:'user-1',exercise_id:'exercise-1',workout_entry_id:'entry-1',workout_date:null,file_path:'user-1/exercise-1/media-1.jpg',file_type:'image',created_at:'2026-12-22'};
  gateway.rows=[item];await assert.rejects(service.deleteWorkoutExerciseMedia(item),/Не удалось удалить файл/);
  assert.equal(gateway.listCalls,0);assert.equal(gateway.uploadedPaths.length,0);assert.equal(gateway.insertedRows.length,0);assert.equal(gateway.removedPaths.length,0);assert.equal(gateway.rows.length,1);
 }
});

test('enrollment lost after successful metadata read cannot expose cached protected album or write pending media',async()=>{
 const gateway=new FakeUserExerciseMediaGateway();let allowed=true;
 const service=new UserExerciseMediaService(gateway,{privateMediaPreview:true,privateMediaEnrollment:async()=>allowed});
 const items=await service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[new File(['img'],'photo.jpg',{type:'image/jpeg'})]});
 assert.equal(items.length,1);
 const read=gateway.listMediaRows.bind(gateway);
 gateway.listMediaRows=async(...args)=>{const rows=await read(...args);allowed=false;return rows};
 await assert.rejects(service.listWorkoutExerciseMedia('entry-1'),/Не удалось загрузить сохранённые файлы/);
 allowed=true;
 await assert.rejects(service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[new File(['second'],'other.jpg',{type:'image/jpeg'})]}),/Не удалось сохранить файлы/);
 assert.equal(gateway.uploadedPaths.length,1);assert.equal(gateway.rows.length,1);
});

test('legacy flag-off does not invoke preview enrollment RPC',async()=>{
 const gateway=new FakeUserExerciseMediaGateway();let calls=0;
 const service=new UserExerciseMediaService(gateway,{privateMediaPreview:false,privateMediaEnrollment:async()=>{calls++;return false}});
 const items=await service.saveWorkoutExerciseMediaDrafts({exerciseId:'exercise-1',workoutEntryId:'entry-1',files:[new File(['img'],'photo.jpg',{type:'image/jpeg'})]});
 assert.match(items[0].previewUrl,/^https:\/\/signed\.example\//);assert.equal(calls,0);
});

test('successor selects explicit per-owner legacy or protected access and refuses stale cached previews',async()=>{
 const gateway=new FakeUserExerciseMediaGateway();
 gateway.rows=[{id:'media-1',user_id:'user-1',exercise_id:'exercise-1',workout_entry_id:'entry-1',workout_date:null,file_path:'user-1/exercise-1/file-1.jpg',file_type:'image',created_at:'2026-04-13T10:00:00Z'}];
 let mode:'legacy'|'protected'|'unavailable'='legacy';
 const service=new UserExerciseMediaService(gateway,{privateMediaMode:async()=>mode});
 const legacy=await service.listWorkoutExerciseMedia('entry-1');assert.match(legacy[0].previewUrl,/^https:\/\/signed.example/);
 mode='protected';const protectedItems=await service.listWorkoutExerciseMedia('entry-1');assert.equal(protectedItems[0].previewUrl,'');assert.equal(protectedItems[0].privateMediaSelection?.owner,'user-1');
 mode='unavailable';await assert.rejects(service.listWorkoutExerciseMedia('entry-1'));
 gateway.listShouldFail=true;mode='legacy';await assert.rejects(service.listWorkoutExerciseMedia('entry-1'));
});
