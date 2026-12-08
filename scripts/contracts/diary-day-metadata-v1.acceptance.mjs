import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const db = new PGlite();
const owner = randomUUID();
const other = randomUUID();
const today = '2026-12-08';
const yesterday = '2026-12-07';
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('test.uid',true),'')::uuid
    $$;
    insert into auth.users values ('${owner}'), ('${other}');
  `);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261208_diary_day_metadata_v1.sql', import.meta.url), 'utf8'));
  const invoke = async (viewer, action) => {
    await db.exec(viewer ? 'set role authenticated' : 'set role anon');
    try {
      await db.query("select set_config('test.uid',$1,false)", [viewer ?? '']);
      return await action();
    } finally { await db.exec('reset role'); }
  };
  const read = (viewer, user, day = today) => invoke(viewer, async () =>
    (await db.query('select public.potok_diary_metadata_read_v1($1,$2) as data',[user,day])).rows[0].data);
  const write = (viewer,user,field,value,version,op = randomUUID(),day = today) =>
    invoke(viewer, async () => (await db.query(
      'select public.potok_diary_metadata_write_v1($1,$2,$3,$4,$5,$6) as data',
      [user,day,field,JSON.stringify({value}),version,op],
    )).rows[0].data);
  const expectCode = (promise, code) => assert.rejects(promise, error => error.code === code);
  const op = randomUUID();
  await expectCode(read(null,owner),'42501');
  await expectCode(write(null,owner,'water',4,0),'42501');
  await expectCode(write(other,owner,'water',4,0),'42501');
  await expectCode(write(owner,owner,'water',-1,0),'23514');
  assert.deepEqual(await write(owner,owner,'water',4,0,op),{value:4,revision:1});
  assert.deepEqual(await write(owner,owner,'lunch','Овощи',0),{value:'Овощи',revision:1});
  assert.deepEqual(await read(owner,owner), {water:{value:4,revision:1},lunch:{value:'Овощи',revision:1}});
  assert.deepEqual(await read(other,owner),{});
  assert.deepEqual(await read(other,other),{});
  assert.deepEqual(await read(owner,owner,yesterday),{});
  await expectCode(write(owner,owner,'water',8,0),'40001');
  await expectCode(write(owner,owner,'water',8,0,op),'23505');
  assert.deepEqual(await write(owner,owner,'water',0,1),{value:0,revision:2});
  assert.deepEqual(await write(owner,owner,'lunch',null,1),{value:null,revision:2});
  assert.deepEqual(await write(owner,owner,'water',4,0,op),{value:4,revision:1});
  await expectCode(write(owner,owner,'lunch','Импорт старой заметки',0),'40001');
  assert.deepEqual(await read(owner,owner),{water:{value:0,revision:2},lunch:{value:null,revision:2}});
  await expectCode(invoke(owner, () => db.query('select * from potok_diary_metadata_v1.revisions')),'42501');
  console.log('PASS day metadata: ownership, isolated dates and fields, conflict, exact retry, reset and deletion');
} finally { await db.close(); }
