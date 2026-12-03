import { listingAttributes, normalized, lexicalScore, identityEvidence } from './identity.mjs';

export const schemaVersion = 'lexical-pairs-v1';
const fields = ['brand', 'model', 'network', 'storage', 'ram', 'color', 'condition', 'type', 'gtin', 'part'];
const grams = (text) => {
  const clean = ' ' + normalized(text) + ' ';
  return new Set(Array.from({ length: Math.max(0, clean.length - 2) }, (_, i) => clean.slice(i, i + 3)));
};
export const listing = (title) => ({ title, attributes: listingAttributes(title) });

export function features(left, right) {
  const evidence = identityEvidence(left, right);
  const a = grams(left.title);
  const b = grams(right.title);
  return [1, lexicalScore(left, right), [...a].filter((gram) => b.has(gram)).length / Math.max(1, new Set([...a, ...b]).size),
    ...fields.map((key) => evidence.agreements.includes(key) ? 1 : evidence.conflicts.includes(key) ? -1 : 0)];
}

const sigmoid = (value) => 1 / (1 + Math.exp(-value));
export function score(pair, weights) {
  return sigmoid(features(pair.left, pair.right).reduce((sum, value, index) => sum + value * weights[index], 0));
}

export function assess(left, right, artifact = null) {
  const result = identityEvidence(left, right);
  const rank = artifact ? score({ left, right }, artifact.weights) : lexicalScore(left, right);
  const decisive = ['model', 'network', 'storage', 'type', 'gtin'].some((field) => result.conflicts.includes(field));
  const outcome = decisive || result.conflicts.length ? 'different' :
    result.strong && (!artifact || rank >= artifact.threshold) ? 'exact' : 'review';
  return { outcome, rank, ...result };
}

export function fit(train) {
  const weights = Array(features(train[0].left, train[0].right).length).fill(0);
  const items = train.map((row) => ({ relevant: Number(row.match), features: features(row.left, row.right) }));
  for (let step = 0; step < 600; step++) {
    const gradient = weights.map(() => 0);
    for (const row of items) {
      const estimate = sigmoid(weights.reduce((sum, weight, i) => sum + weight * row.features[i], 0));
      row.features.forEach((value, index) => { gradient[index] += (estimate - row.relevant) * value; });
    }
    weights.forEach((weight, i) => { weights[i] = weight - 0.3 * (gradient[i] / items.length + (i ? 0.015 * weight : 0)); });
  }
  return weights;
}

export function evaluate(pairs, artifact = null) {
  const time = performance.now();
  const evaluated = pairs.map((pair) => ({ pair, outcome: assess(pair.left, pair.right, artifact).outcome }));
  const milliseconds = performance.now() - time;
  const tp = evaluated.filter(({ pair, outcome }) => pair.match && outcome === 'exact').length;
  const fp = evaluated.filter(({ pair, outcome }) => !pair.match && outcome === 'exact').length;
  const relevant = evaluated.filter(({ pair }) => pair.match).length;
  const review = evaluated.filter(({ outcome }) => outcome === 'review').length;
  const error = evaluated.find(({ pair, outcome }) => pair.match !== (outcome === 'exact'));
  return { tp, fp, fn: relevant - tp, precision: tp + fp ? tp / (tp + fp) : null, recall: relevant ? tp / relevant : null,
    review, reviewRate: review / evaluated.length, families: new Set(pairs.map((row) => row.family)).size, pairs: evaluated.length,
    milliseconds, error: error ? { family: error.pair.family, left: error.pair.left.title, right: error.pair.right.title,
      expected: error.pair.match ? 'exact' : 'different', outcome: error.outcome } : null };
}
