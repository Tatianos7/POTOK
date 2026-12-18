// Offline PostgreSQL rehearsal, not a restore of the actual Supabase schema.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const { POTOK_PGLITE_MODULE: pg, POTOK_PGLITE_TOOLS_MODULE: tools } = process.env;
if (!pg || !tools) throw new Error('See docs/ru-cutover-rehearsal.md for local fixture dependencies');
const { PGlite } = await import(pg);
const { pgDump } = await import(tools);
const source=new PGlite(), target=new PGlite();
try {
  await source.exec(`
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text NOT NULL);
    CREATE TABLE user_profiles(id_user uuid PRIMARY KEY REFERENCES auth.users, first_name text NOT NULL);
    CREATE TABLE meal_entries(user_id uuid REFERENCES auth.users,kcal int NOT NULL);
    CREATE TABLE workout_days(user_id uuid REFERENCES auth.users, minutes int NOT NULL);
    CREATE TABLE measurement_history(user_id uuid REFERENCES auth.users, amount numeric NOT NULL);
    CREATE TABLE storage.objects(bucket_id text,name text,PRIMARY KEY(bucket_id,name));
    INSERT INTO auth.users VALUES ('10000000-0000-4000-8000-000000000001','restore-a@example.invalid'),
      ('10000000-0000-4000-8000-000000000002','restore-b@example.invalid');
    INSERT INTO user_profiles SELECT id, split_part(email,'@',1) FROM auth.users;
    INSERT INTO meal_entries SELECT id,431 FROM auth.users;
    INSERT INTO workout_days SELECT id,42 FROM auth.users;
    INSERT INTO measurement_history SELECT id,72.5 FROM auth.users;
    INSERT INTO storage.objects VALUES ('user-exercise-media','a/workout.png'),('measurements-photos','a/measure.png');
  `);
  const query=`SELECT u.id, u.email, p.first_name, e.kcal, w.minutes, m.amount
    FROM auth.users u JOIN public.user_profiles p ON p.id_user=u.id
    JOIN public.meal_entries e ON e.user_id=u.id JOIN public.workout_days w ON w.user_id=u.id
    JOIN public.measurement_history m ON m.user_id=u.id ORDER BY u.id`;
  const dump=await pgDump({pg:source,args:['--no-owner','--no-privileges']});
  await target.exec((await dump.text()).replace(/^\\(?:un)?restrict[ \t]+[A-Za-z0-9]+[ \t]*$/gm,''));
  const restored=(await target.query(query)).rows;
  assert.equal(restored.length,2);
  assert.deepEqual(restored,(await source.query(query)).rows);
  const files=new Map([['measurements-photos/a/measure.png',Buffer.from('fixture-measure')],['user-exercise-media/a/workout.png',Buffer.from('fixture-workout')]]);
  const copied=new Map();
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const objects=(await target.query('SELECT bucket_id,name FROM storage.objects')).rows;
  assert.equal(objects.length,2);
  for(const {bucket_id,name} of objects) {
    const key=bucket_id+'/'+name;
    assert.ok(!copied.has(key));
    copied.set(key,Buffer.from(files.get(key)));
    assert.equal(sha(copied.get(key)),sha(files.get(key)));
  }
  console.log('PASS synthetic SQL archive, identities, diary and measurement references, and separate file checksums');
} finally { await Promise.all([source.close(),target.close()]); }
