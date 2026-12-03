import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseInput } from '../src/importer.mjs';
import { evaluate, fit, listing, schemaVersion } from '../src/classifier.mjs';

const fixture = process.argv.includes('--fixture');
const evaluateOnly = process.argv.includes('--evaluate');
const argv = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
if (!fixture && !argv[0]) throw new Error('Pass a human-labeled CSV or use --fixture for the simulated benchmark.');
const source = resolve(fixture ? 'examples/fixture-pair-labels.csv' : argv[0]);
const destination = resolve((fixture ? argv[0] : argv[1]) || (fixture ? 'data/matcher-fixture.json' : 'data/matcher-human.json'));
const csv = readFileSync(source, 'utf8');
const fingerprint = createHash('sha256').update(csv).digest('hex');
const items = parseInput(csv, 'csv', 100_000);
const familySplits = new Map();
const pairKeys = new Set();
const pairs = items.map((row, index) => {
  const { family, split, left_title: leftTitle, right_title: rightTitle, label } = row;
  if (!family || !leftTitle || !rightTitle || !['train', 'validation', 'test'].includes(split) || !['match', 'different'].includes(label)) {
    throw new Error('Invalid labeled row ' + (index + 1));
  }
  if (familySplits.has(family) && familySplits.get(family) !== split) throw new Error('Family leaked across sets: ' + family);
  familySplits.set(family, split);
  const key = [leftTitle, rightTitle].sort().join('\n');
  if (pairKeys.has(key)) throw new Error('Repeated pair in label set.');
  pairKeys.add(key);
  return { family, split, left: listing(leftTitle), right: listing(rightTitle), match: label === 'match' };
});
const split = Object.groupBy(pairs, (row) => row.split);
for (const [name, total] of [['train', 3], ['validation', 2], ['test', 2]]) {
  const entries = split[name] || [];
  if (new Set(entries.map((row) => row.family)).size < total || new Set(entries.map((row) => row.match)).size < 2) {
    throw new Error('Insufficient labels in ' + name + '. Need both classes and at least ' + total + ' distinct product families.');
  }
}
let artifact;
if (evaluateOnly) {
  artifact = JSON.parse(readFileSync(destination, 'utf8'));
  if (artifact.version !== schemaVersion || artifact.datasetSHA256 !== fingerprint || artifact.simulated !== fixture) {
    throw new Error('The artifact and frozen label file are from different runs.');
  }
} else {
  const weights = fit(split.train);
  const candidates = [0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95].map((threshold) => {
    const value = evaluate(split.validation, { threshold, weights });
    return { threshold, ...value };
  }).filter((item) => item.precision !== null).sort((a, b) => b.precision - a.precision || b.recall - a.recall || b.threshold - a.threshold);
  const threshold = candidates[0]?.threshold ?? 0.95;
  artifact = { version: schemaVersion, simulated: fixture, datasetSHA256: fingerprint, weights, threshold,
    origin: fixture ? 'Hand-authored synthetic examples, no merchant validation' : 'Operator-supplied labeled CSV' };
}
const report = { model: artifact.version, simulated: artifact.simulated, trainingPairs: split.train.length, validationPairs: split.validation.length,
  threshold: artifact.threshold, machine: { platform: platform(), release: release(), cpu: cpus()[0]?.model, node: process.version },
  rules: evaluate(split.test), trained: evaluate(split.test, artifact) };
if (!evaluateOnly) {
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, JSON.stringify({ ...artifact, report }, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
