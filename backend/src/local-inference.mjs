const defaultOllamaModel = 'qwen2.5:1.5b-instruct';
const defaultLlamaModel = 'Qwen2.5-1.5B-Instruct-Q4_K_M';

export function localInference(env) {
  const provider = env.BOZORAI_LLAMA_URL ? 'llama.cpp' : 'Ollama';
  const endpoint = env.BOZORAI_LLAMA_URL || env.BOZORAI_OLLAMA_URL;
  const model = provider === 'llama.cpp' ? env.BOZORAI_LLAMA_MODEL || defaultLlamaModel :
    env.BOZORAI_OLLAMA_MODEL || defaultOllamaModel;
  const timeout = Math.max(500, Math.min(90_000, Number(env.BOZORAI_LLM_TIMEOUT_MS || env.BOZORAI_OLLAMA_TIMEOUT_MS) || 30_000));
  const fingerprint = /^[a-f0-9]{64}$/i.test(env.BOZORAI_LLM_SHA256 ?? '') ? env.BOZORAI_LLM_SHA256.toLowerCase() : null;
  const key = env.BOZORAI_LLM_API_KEY;
  let route;
  if (endpoint) {
    const url = new URL(endpoint);
    if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password ||
        url.search || url.hash || url.pathname !== '/') throw new Error('Local model URL must be a loopback HTTP origin.');
    route = new URL(provider === 'llama.cpp' ? '/v1/chat/completions' : '/api/chat', url);
  }
  return {
    status: () => ({ configured: Boolean(route), provider: route ? provider : null, model: route ? model : null, fingerprint, timeout }),
    async chat(schema, messages, tokens = 512) {
      if (!route) throw new Error('Mahalliy model sozlanmagan.');
      const start = performance.now();
      const options = provider === 'llama.cpp' ? { temperature: 0, max_tokens: tokens,
        response_format: { type: 'json_schema', json_schema: { name: 'bozorai_evidence', strict: true, schema } } } :
        { format: schema, options: { temperature: 0, num_predict: tokens } };
      const response = await fetch(route, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
        headers: { 'content-type': 'application/json', ...(key && { authorization: 'Bearer ' + key }) },
        body: JSON.stringify({ model, messages, stream: false, ...options }) });
      if (!response.ok) throw new Error(provider + ' HTTP ' + response.status);
      const output = await response.json();
      const content = provider === 'llama.cpp' ? output.choices?.[0]?.message?.content : output.message?.content;
      if (typeof content !== 'string' || content.length > 30_000) throw new Error('Model javobi noto‘g‘ri.');
      return { model: output.model ?? model, provider, fingerprint, data: JSON.parse(content), milliseconds: performance.now() - start,
        generatedTokens: provider === 'llama.cpp' ? output.usage?.completion_tokens ?? null : output.eval_count ?? null };
    },
  };
}
