import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  MINIMUM_CREATOR_PAYOUT_KES,
  MINIMUM_CREATOR_PAID_SUBSCRIBERS,
  countUniquePaidSubscribers,
  getCreatorPaidSubscribersError,
  getCreatorPayoutAmountError,
  normalizeKenyanMpesaPhone,
  getCreatorPayoutPhoneError,
} from '../src/lib/creatorPayoutRules';

describe('creator payout minimum', () => {
  it('sets the minimum payout to KES 1,000', () => {
    assert.strictEqual(MINIMUM_CREATOR_PAYOUT_KES, 1000);
  });

  it('rejects payout requests below KES 1,000', () => {
    assert.match(getCreatorPayoutAmountError(999) || '', /KES 1,000/);
  });

  it('allows a payout request of exactly KES 1,000', () => {
    assert.strictEqual(getCreatorPayoutAmountError(1000), null);
  });

  it('rejects payout requests greater than the available balance', () => {
    assert.match(getCreatorPayoutAmountError(1500, 1200) || '', /available balance/i);
  });

  it('rejects non-finite or non-positive amounts', () => {
    assert.ok(getCreatorPayoutAmountError(Number.NaN));
    assert.ok(getCreatorPayoutAmountError(0));
    assert.ok(getCreatorPayoutAmountError(-1));
  });
});

describe('creator M-Pesa phone number validation and normalization', () => {
  it('normalizes valid Kenyan 07/01/+254/254 formats to canonical +254XXXXXXXXX', () => {
    assert.strictEqual(normalizeKenyanMpesaPhone('0742351312'), '+254742351312');
    assert.strictEqual(normalizeKenyanMpesaPhone('0742 351 312'), '+254742351312');
    assert.strictEqual(normalizeKenyanMpesaPhone('0112345678'), '+254112345678');
    assert.strictEqual(normalizeKenyanMpesaPhone('742351312'), '+254742351312');
    assert.strictEqual(normalizeKenyanMpesaPhone('112345678'), '+254112345678');
    assert.strictEqual(normalizeKenyanMpesaPhone('254742351312'), '+254742351312');
    assert.strictEqual(normalizeKenyanMpesaPhone('+254742351312'), '+254742351312');
    assert.strictEqual(normalizeKenyanMpesaPhone('+254 (0742) 351-312'), '+254742351312');
  });

  it('rejects short, overly long, empty, or non-Kenyan-mobile numbers', () => {
    assert.strictEqual(normalizeKenyanMpesaPhone(''), null);
    assert.strictEqual(normalizeKenyanMpesaPhone('074235131'), null); // 9 digits with leading 0 (missing digit)
    assert.strictEqual(normalizeKenyanMpesaPhone('07423513123'), null); // 11 digits (extra digit)
    assert.strictEqual(normalizeKenyanMpesaPhone('0812345678'), null); // invalid prefix
    assert.strictEqual(normalizeKenyanMpesaPhone('0201234567'), null); // landline
    assert.strictEqual(normalizeKenyanMpesaPhone('Not specified'), null);
  });

  it('catches typos when M-Pesa confirmation number does not match', () => {
    assert.strictEqual(getCreatorPayoutPhoneError('0742351312', '+254742351312'), null);
    assert.match(
      getCreatorPayoutPhoneError('0742351312', '0742351313') || '',
      /do not match/i
    );
    assert.match(
      getCreatorPayoutPhoneError('0742351312', '') || '',
      /re-enter/i
    );
  });
});

describe('creator minimum 5 real paid subscribers rule', () => {
  it('requires 5 distinct paid subscribers before withdrawal', () => {
    assert.strictEqual(MINIMUM_CREATOR_PAID_SUBSCRIBERS, 5);

    // Same fan paying twice + PPV + self-subscription + pending must NOT reach 5
    const insufficientTxs = [
      { type: 'subscription', status: 'completed', from_user_id: 'fan-1', to_creator_id: 'c-1', gross_amount: 1000 },
      { type: 'subscription', status: 'completed', from_user_id: 'fan-1', to_creator_id: 'c-1', gross_amount: 1000 },
      { type: 'subscription', status: 'completed', from_user_id: 'fan-2', to_creator_id: 'c-1', gross_amount: 1000 },
      { type: 'subscription', status: 'completed', from_user_id: 'c-1', to_creator_id: 'c-1', gross_amount: 1000 },
      { type: 'subscription', status: 'pending', from_user_id: 'fan-3', to_creator_id: 'c-1', gross_amount: 1000 },
      { type: 'ppv', status: 'completed', from_user_id: 'fan-4', to_creator_id: 'c-1', gross_amount: 500 },
      { type: 'tip', status: 'completed', from_user_id: 'fan-5', to_creator_id: 'c-1', gross_amount: 500 },
    ];
    const count = countUniquePaidSubscribers(insufficientTxs, 'c-1');
    assert.strictEqual(count, 2);
    assert.match(getCreatorPaidSubscribersError(count) || '', /at least 5 real paid subscribers/i);
    assert.match(getCreatorPaidSubscribersError(count) || '', /2\/5/);
  });

  it('unlocks withdrawal once 5 distinct paying subscribers exist', () => {
    const validTxs = ['fan-1', 'fan-2', 'fan-3', 'fan-4', 'fan-5'].map((fanId) => ({
      type: 'subscription',
      status: 'completed',
      from_user_id: fanId,
      to_creator_id: 'c-1',
      gross_amount: 500,
    }));
    const count = countUniquePaidSubscribers(validTxs, 'c-1');
    assert.strictEqual(count, 5);
    assert.strictEqual(getCreatorPaidSubscribersError(count), null);
  });
});
