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
  // Upgrade a populated v1 store; only superseded note text may be erased.
  const breakfast = randomUUID();
  await write(owner,owner,'breakfast','История до обновления',0,breakfast);
  await write(owner,owner,'breakfast','Текущая заметка',1);
  await write(owner,owner,'dinner','Заметка в другом дне',0,randomUUID(),yesterday);
  await write(other,other,'lunch','Заметка другого пользователя',0);
  await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261208_diary_note_retention_v1.sql', import.meta.url), 'utf8'));
  const historicalValues = async (viewer, field, day = today) =>
    (await db.query('select value from potok_diary_metadata_v1.revisions where owner_id=$1 and day=$2 and field=$3 order by revision',
      [viewer,day,field])).rows.map(row => row.value);

  assert.deepEqual(await historicalValues(owner,'breakfast'),[null,'Текущая заметка']);
  assert.deepEqual(await historicalValues(owner,'lunch'),[null,null]);
  assert.deepEqual(await historicalValues(owner,'water'),[4,0]);
  assert.deepEqual(await historicalValues(owner,'dinner',yesterday),['Заметка в другом дне']);
  assert.deepEqual(await historicalValues(other,'lunch'),['Заметка другого пользователя']);
  await expectCode(write(owner,owner,'breakfast','История до обновления',0,breakfast),'40001');
  await expectCode(write(owner,owner,'breakfast','Подмена со старого устройства',1),'40001');
  await expectCode(write(other,owner,'breakfast',null,2),'42501');
  await expectCode(read(null,owner),'42501');

  const edit = randomUUID();
  assert.deepEqual(await write(owner,owner,'breakfast','Правка',2,edit),{value:'Правка',revision:3});
  assert.deepEqual(await write(owner,owner,'breakfast','Правка',2,edit),{value:'Правка',revision:3});
  assert.deepEqual(await historicalValues(owner,'breakfast'),[null,null,'Правка']);
  const deletion = randomUUID();
  assert.deepEqual(await write(owner,owner,'breakfast',null,3,deletion),{value:null,revision:4});
  assert.deepEqual(await write(owner,owner,'breakfast',null,3,deletion),{value:null,revision:4});
  await expectCode(write(owner,owner,'breakfast','Правка',2,edit),'40001');
  assert.deepEqual(await historicalValues(owner,'breakfast'),[null,null,null,null]);
  assert.equal((await read(owner,owner)).breakfast.value,null);
  assert.deepEqual(await write(owner,owner,'breakfast','Новая заметка',4),{value:'Новая заметка',revision:5});
  await expectCode(write(owner,owner,'breakfast',null,3,deletion),'40001');
  assert.deepEqual(await historicalValues(owner,'breakfast'),[null,null,null,null,'Новая заметка']);
  assert.deepEqual(await write(owner,owner,'water',4,0,op),{value:4,revision:1});
  assert.equal((await read(owner,owner)).water.value,0);
  console.log('PASS note retention: backfill, edit and delete erase prior text; retry, dates, ACL and water preserved');
  console.log('PASS day metadata: ownership, isolated dates and fields, conflict, exact retry, reset and deletion');
} finally { await db.close(); }
