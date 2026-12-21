import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const profile=readFileSync(new URL('../Profile.tsx',import.meta.url),'utf8');
const editProfile=readFileSync(new URL('../EditProfile.tsx',import.meta.url),'utf8');
test('account deletion remains a user-initiated support request with no false success or secret disclosure',()=>{
 assert.match(profile,/Запросить удаление аккаунта через поддержку/);
 assert.match(profile,/href=\{ACCOUNT_DELETION_MAILTO\}/);
 assert.match(profile,/const ACCOUNT_DELETION_MAILTO = `mailto:\${SUPPORT_EMAIL}\?subject=\${encodeURIComponent\('Удаление аккаунта'\)}`;/);
 assert.match(profile,/Отправка запроса не удаляет аккаунт автоматически/);
 assert.match(profile,/Не отправляйте пароль, PIN, код из письма или фотографии/);
 assert.doesNotMatch(profile,/\bdeleteAccount\(/);
 assert.match(editProfile,/откройте «Данные и права» в профиле/);
 assert.match(editProfile,/Отправка запроса не удаляет аккаунт автоматически/);
 assert.doesNotMatch(editProfile,/\bdeleteAccount\(/);
});
