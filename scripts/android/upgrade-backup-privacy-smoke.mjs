import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { installGoalWeightFixture } from './goal-weight-fixture.mjs';

export const pkg = 'com.potok.fitness.staging';
const host = 'android-ci-fixture.invalid';
const owner = '0bdf0804-0bdf-4080-a0bf-08040bdf0804';
const draftKey = 'potok:recipe-analyzer-draft:v1:' + owner;
const authKey = 'sb-' + host.split('.')[0] + '-auth-token';
const pinKey = 'pin_offer_skipped_v2_' + owner;
const transport = 'com.android.localtransport/.LocalTransport';
const run = (binary, ...args) => execFileSync(binary, args, { encoding: 'utf8', timeout: 120_000 }).trim();
const adb = (...args) => run('adb', ...args);

export function assertBackupDenied(output, packageName = pkg) {
  const prefix = 'Package ' + packageName + ' with result: ';
  const statuses = output.split(/\r?\n/).map(x => x.trim())
    .filter(x => x.startsWith(prefix)).map(x => x.slice(prefix.length));
  assert.deepEqual(statuses, ['Backup is not allowed'], 'OS must explicitly deny backup, not merely fail for unrelated reasons: ' + output);
}

export function assertFreshPrivateStorage(value) {
  assert.deepEqual(value, { draft: null, auth: null, pin: null }, 'Fresh installation must not resurrect sensitive local data');
}

export function assertApkPair(oldMeta, newMeta) {
  assert.equal(oldMeta.packageName, pkg, 'Baseline is not the isolated debug package');
  assert.equal(newMeta.packageName, pkg, 'Candidate is not the isolated debug package');
  assert.notEqual(oldMeta.sha, newMeta.sha, 'Upgrade must use distinct APKs');
  assert.match(oldMeta.signer, /^[0-9a-f]{64}$/i);
  assert.equal(newMeta.signer, oldMeta.signer, 'Same debug signer required');
  assert.ok(newMeta.versionCode >= oldMeta.versionCode, 'Unexpected version downgrade');
}

const domains = ['root','file','database','sharedpref','external','device_root','device_file','device_database','device_sharedpref'].sort();
function assertNoExport(xml) {
  assert.doesNotMatch(xml, /<include\b/);
  const excludes = [...xml.matchAll(/<exclude\b([^>]+)\/>/g)].map(m => {
    const domain = m[1].match(/\bdomain="([^"]+)"/)?.[1];
    const path = m[1].match(/\bpath="([^"]+)"/)?.[1];
    assert.equal(path, '.');
    return domain;
  });
  assert.deepEqual(excludes.sort(), domains);
}

function assertBackupReference(app, attribute, expected, resourceTable) {
  const match = app.match(new RegExp('android:' + attribute + '="([^"]+)"'));
  assert.ok(match, 'Missing Android backup resource: ' + attribute);
  const reference = match[1];
  if (/^@(?:[\w.]+:)?xml\//.test(reference)) {
    assert.ok(reference === '@xml/' + expected || reference === '@' + pkg + ':xml/' + expected);
    return;
  }
  // apkanalyzer can emit numeric resource references in a real compiled APK.
  // Resolve each ID through that same APK's table; never accept an arbitrary ID.
  const id = reference.match(/^@(?:ref\/)?(0x[0-9a-f]{8})$/i)?.[1]?.toLowerCase();
  assert.ok(id, 'Invalid Android backup resource reference: ' + attribute);
  const matches = [...resourceTable.matchAll(/^\s*resource (0x[0-9a-f]{8}) (\S+)(?:[ \t].*)?$/gmi)]
    .filter(row => row[1].toLowerCase() === id);
  assert.equal(matches.length, 1, 'Resource ID must resolve unambiguously: ' + attribute);
  assert.equal(matches[0][2], 'xml/' + expected, 'Manifest points to unexpected backup XML');
}

