let groqRetryAfter = 0;

// Deliberately static: never forward dashboard context, conversation, or identifiers
// to free external fallbacks, even when a user puts private data in a question.
const generalAdvicePrompt = 'En español, da orientación general breve para supervisar ventas, inventario y equipo en una tienda. No dispones de datos de ninguna empresa. No inventes cifras, resultados ni diagnósticos. Usa dos puntos: RECOMENDACIÓN y PRÓXIMO PASO. Propón revisar indicadores comparables antes de decidir acciones.';
const generalNotice = 'Orientación general de respaldo: no se han enviado ni analizado los datos internos de esta vista.\n\n';

export async function commercialAdviceCompletion({ prompt, groqKey, env = process.env, fetcher = fetch, now = Date.now }) {
  const geminiKey = env.GEMINI_API_KEY?.trim();
  const routerKey = env.OPENROUTER_API_KEY?.trim();
  const hasBackup = Boolean(geminiKey || routerKey);
  const signal = AbortSignal.timeout(hasBackup ? 7000 : 22000);
  if (groqKey && (!hasBackup || now() >= groqRetryAfter)) {
    const models = [...new Set([env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b',
      ...(env.GROQ_FALLBACK_MODELS || 'openai/gpt-oss-20b,qwen/qwen3.8-27b').split(',').map(value => value.trim()).filter(Boolean)])];
    for (const model of models) {
      try {
        const response = await fetcher('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST', signal, headers: { Authorization: `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, temperature: 0.15, max_tokens: 900, messages: prompt }),
        });
        if (response.ok) {
          const answer = (await response.json()).choices?.[0]?.message?.content?.trim();
          if (answer) return { answer, model, provider: 'groq' };
        } else if (response.status === 429) {
          const retry = Number(response.headers?.get('retry-after'));
          groqRetryAfter = now() + Math.max(60, Math.min(3600, Number.isFinite(retry) ? retry : 60)) * 1000;
          if (hasBackup) break;
        } else if (![404, 408].includes(response.status) && response.status < 500) break;
      } catch {
        break;
      }
    }
  }
  if (geminiKey) {
    try {
      const model = 'gemini-3.5-flash-lite';
      const response = await fetcher('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { 'x-goog-api-key': geminiKey, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
        body: JSON.stringify({ model, input: generalAdvicePrompt, store: false,
          generation_config: { max_output_tokens: 600 } }),
      });
      if (response.ok) {
        const result = await response.json();
        const answer = result.steps?.filter(step => step.type === 'model_output')
          .flatMap(step => step.content || []).filter(item => item.type === 'text')
          .map(item => item.text || '').join('\n').trim();
        if (answer) return { answer: generalNotice + answer, model, provider: 'gemini', generalOnly: true };
      }
    } catch { /* Try the next free-only provider. */ }
  }
  if (routerKey) {
    try {
      const model = 'openrouter/free';
      const response = await fetcher('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${routerKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: generalAdvicePrompt }], max_tokens: 600 }),
      });
      if (response.ok) {
        const answer = (await response.json()).choices?.[0]?.message?.content?.trim();
        if (answer) return { answer: generalNotice + answer, model, provider: 'openrouter', generalOnly: true };
      }
    } catch { /* No paid provider or automatic purchase is allowed. */ }
  }
  throw Object.assign(new Error(hasBackup
    ? 'Los servicios gratuitos de consejos no están disponibles. Espera a que se renueven sus límites o inténtalo más tarde.'
    : 'Groq no está disponible y faltan las claves de los respaldos gratuitos Gemini y OpenRouter.'), { status: 503 });
}
