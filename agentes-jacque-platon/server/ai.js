// Transporte HTTP compartilhado pelos agentes e pelo WhatsApp.
export class ProviderError extends Error {
  constructor(provider, status, code = '', rejected = false) {
    const safeCode = /^[\w.-]{1,56}$/.test(String(code)) ? String(code) : '';
    super(provider + (status ? ' HTTP ' + status : '') + (safeCode ? ' · ' + safeCode : ''));
    this.name = 'ProviderError';
    this.status = status;
    this.code = safeCode;
    this.rejected = rejected;
  }
}

export async function request(fetcher, endpoint, provider, token, body, timeoutMs) {
  // Sem chave nenhuma chamada é feita e nenhum resultado é inventado.
  if (!token) throw new ProviderError(provider, 0, 'chave_ausente', true);
  let response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ProviderError(provider, 0, 'sem_confirmacao_de_resposta');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ProviderError(provider, response.status, payload?.error?.code, response.status >= 400 && response.status < 500);
  if (!payload) throw new ProviderError(provider, response.status, 'resposta_sem_json');
  return payload;
}

export function decodeResponse(response, key) {
  if (response.status !== 'completed') throw new ProviderError('OpenAI', 0, response.incomplete_details?.reason || 'resposta_incompleta');
  const content = (response.output ?? []).filter(item => item.type === 'message').flatMap(item => item.content ?? []);
  const value = content.filter(item => item.type === 'output_text').map(item => item.text).join('');
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed[key])) throw new Error();
    return { parsed: parsed[key], content };
  } catch {
    throw new ProviderError('OpenAI', 0, 'saida_estruturada_invalida');
  }
}

export function structured(schema, name) {
  return { format: { type: 'json_schema', strict: true, name, schema } };
}

export function usage(response, model = '') {
  return {
    model: String(response.model || model || '').slice(0, 60),
    input: Number(response.usage?.input_tokens) || 0,
    output: Number(response.usage?.output_tokens) || 0,
    searches: (response.output ?? []).filter(item => item.type === 'web_search_call').length,
  };
}