export function assertCompiledBackupRules(manifest, legacy, modern, resourceTable = '') {
  const app = manifest.match(/<application\b[^>]+>/)?.[0] ?? '';
  assert.match(app, /android:allowBackup="false"/);
  assertBackupReference(app, 'fullBackupContent', 'potok_no_backup', resourceTable);
  assertBackupReference(app, 'dataExtractionRules', 'potok_no_data_transfer', resourceTable);
  assert.match(legacy, /<full-backup-content>[\s\S]*<\/full-backup-content>/);
  assertNoExport(legacy);
  for (const tag of ['cloud-backup','device-transfer']) {
    const section = modern.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>'))?.[1];
    assert.ok(section);
    assertNoExport(section);
  }
}

// Use the verified certificate bytes rather than a version-specific textual digest label.
export function assertVerifiedDebugCertificate(output, expectedDigest) {
  const count = output.split(/\r?\n/).map(x => x.trim())
    .filter(x => /^Number of signers:/.test(x));
  assert.deepEqual(count, ['Number of signers: 1'], 'Expected exactly one verified APK signer');
  const certs = [...output.matchAll(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)];
  assert.ok(certs.length > 0, 'APK signer certificate PEM missing');
  const digests = [...new Set(certs.map(cert =>
    createHash('sha256').update(new X509Certificate(cert[0]).raw).digest('hex')))];
  // SDK-range signers may repeat the same certificate; a different key is never accepted.
  assert.deepEqual(digests, [expectedDigest], 'APK is not signed solely by the disposable CI debug certificate');
  return digests[0];
}

function apkMetadata(apk) {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  assert.ok(sdk, 'Android SDK location is required');
  const buildTools = readdirSync(join(sdk, 'build-tools')).filter(v => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a,b) => b.localeCompare(a, undefined, { numeric: true }))[0];
  assert.ok(buildTools, 'No installed Android build tools');
  const binary = tool => join(sdk, 'build-tools', buildTools, tool);
  const manifest = run('apkanalyzer', 'manifest', 'print', apk);
  const resourceTable = execFileSync(binary('aapt2'), ['dump','resources',apk], {encoding:'utf8',timeout:120_000,maxBuffer:16*1024*1024});
  const legacy = run('apkanalyzer','resources','xml','--file','/res/xml/potok_no_backup.xml',apk);
  const modern = run('apkanalyzer','resources','xml','--file','/res/xml/potok_no_data_transfer.xml',apk);
  assertCompiledBackupRules(manifest, legacy, modern, resourceTable);
  const badging = run(binary('aapt'), 'dump', 'badging', apk);
  const cert = run(binary('apksigner'), 'verify', '--verbose', '--print-certs-pem', apk);
  const keystore = process.env.POTOK_ANDROID_UPGRADE_DEBUG_KEYSTORE;
  assert.ok(keystore, 'Dedicated ephemeral debug signing key is required');
  const expectedCert = execFileSync('keytool', ['-exportcert','-keystore',keystore,'-storepass','android','-alias','androiddebugkey'], {timeout:20_000});
  const signer = assertVerifiedDebugCertificate(cert, createHash('sha256').update(expectedCert).digest('hex'));
  const packageName = badging.match(/^package: name='([^']+)'/m)?.[1];
  const versionCode = Number(badging.match(/^package:.*versionCode='(\d+)'/m)?.[1]);
  assert.ok(Number.isInteger(versionCode));
  assert.match(badging, /^application-debuggable$/m, 'Do not test a release-signed APK');
  return { packageName, versionCode, signer, sha: createHash('sha256').update(readFileSync(apk)).digest('hex') };
}

async function waitFor(label, check, ms = 65_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const result = await check(); if (result) return result; } catch (e) { last = e; }
    await delay(350);
  }
  throw new Error('Timed out: ' + label, { cause: last });
}

