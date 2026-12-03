import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluationMetrics, forecastInput, validatedForecast } from './evidence.mjs';
import { uid } from './importer.mjs';

const checkpoints = JSON.parse(readFileSync(new URL('../models/checkpoints.json', import.meta.url), 'utf8'));
const localPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const dependency = { matching: 'sentence-transformers', forecast: 'chronos-forecasting' };
const message = (error) => String(error?.message ?? error).replace(/[\r\n]/g, ' ').slice(0, 250);
export const cosine = (a, b) => a.reduce((sum, value, index) => sum + value * b[index], 0);

export function createModels(env = process.env) {
  const exe = env.BOZORAI_PYTHON || (existsSync(localPython) ? resolve(localPython) : null);
  const cache = resolve(env.BOZORAI_MODEL_CACHE || 'data/models');
  const device = env.BOZORAI_DEVICE || 'cpu';
  const disable = { matching: env.BOZORAI_ENABLE_BGE === '0', forecast: env.BOZORAI_ENABLE_CHRONOS === '0' };
  const loaded = new Set();
  const errors = {};
  let child, active, installed, pending = 0;
  let queue = Promise.resolve();
  let current = null;

  const downloaded = (key) => {
    const config = checkpoints[key];
    const dir = resolve(cache, key, config.revision);
    try { return existsSync(resolve(dir, '.complete')) && statSync(resolve(dir, 'model.safetensors')).size === config.weight_bytes; }
    catch { return false; }
  };

  function start() {
    child = spawn(exe, ['-u', fileURLToPath(new URL('../models/worker.py', import.meta.url))], {
      env: { ...process.env, BOZORAI_DEVICE: device, BOZORAI_MODEL_CACHE: cache, BOZORAI_MODEL_THREADS: env.BOZORAI_MODEL_THREADS || '4',
        PYTHONIOENCODING: 'utf-8' }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const worker = child;
    worker.stderr.on('data', () => {});
    worker.stdin.on('error', (error) => active?.reject(error));
    function exited(error) {
      if (child !== worker) return;
      child = null;
      loaded.clear();
      if (active) active.reject(error instanceof Error ? error : new Error('Inference worker exited.'));
    }
    worker.on('exit', exited);
    worker.on('error', exited);
    createInterface({ input: worker.stdout }).on('line', (text) => {
      if (!active) return;
      try {
        const output = JSON.parse(text);
        if (output.ok) active.resolve(output.value);
        else active.reject(new Error(output.error || 'Model inference failed.'));
      } catch (error) { active.reject(error); }
    });
  }

  function submit(request) {
    if (!exe) return Promise.reject(new Error('The optional Python environment is not installed.'));
    if (pending >= 4) return Promise.reject(new Error('Model queue is busy. Try again shortly.'));
    pending++;
    const run = queue.then(() => new Promise((resolveTask, rejectTask) => {
      if (!child) start();
      const worker = child;
      const timer = setTimeout(() => {
        rejectTask(new Error('Model request timed out.'));
        if (child === worker) { child = null; loaded.clear(); worker.kill(); }
      }, 120_000);
      active = { resolve: (value) => { clearTimeout(timer); resolveTask(value); },
        reject: (error) => { clearTimeout(timer); rejectTask(error); } };
      worker.stdin.write(JSON.stringify(request) + '\n');
    })).finally(() => { active = null; pending--; });
    queue = run.catch(() => {});
    return run;
  }

  async function discover() {
    if (exe && !installed) installed = await submit({ action: 'status' }).catch(() => ({}));
  }

  function status(key) {
    let value = 'ready';
    if (disable[key]) value = 'disabled';
    else if (!exe || installed && !installed[dependency[key]]) value = 'not_installed';
    else if (!downloaded(key)) value = 'not_downloaded';
    else if (current === key) value = 'running';
    else if (errors[key]) value = 'error';
    return { component: key, checkpoint: checkpoints[key].repo, revision: checkpoints[key].revision, status: value, device,
      version: installed?.[dependency[key]] ?? null, loaded: loaded.has(key), error: errors[key] ?? null };
  }

  async function infer(key, request) {
    await discover();
    const state = status(key);
    if (!['ready', 'error'].includes(state.status)) throw new Error(state.status);
    current = key;
    try {
      const value = await submit(request);
      loaded.add(key);
      delete errors[key];
      return value;
    } catch (error) {
      errors[key] = message(error);
      throw error;
    } finally { current = null; }
  }

  return {
    discover,
    statuses: () => ['matching', 'forecast'].map(status),
    async embed(db, listings) {
      if (listings.length > 96) throw new Error('Choose at most 96 listings per retrieval batch.');
      const keys = listings.map(({ title }) => uid('embedding', checkpoints.matching.revision, title));
      const existing = keys.map((key) => db.record(key));
      const missing = [...new Map(listings.flatMap((item, index) => existing[index] ? [] : [[keys[index], item]])).entries()];
      if (missing.length) {
        const values = await infer('matching', { action: 'embed', texts: missing.map(([, item]) => item.title) });
        if (!Array.isArray(values) || values.length !== missing.length ||
            values.some((v) => !Array.isArray(v) || v.length !== 1024 || v.some((n) => !Number.isFinite(n)))) {
          throw new Error('Unexpected BGE-M3 embeddings.');
        }
        missing.forEach(([key], index) => db.setRecord(key, values[index]));
      }
      return keys.map((key) => db.record(key));
    },
    async forecast(db, offerId, series, current, config) {
      const prepared = forecastInput(series, config);
      if (!prepared.enough) return { status: 'insufficient_history', count: prepared.recent.length,
        required: config.minimumForecastDays, engine: null };
      await discover();
      const model = status('forecast');
      const last = prepared.recent.at(-1);
      const key = uid('forecast-v1', offerId, model.revision, prepared.horizon, prepared.recent.map((entry) => [entry.day, entry.price]));
      const previous = db.record(key);
      if (previous) return { ...previous, cached: true };
      const numbers = prepared.recent.map(({ price }) => price);
      if (!['ready', 'error'].includes(model.status)) return { status: 'model_unavailable',
        engine: 'Last observed price baseline', reason: model.status, count: numbers.length, cutoff: last.observedAt,
        baseline: last.price, points: validatedForecast(Array.from({ length: prepared.horizon }, () => Array(3).fill(last.price)), prepared)
          .map(({ day, p50 }) => ({ day, p50 })), provenance: current.provenance };

      const testable = numbers.length >= config.minimumForecastDays + prepared.horizon;
      const tests = testable ? numbers.slice(-prepared.horizon) : [];
      const training = testable ? numbers.slice(0, -prepared.horizon) : [];
      try {
        const [prediction, test] = await infer('forecast', { action: 'forecast', horizon: prepared.horizon,
          series: testable ? [numbers, training] : [numbers] });
        const points = validatedForecast(prediction, prepared);
        const testPoints = testable ? validatedForecast(test, { ...prepared, recent: prepared.recent.slice(0, -prepared.horizon) }) : [];
        const result = { status: 'ready', engine: model.checkpoint, revision: model.revision, provenance: current.provenance,
          device, generatedAt: new Date().toISOString(), cutoff: last.observedAt, horizon: prepared.horizon, count: numbers.length,
          preprocessing: 'Consecutive Tashkent daily medians, no imputation, up to 128 days.',
          points, baseline: last.price, backtest: testable ? {
            cutoff: prepared.recent.at(-prepared.horizon - 1).day,
            model: evaluationMetrics(tests, testPoints.map(({ p50 }) => p50)),
            naive: evaluationMetrics(tests, tests.map(() => training.at(-1))), count: tests.length,
          } : null };
        db.setRecord(key, result);
        return result;
      } catch (error) {
        return { status: 'error', engine: model.checkpoint, reason: message(error), count: numbers.length,
          cutoff: last.observedAt, provenance: current.provenance };
      }
    },
    close() { child?.kill(); },
  };
}
