const normalize = (value) => value.toLowerCase().normalize('NFKC')
  .replace(/самсунг/g, 'samsung').replace(/галакси/g, 'galaxy').replace(/айфон/g, 'iphone')
  .replace(/эппл/g, 'apple').replace(/гб/g, 'gb').replace(/смартфон|smartfon|smartphone/g, '')
  .replace(/(?<!\p{L})(oq|белый|white)(?!\p{L})/gu, 'white')
  .replace(/(?<!\p{L})(qora|чёрный|черный|black)(?!\p{L})/gu, 'black')
  .replace(/[^\p{L}\p{N}/]+/gu, ' ').trim();

function attributes(value) {
  const title = normalize(value);
  const storage = title.match(/\b(32|64|128|256|512|1024)\s*gb\b/)?.[1];
  const ram = title.match(/\b(4|6|8|12|16)\s*\//)?.[1];
  const model = title.match(/\b(?:samsung\s+)?(?:galaxy\s+)?([as]\d{2})(?:\s+(fe|ultra|plus))?\b/) ??
    title.match(/\b(iphone\s+\d{2})(?:\s+(pro\s+max|pro|plus|mini))?\b/);
  const color = title.match(/\b(white|black)\b/)?.[1];
  return { title, model: model ? [model[1], model[2]].filter(Boolean).join(' ') : null, ram, storage, color };
}

function features(a, b) {
  const first = attributes(a);
  const second = attributes(b);
  const comparable = (field) => Boolean(first[field] && second[field]);
  const equal = (field) => Number(comparable(field) && first[field] === second[field]);
  const conflict = (field) => Number(comparable(field) && first[field] !== second[field]);
  const overlap = (left, right) => {
    const one = new Set(left.split(/\s+/));
    const two = new Set(right.split(/\s+/));
    return [...one].filter((word) => two.has(word)).length / new Set([...one, ...two]).size;
  };
  return {
    similarity: overlap(first.title, second.title),
    sameModel: equal('model'), sameStorage: equal('storage'), sameColor: equal('color'),
    conflict: Boolean(conflict('model') || conflict('storage') || conflict('ram') || conflict('color')),
  };
}

// Hand-labeled development pairs. Whole model families are held out below.
const development = [
  ['Samsung Galaxy A55 8/256GB', 'Самсунг Галакси A55 256 ГБ', 1],
  ['Samsung Galaxy A55 8/256GB', 'Samsung Galaxy A55 8/128GB', 0],
  ['Samsung Galaxy A55 8/256GB', 'Samsung Galaxy A54 8/256GB', 0],
  ['Samsung Galaxy A55 8/256GB qora', 'Samsung Galaxy A55 8/256GB белый', 0],
  ['Apple iPhone 14 128GB oq', 'Смартфон Айфон 14 Белый 128 ГБ', 1],
  ['Apple iPhone 14 128GB oq', 'Apple iPhone 14 Plus 128GB oq', 0],
  ['Apple iPhone 14 128GB oq', 'Apple iPhone 14 256GB oq', 0],
  ['Apple iPhone 14 128GB white', 'Apple iPhone 14 128GB oq', 1],
  ['Galaxy S24 Ultra 256GB black', 'Samsung S24 Ultra 256 ГБ черный', 1],
  ['Galaxy S24 Ultra 256GB black', 'Galaxy S24 256GB black', 0],
  ['Galaxy S24 Ultra 256GB black', 'Galaxy S24 Ultra 512GB black', 0],
  ['Samsung Galaxy A35 8/128GB', 'Галакси A35 128 ГБ', 1],
  ['Samsung Galaxy A35 8/128GB', 'Samsung Galaxy A35 6/128GB', 0],
  ['Samsung Galaxy A35 8/128GB', 'Samsung Galaxy A35 8/256GB', 0],
];
const heldOut = [
  ['Samsung Galaxy A56 8/256 GB', 'Самсунг A56 256 ГБ', 1],
  ['Samsung Galaxy A56 8/256 GB', 'Samsung Galaxy A56 8/128 GB', 0],
  ['Samsung Galaxy A56 8/256 GB', 'Samsung Galaxy A57 8/256 GB', 0],
  ['Samsung Galaxy A56 8/256 GB', 'Samsung Galaxy A56 6/256 GB', 0],
  ['Apple iPhone 16 128GB oq', 'Apple iPhone 16 128GB белый', 1],
  ['Apple iPhone 16 128GB oq', 'Apple iPhone 16 128GB black', 0],
  ['Apple iPhone 16 128GB oq', 'Apple iPhone 16 256GB oq', 0],
  ['Apple iPhone 16 128GB oq', 'Apple iPhone 16 Plus 128GB oq', 0],
];

function vector(d) {
  return [1, d.similarity, d.sameModel, d.sameStorage, d.sameColor, Number(d.conflict)];
}
const weights = Array(6).fill(0);
const sigmoid = (values) => 1 / (1 + Math.exp(-values.reduce((s, value, i) => s + value * weights[i], 0)));
const trainingRows = development.map(([a, b, y]) => [vector(features(a, b)), y]);
for (let epoch = 0; epoch < 350; epoch++) {
  for (const [row, y] of trainingRows) {
    const loss = y - sigmoid(row);
    row.forEach((value, index) => { weights[index] += 0.09 * loss * value; });
  }
}

export function matchProducts(a, b) {
  const d = features(a, b);
  const score = sigmoid(vector(d));
  const status = d.conflict ? 'different' :
    d.sameModel && d.sameStorage && score >= 0.55 ? 'likely' : 'uncertain';
  return { status, score, ...d };
}

function benchmark(classify) {
  const counts = { predicted: 0, correct: 0, positives: 0 };
  for (const [a, b, label] of heldOut) {
    if (label) counts.positives++;
    if (!classify(a, b)) continue;
    counts.predicted++;
    counts.correct += label;
  }
  return { ...counts, precision: counts.predicted ? counts.correct / counts.predicted : null,
    recall: counts.correct / counts.positives };
}

export const modelBenchmark = {
  pairs: heldOut.length, training: development.length,
  titleOnly: benchmark((a, b) => features(a, b).similarity >= 0.54),
  attributes: benchmark((a, b) => matchProducts(a, b).status === 'likely'),
};
