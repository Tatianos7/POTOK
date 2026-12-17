import { test } from 'node:test';
import assert from 'node:assert/strict';
import { privateOperationDiagnostics } from '../privateOperationDiagnostics';

test('private operation diagnostics keep only allowlisted codes and numerical status', () => {
  const err = {
    code: '23514', status: 400, name: 'Private error',
    message: 'user@example.invalid', details: 'row with a private diary entry',
    hint: 'https://example.invalid/signed?token=redacted', stack: 'private stack',
  };
  assert.deepEqual(privateOperationDiagnostics(err), { code: '23514', status: 400 });
  assert.deepEqual(privateOperationDiagnostics({ code: 'PGRST116' }), { code: 'PGRST116' });
  assert.deepEqual(privateOperationDiagnostics({ code: 'private-token', status: '401' }), {});
  assert.deepEqual(privateOperationDiagnostics({ code: 'abcdef', status: 999 }), {});
  assert.deepEqual(privateOperationDiagnostics('private input'), {});
});
