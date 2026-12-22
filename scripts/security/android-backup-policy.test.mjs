import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL('../../android/app/src/main/' + file, import.meta.url), 'utf8');
const expected = ['root', 'file', 'database', 'sharedpref', 'external', 'device_root', 'device_file', 'device_database', 'device_sharedpref'].sort();
function assertNoExport(xml) {
  assert.doesNotMatch(xml, /<include\b/);
  const excludes = [...xml.matchAll(/<exclude\s+domain="([^"]+)"\s+path="([^"]+)"\s*\/>/g)];
  assert.deepEqual(excludes.map(m => m[1]).sort(), expected);
  assert.ok(excludes.every(m => m[2] === '.'));
}
test('Android declares cloud and device privacy policies in manifest', () => {
  const app = read('AndroidManifest.xml').match(/<application\b[^>]+>/)?.[0] ?? '';
  assert.match(app, /android:allowBackup="false"/);
  assert.match(app, /android:fullBackupContent="@xml\/potok_no_backup"/);
  assert.match(app, /android:dataExtractionRules="@xml\/potok_no_data_transfer"/);
});
test('Android 11 and older excludes all app-private backup domains', () => {
  const xml = read('res/xml/potok_no_backup.xml');
  assert.match(xml, /<full-backup-content>[\s\S]*<\/full-backup-content>/);
  assertNoExport(xml);
});
test('Android 12 and newer explicitly exclude cloud and device transfer', () => {
  const xml = read('res/xml/potok_no_data_transfer.xml');
  for (const tag of ['cloud-backup', 'device-transfer']) {
    const section = xml.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'))?.[1];
    assert.ok(section);
    assertNoExport(section);
  }
});
