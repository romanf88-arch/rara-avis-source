import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askInTurn } from '../src/ai/chain.js';

const A = { id: 'model-a' };
const B = { id: 'model-b' };
const fail = (extra = {}) => Object.assign(new Error('failed'), extra);

test('the first model that answers is used, and the others are not asked', async () => {
  const asked = [];
  const out = await askInTurn([A, B], async (model) => { asked.push(model.id); return { word: 'joyful' }; });
  assert.deepEqual(out, { answer: { word: 'joyful' }, model: 'model-a' });
  assert.deepEqual(asked, ['model-a']);
});

test('a model that fails is skipped and the next one answers', async () => {
  const asked = [];
  const out = await askInTurn([A, B], async (model) => {
    asked.push(model.id);
    if (model.id === 'model-a') throw fail({ message: 'This model is currently experiencing high demand.' });
    return { word: 'glad' };
  });
  assert.equal(out.model, 'model-b');
  assert.deepEqual(asked, ['model-a', 'model-b']);
});

test('a model that does not answer in time is skipped', async () => {
  const out = await askInTurn([{ ...A, timeoutMs: 20 }, B], (model) => (model.id === 'model-a' ? new Promise(() => {}) : Promise.resolve({ ok: true })));
  assert.equal(out.model, 'model-b');
});

test('the wait for one model is its own limit, or the general one', async () => {
  const started = Date.now();
  await assert.rejects(askInTurn([A], () => new Promise(() => {}), { timeoutMs: 30 }), (error) => error.timeout === true);
  assert.ok(Date.now() - started < 1000);
});

test('when every model refuses for too many requests, the error says so', async () => {
  await assert.rejects(
    askInTurn([A, B], async (model) => { throw fail({ quota: model.id === 'model-a' ? 'minute' : 'day' }); }),
    (error) => error.quota === 'minute',
  );
  await assert.rejects(askInTurn([A, B], async () => { throw fail({ quota: 'day' }); }), (error) => error.quota === 'day');
});

test('when the models fail for different reasons, the error carries no quota mark', async () => {
  await assert.rejects(
    askInTurn([A, B], async (model) => { throw model.id === 'model-a' ? fail({ quota: 'day' }) : fail({ message: 'high demand' }); }),
    (error) => error.quota === undefined && /high demand/.test(error.message),
  );
});

test('each failure is reported to the listener with the model that failed', async () => {
  const seen = [];
  await askInTurn([A, B], async (model) => { if (model.id === 'model-a') throw fail({ message: 'busy' }); return 1; }, { onFail: (model, error) => seen.push(`${model.id}: ${error.message}`) });
  assert.deepEqual(seen, ['model-a: busy']);
});

test('no models gives an error', async () => {
  await assert.rejects(askInTurn([], async () => 1), /no model/i);
});
