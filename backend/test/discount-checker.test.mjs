import test from 'node:test';
import assert from 'node:assert/strict';
import { discountReceipt } from '../src/discount-checker.mjs';

const row = { offerId: 'one', observedAt: '2026-12-01T09:00:00Z', currency: 'UZS', stock: 'in_stock', payment: 'cash',
  seller: 'shop', variant: '256', attributes: { condition: 'new' }, price: 300000000, reference: 500000000,
  campaignStart: '2026-12-01', campaignSource: 'Seller bulletin' };
const full = Array.from({ length: 30 }, (_, index) => ({ ...row, price: row.reference, observedAt: '2026-11-' +
  String(index + 1).padStart(2, '0') + 'T09:00:00Z' }));

test('confirmation requires 30 comparable days and a documented campaign', () => {
  assert.equal(discountReceipt(row, full).status, 'confirmed');
  assert.equal(discountReceipt(row, full.slice(1)).status, 'insufficient');
  assert.equal(discountReceipt({ ...row, campaignSource: null }, full).reason, 'campaign');
  assert.equal(discountReceipt({ ...row, reference: null }, full).reason, 'no_reference');
});
test('the discount receipt excludes other sellers and configurations', () => {
  const low = { ...full[0], price: 320000000 };
  const r = discountReceipt(row, [low]);
  assert.equal(r.status, 'suspect'); assert.equal(r.advertised, 0.4); assert.equal(r.saving, 0.0625);
  assert.equal(discountReceipt(row, [{ ...low, seller: 'other' }]).status, 'insufficient');
  assert.equal(discountReceipt(row, [{ ...low, variant: '128' }]).status, 'insufficient');
  assert.equal(discountReceipt({ ...row, displayedPercent: 70 }, full).reason, 'percentage');
});