async function withWebView(callback) {
  adb('shell', 'am', 'start', '-W', '-n', pkg + '/com.potok.fitness.MainActivity');
  const pid = await waitFor('POTOK Android process', () => adb('shell', 'pidof', pkg));
  assert.match(pid, /^\d+$/);
  const port = adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid);
  let ws;
  const pending = new Map();
  let seq = 0;
  try {
    const target = await waitFor('POTOK local WebView', async () => {
      const res = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(3000) });
      return (await res.json()).find(x => x.type === 'page' && new URL(x.url).origin === 'https://localhost' && x.webSocketDebuggerUrl);
    });
    const endpoint = new URL(target.webSocketDebuggerUrl);
    endpoint.host = '127.0.0.1:' + port;
    ws = new WebSocket(endpoint);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebView connection timed out')), 10000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('WebView connection failed')); }, { once: true });
    });
    ws.addEventListener('message', ({ data }) => { const event = JSON.parse(data); pending.get(event.id)?.(event); });
    const command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 10000);
      pending.set(id, event => {
        clearTimeout(timer); pending.delete(id);
        if (event.error) reject(new Error(method + ': ' + event.error.message));
        else resolve(event.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await command('Runtime.evaluate', { expression, returnByValue: true });
      if (result.exceptionDetails) throw new Error('WebView evaluation failed');
      return result.result.value;
    };
    await command('Network.enable');
    await command('Network.setBlockedURLs', { urls: ['https://*.supabase.co/*', 'https://*.invalid/*'] });
    await waitFor('native Android login/app document', () => evaluate("location.origin === 'https://localhost' && document.readyState === 'complete' && window.Capacitor?.getPlatform() === 'android'"));
    return await callback({ command, evaluate });
  } finally {
    ws?.close();
    adb('forward', '--remove', 'tcp:' + port);
  }
}

// Existing CI fixture, but use an RFC-reserved .invalid host and dummy key, not either Supabase environment.
async function useOfflineFixture({command, evaluate}) {
  const fixture = installGoalWeightFixture.toString().replace("endsWith('.supabase.co')", "endsWith('.invalid')");
  assert.notEqual(fixture, installGoalWeightFixture.toString(), 'Fixture interception contract changed');
  await command('Page.enable');
  await command('Page.addScriptToEvaluateOnNewDocument', {
    source: `if (location.origin === 'https://localhost') { (${fixture})(${JSON.stringify(host)}, ${JSON.stringify(owner)}); }`,
  });
  await command('Page.reload', { ignoreCache: true });
  await waitFor('offline owner fixture', () => evaluate('Boolean(window.__potokAndroidGoalFixture)'));
  await waitFor('authenticated recipe analyzer', async () => {
    if (await evaluate("Boolean(document.querySelector('input[placeholder=\"Введите название рецепта\"]') && document.querySelector('textarea'))")) return true;
    if (await evaluate("location.pathname !== '/nutrition/recipe-analyzer'")) {
      await evaluate(`(() => { const state = {...history.state,key: Math.random().toString(36),idx:(history.state?.idx??0)+1}; history.pushState(state,'','/nutrition/recipe-analyzer'); dispatchEvent(new PopStateEvent('popstate',{state})); })()`);
    }
    return false;
  });
}

const readPrivate = evaluate => evaluate(`({ draft:localStorage.getItem(${JSON.stringify(draftKey)}),auth:localStorage.getItem(${JSON.stringify(authKey)}),pin:localStorage.getItem(${JSON.stringify(pinKey)}) })`);
const draftFields = evaluate => evaluate(`({ name:document.querySelector('input[placeholder="Введите название рецепта"]')?.value,ingredients:document.querySelector('textarea')?.value })`);

