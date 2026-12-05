import { readConfig } from '../server/config.js';

export const response = (payload, status = 200) => new Response(JSON.stringify(payload), { status });

export const completed = (value, sources = [], usage = { input_tokens: 120, output_tokens: 180 }) => ({
  status: 'completed',
  output: [
    { type: 'web_search_call', action: { sources: sources.map(url => ({ type: 'url', url })) } },
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] },
  ],
  usage,
});

export const lead = (overrides = {}) => ({
  business: 'Oficina Exemplo',
  segment: 'Climatização',
  city: 'Natal, RN',
  evidence: 'A pesquisa encontrou um perfil comercial, sem localizar um site próprio.',
  source: 'https://example.com/natal/oficina',
  websiteStatus: 'not_found',
  ...overrides,
});

export function config(overrides = {}) {
  return {
    ...readConfig({}),
    discoveryEnabled: true,
    outreachEnabled: true,
    openaiKey: 'chave-simulada',
    whatsapp: { phoneNumberId: '12345', graphVersion: 'v27.0', template: 'apresentacao_jacque', language: 'pt_BR', token: 'token-simulado', templateParams: [] },
    ...overrides,
  };
}

// Relógio de São Paulo (UTC-3, sem horário de verão desde 2019).
export const sp = (day, time) => new Date(day + 'T' + time + ':00-03:00');
