import { openDatabase } from '../src/database.mjs';
import { makeDemo } from '../src/demo.mjs';

const asOf = process.argv[process.argv.indexOf('--as-of') + 1];
if (!process.argv.includes('--as-of') || !asOf) throw new Error('Pass --as-of YYYY-MM-DD.');
const rows = makeDemo(asOf);
const dateKey = asOf.replaceAll('-', '');
const db = openDatabase('data/demo-' + dateKey + '.sqlite');
if (db.hasData()) {
  console.log('Demo database already exists. It was preserved.');
} else {
  const result = db.import(rows, 'synthetic', asOf + 'T12:00:00Z', { fixture: true });
  if (result.errors.length) throw new Error(JSON.stringify(result.errors.slice(0, 5)));
  db.setRecord('asOf', asOf);
  console.log('Seeded ' + result.inserted + ' fictional-store observations as of ' + asOf + '.');
}
db.close();