async function main(oldApk, newApk, verifyOnly = false) {
  assert.ok(oldApk && newApk, 'Pass exact baseline and candidate paths');
  assertApkPair(apkMetadata(oldApk), apkMetadata(newApk));
  console.log('PASS: both debug APKs use the identical dedicated CI signing key and compiled backup exclusions');
  if (verifyOnly) return;
  assert.match(adb('get-serialno'), /^emulator-\d+$/, 'Never run destructive fresh-install tests on a real device');
  assert.equal(adb('shell', 'getprop', 'ro.kernel.qemu'), '1');
  assert.equal(process.env.POTOK_ANDROID_UPGRADE_EMULATOR, '1', 'Explicit disposable emulator opt-in required');
  assert.doesNotMatch(adb('shell', 'pm', 'list', 'packages', pkg), /com\.potok\.fitness\.staging/, 'Start from a fresh disposable emulator, not existing app data');
  // No real backend or backup cloud: fake host/key, disable wireless network, use local transport only.
  adb('shell', 'svc', 'wifi', 'disable');
  adb('shell', 'svc', 'data', 'disable');
  const synthetic = { name:'CI private draft ' + randomUUID(), ingredients:'CI synthetic apple 123 g' };
  try {
    assert.match(adb('install', oldApk), /^Success$/m);
    let original;
    await withWebView(async context => {
      await useOfflineFixture(context);
      const { evaluate } = context;
      for (const [selector,type,value] of [['input[placeholder="Введите название рецепта"]','HTMLInputElement',synthetic.name],['textarea','HTMLTextAreaElement',synthetic.ingredients]]) {
        assert.equal(await evaluate(`(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el)return false; Object.getOwnPropertyDescriptor(${type}.prototype,'value').set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`), true);
      }
      await waitFor('real draft persisted by old app', async () => {
        const state = await readPrivate(evaluate);
        if (!state.draft) return false;
        const value = JSON.parse(state.draft);
        if (value.name !== synthetic.name || value.ingredients !== synthetic.ingredients) return false;
        original = state;
        return true;
      });
      assert.deepEqual(await draftFields(evaluate), synthetic);
      assert.ok(original.auth && original.pin, 'Synthetic session and PIN marker are present before update');
    });
    adb('shell', 'am', 'force-stop', pkg);
    assert.match(adb('install', '-r', newApk), /^Success$/m); // No clear or uninstall between builds.
    await withWebView(async context => {
      const { evaluate } = context;
      assert.equal((await readPrivate(evaluate)).draft, original.draft, 'Draft survives actual in-place APK replacement before fixtures run');
      await useOfflineFixture(context);
      assert.deepEqual(await draftFields(evaluate), synthetic, 'Candidate UI loads pre-update draft; fixture cannot create it');
      assert.equal((await readPrivate(evaluate)).draft, original.draft, 'Candidate read must not rewrite persisted draft');
    });
    console.log('PASS: Android in-place debug upgrade retains synthetic private recipe draft and reads it in the new UI');
    // Do not force-stop here: stopped apps may be independently ineligible for backup.
    assert.match(adb('shell','pidof',pkg), /^\d+$/, 'Candidate must be running when checking backup eligibility');
    const flags = adb('shell','dumpsys','package',pkg).match(/^\s*(?:pkgFlags|flags)=\[([^\]]+)\]/m)?.[1];
    assert.ok(flags, 'Could not verify installed package flags');
    assert.doesNotMatch(flags, /\bALLOW_BACKUP\b/, 'Installed app manifest unexpectedly allows backup');
    adb('shell','bmgr','enable','true');
    assert.match(adb('shell','bmgr','transport',transport), /Selected transport/);
    const selected = adb('shell','bmgr','list','transports').split(/\r?\n/).find(line => line.trim().startsWith('*'));
    assert.equal(selected?.trim().replace(/^\*\s*/, ''), transport, 'Backup destination must be local, not cloud');
    adb('shell','settings','put','secure','backup_local_transport_parameters','is_encrypted=true');
    assertBackupDenied(adb('shell','bmgr','backupnow',pkg));
    console.log('PASS: Android Backup Manager explicitly denied backup to local transport');
    // Mirrors Android CTS allowBackup=false test and official uninstall/reinstall restore path.
    // No old dataset is expected from this denied backup. This does not claim D2D or historical backup restore coverage.
    assert.equal(adb('uninstall',pkg),'Success');
    assert.match(adb('install',newApk), /^Success$/m);
    await withWebView(async ({evaluate}) => {
      await waitFor('fresh login screen', () => evaluate("document.body?.innerText.includes('Вход в аккаунт')"));
      assertFreshPrivateStorage(await readPrivate(evaluate));
      await delay(5000);
      assertFreshPrivateStorage(await readPrivate(evaluate));
    });
    console.log('PASS: OS reinstall/automatic-restore opportunity after denied backup did not resurrect draft/session/PIN marker');
    console.log('NOT VERIFIED: prior existing restore sets, actual Google cloud transport, Android OEM device-to-device migration, release signing or update on user phone.');
  } finally {
    if (adb('shell','pm','list','packages',pkg).split(/\r?\n/).includes('package:'+pkg)) adb('uninstall',pkg);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--verify-only') await main(process.argv[3], process.argv[4], true);
  else await main(process.argv[2], process.argv[3]);
}
