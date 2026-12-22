import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pkg, assertBackupDenied, assertApkPair, assertFreshPrivateStorage } from './upgrade-backup-privacy-smoke.mjs';
test('explicit Android OS denial only, never generic failure or success', () => {
  const denied = 'Package '+pkg+' with result: Backup is not allowed';
  assert.doesNotThrow(() => assertBackupDenied(denied+'\nBackup finished with result: Success'));
  for (const bad of ['', 'Transport error', 'Package '+pkg+' with result: Success', 'Package '+pkg+' with result: Unknown error', 'Package another with result: Backup is not allowed', denied+'\nPackage '+pkg+' with result: Success']) assert.throws(() => assertBackupDenied(bad));
});
test('APK update pair checks distinct bytes, same package/signer and no downgrade', () => {
  const old = { packageName:pkg, signer:'a'.repeat(64),sha:'old',versionCode:1 };
  const next = { ...old, sha:'new',versionCode:2 };
  assert.doesNotThrow(() => assertApkPair(old,next));
  for (const bad of [old, {...next,packageName:'com.potok.fitness'}, {...next,signer:'b'.repeat(64)}, {...next,versionCode:0}]) assert.throws(() => assertApkPair(old,bad));
});
test('fresh install check rejects any residue of private data', () => {
  const fresh = { draft:null,auth:null,pin:null };
  assert.doesNotThrow(() => assertFreshPrivateStorage(fresh));
  for (const key of Object.keys(fresh)) assert.throws(() => assertFreshPrivateStorage({...fresh,[key]:'private'}));
});
import { readFileSync } from 'node:fs';
import { assertCompiledBackupRules } from './upgrade-backup-privacy-smoke.mjs';
test('APK manifest and reconstructed rule validation fail if allowBackup or required exclusions change', () => {
  const source = file => readFileSync(new URL('../../android/app/src/main/'+file, import.meta.url), 'utf8');
  const manifest = source('AndroidManifest.xml'), legacy = source('res/xml/potok_no_backup.xml'), modern = source('res/xml/potok_no_data_transfer.xml');
  assert.doesNotThrow(() => assertCompiledBackupRules(manifest,legacy,modern));
  assert.throws(() => assertCompiledBackupRules(manifest.replace('allowBackup="false"','allowBackup="true"'),legacy,modern));
  assert.throws(() => assertCompiledBackupRules(manifest,legacy,modern.replace('domain="file"','domain="root"')));
  assert.throws(() => assertCompiledBackupRules(manifest,legacy.replace('path="."','path="other"'),modern));
  assert.throws(() => assertCompiledBackupRules(manifest.replace('potok_no_backup','another'),legacy,modern));
});

test('numeric compiled manifest references must resolve to the correct rules in the APK resource table', () => {
  const source = file => readFileSync(new URL('../../android/app/src/main/'+file, import.meta.url), 'utf8');
  const manifest = source('AndroidManifest.xml').replace('@xml/potok_no_backup','@ref/0x7f100002').replace('@xml/potok_no_data_transfer','@ref/0x7f100003');
  const legacy = source('res/xml/potok_no_backup.xml'), modern = source('res/xml/potok_no_data_transfer.xml');
  const table = 'Package name=com.potok.fitness.staging id=7f\n  type xml id=10 entryCount=3\n    resource 0x7f100001 xml/other\n    resource 0x7f100002 xml/potok_no_backup\n    resource 0x7f100003 xml/potok_no_data_transfer PUBLIC\n';
  assert.doesNotThrow(() => assertCompiledBackupRules(manifest,legacy,modern,table));
  for (const bad of ['', table.replace('xml/potok_no_backup','xml/other'), table.replace('0x7f100002','0x7f100004'), table + '    resource 0x7f100002 xml/other\n']) {
    assert.throws(() => assertCompiledBackupRules(manifest,legacy,modern,bad));
  }
  assert.throws(() => assertCompiledBackupRules(manifest.replace('0x7f100002','0x7f100003'),legacy,modern,table));
  assert.throws(() => assertCompiledBackupRules(manifest,legacy,modern.replace('domain="file"','domain="root"'),table));
});
