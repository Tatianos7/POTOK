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

import { createHash, X509Certificate } from 'node:crypto';
import { assertVerifiedDebugCertificate } from './upgrade-backup-privacy-smoke.mjs';
test('verified APK PEM must match the exact CI debug keystore certificate', () => {
  const cert = `-----BEGIN CERTIFICATE-----
MIIDHzCCAgegAwIBAgIUcALjULKHTfqeeCXgnuSEWZbbMgcwDQYJKoZIhvcNAQEL
BQAwHzEdMBsGA1UEAwwUUE9UT0sgc3ludGhldGljIHRlc3QwHhcNMjYxMjIyMTIw
ODI1WhcNMjYxMjIzMTIwODI1WjAfMR0wGwYDVQQDDBRQT1RPSyBzeW50aGV0aWMg
dGVzdDCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBANw2Q73kR6IoicNd
plf94NW1qHi4BBwGCQX+G7+2JDFPlyHaRukY/kh9vTPUTMNoS8IdGyWlZSTv3dz6
HbQ+4VAwoC7rS2bgH/sAR89PqqDB+rMyrUiESob7+ha68z8cwA1L3UfF4tehdpwt
v1yePfxVbzfoYm+65X2RZ2WkH5WEdBDJunEZH9FvdPKcte9fB/no59kRfSP2mlqq
Y9IMKUssfKE2K/dvSbLL1gtrUL53Gg39t/4rpdSP/25f3YfLITNdpppO5c46gR+O
Jw7K1xxLKtvKhaWFS8ZAXTgU6KHaacYhSiOkcdzrEQX4tmmkjbeMu4cQwDbfObm2
1mCQw+ECAwEAAaNTMFEwHQYDVR0OBBYEFDQS4d2GT9K59LDEihPRc3oEksvMMB8G
A1UdIwQYMBaAFDQS4d2GT9K59LDEihPRc3oEksvMMA8GA1UdEwEB/wQFMAMBAf8w
DQYJKoZIhvcNAQELBQADggEBABM3IZYQ8T1Sn8V2KU/WuKTkcNEJyWIZcs0vkndt
WCQhOgMDrtjyk+nB63Pi2uHNK9oCka8NIAZsRDYRIf31RzXG+DFuJQ9VSQcNCFpG
n9M0gAm6rRG1OI7uZkZxvS8kDastvwybppk0sahyj8l1OhxNJFIyV4JcSFXe5EaJ
+EIonqr9RGzG/nDbHudaY36Zd78D56b3+U11ktV57al76hx3RRCLbsx+lF8+Sa6b
9cB4cjgsljFUqmb7ZZQpDYcfK/pgsi3q8zYvym45i2gmo4OXJZ8sNA+AVIo7zEP9
eZk1YWNf4dn+CNlEwYB/+rW6p29NlRSGR3FnEip4O8ZWKFY=
-----END CERTIFICATE-----`;
  const different = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUDMwUVh6vtwOokAk5jH9f/EsdROUwDQYJKoZIhvcNAQEL
BQAwIzEhMB8GA1UEAwwYRGlmZmVyZW50IHN5bnRoZXRpYyB0ZXN0MB4XDTI2MTIy
MjEyMDgyNVoXDTI2MTIyMzEyMDgyNVowIzEhMB8GA1UEAwwYRGlmZmVyZW50IHN5
bnRoZXRpYyB0ZXN0MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAlAvN
V42CdLieeHkAyhqKCg+vFX3Zm13bFAhiacb9Gyrnknf/o6JGP9FZFqRXXENT1LIG
DxQuTMCM2FFct8Zm9jlDKan2r43Emhl1rITKAiyAAg6NBQKsn6w0ubWCwk8+tSKD
2pUDRLY8zEJMFyYb/4PPGAYk2rjCkcaT80HHc5LPZMSc6UiB7xJDq+r10UNwOS5X
uC2+9CFVEOKd4ICETcXqTkqbaXl9rYURidrkf71UMNccoTWKArJxFnWTjKfznBfT
3OTNVI4XH2sCA6aZ062vsY4R/0YmmaNFjm1DkynpCcT5asU4MqXcp4wQG4A8nwP6
5eYyKZ9D0cPJvF23yQIDAQABo1MwUTAdBgNVHQ4EFgQUSJ8j7MZ3Avr/uGPsSBC3
C9QNTxwwHwYDVR0jBBgwFoAUSJ8j7MZ3Avr/uGPsSBC3C9QNTxwwDwYDVR0TAQH/
BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAeoOggX8KbhRtPeJMkJvlgkKu+3Oh
sn9cv2QEcymfnj9MpAsc+0HCoh6a3qQJnXJL3w/7ez4fSmWfMbZMbxl4lIzGRG3Y
EidZ/0oKE/l3eV3nU47ykJnQIaxDLTtt/dTj3W/heOWBU4WXZTAEliB7UnY46haZ
4lEtqneQ5E3VnzjCUbAksSK1JJ5X3hbvrByE9NrpaqNSwAh2vIVTs0aP/WbywbSV
exTO4DZW3dtZAM73PvoNNL0HbnL5qPrVDfUhwfxZsEkp2L6QaPGi2d+EYOylDsr6
4ZU75dGSJZqavoMmXxgJA9sYqRjjxPOWVJ5fBIZdxLf+5l4hzus14rB7rg==
-----END CERTIFICATE-----`;
  const digest = createHash('sha256').update(new X509Certificate(cert).raw).digest('hex');
  const header = 'Verifies\nNumber of signers: 1\n';
  assert.equal(assertVerifiedDebugCertificate(header + cert,digest),digest);
  assert.equal(assertVerifiedDebugCertificate(header + cert + '\n' + cert,digest),digest);
  for (const invalid of [cert,'Number of signers: 2\n'+cert,header,header+different,header+cert+'\n'+different,header+cert.replace('CERTIFICATE','INVALID')]) {
    assert.throws(() => assertVerifiedDebugCertificate(invalid,digest));
  }
});

test('workflow signs both builds using an explicit dedicated key and preflights before emulation', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/potok-android-upgrade-rehearsal.yml', import.meta.url),'utf8');
  assert.match(workflow,/RUNNER_TEMP\/potok-upgrade-signing\.jks/);
  assert.match(workflow,/for checkout in baseline candidate; do[\s\S]*android\.injected\.signing\.store\.file=\$POTOK_ANDROID_UPGRADE_DEBUG_KEYSTORE/);
  assert.doesNotMatch(workflow,/HOME\/\.android\/debug\.keystore/);
  assert.ok(workflow.indexOf('--verify-only') > 0 && workflow.indexOf('--verify-only') < workflow.indexOf('Allow Android hardware virtualization'));
});
