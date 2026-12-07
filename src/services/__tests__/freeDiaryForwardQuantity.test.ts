import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeForwardQuantity } from '../freeDiaryForwardCopyV1';

test('planned quantities use a bounded, locale-aware decimal string', () => {
  for (const [raw,normalized] of [
    [' 12,5 ', '12.5'], ['0,5', '0.5'], ['1', '1'], ['0.00000001','0.00000001'],
    ['99999999999999.12345678', '99999999999999.12345678'],
  ]) assert.equal(normalizeForwardQuantity(raw),normalized,raw);
  for (const raw of ['0','00,000','-1','1,2.3','1e3','1 000','', '1.000000001','100000000000000','Infinity']) {
    assert.equal(normalizeForwardQuantity(raw),null,raw);
  }
});
