// Asks the Gemini models in turn until one answers. No DOM, no Firebase.
//
// On Google's free plan a model can be busy ("experiencing high demand"), can leave a request without
// any answer, or can have used up its own allowance while another model still has some. Each model has
// its own limits, so a refusal from one says nothing about the next.

/**
 * send(model) must return a promise of the answer. A model is { id, timeoutMs? }.
 * Resolves to { answer, model: id } from the first model that answers.
 * Rejects with the last error. The error has `quota` ('day' or 'minute') only when every model
 * refused for too many requests: 'minute' if any of them may answer again soon, else 'day'.
 */
export async function askInTurn(models, send, { timeoutMs = 30000, onFail = () => {} } = {}) {
  if (!models || !models.length) throw new Error('No model is configured.');
  const errors = [];
  for (const model of models) {
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`${model.id} did not answer in time.`), { timeout: true })), model.timeoutMs || timeoutMs);
    });
    try {
      const answer = await Promise.race([send(model), limit]);
      return { answer, model: model.id };
    } catch (error) {
      errors.push(error);
      onFail(model, error);
    } finally {
      clearTimeout(timer);
    }
  }
  const last = errors[errors.length - 1];
  const kinds = errors.map((error) => (error && error.quota) || null);
  if (kinds.every(Boolean)) {
    const refused = new Error(last.message);
    refused.quota = kinds.includes('minute') ? 'minute' : 'day';
    throw refused;
  }
  if (last && last.quota) {
    const plain = new Error(last.message);
    if (last.timeout) plain.timeout = true;
    throw plain;
  }
  throw last;
}
