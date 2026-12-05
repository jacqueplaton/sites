import { resolve } from 'node:path';

export const timeZone = 'America/Sao_Paulo';

function integer(env, name, fallback, min, max) {
  const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name]);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(name + ' precisa estar entre ' + min + ' e ' + max + '.');
  return value;
}

function decimal(env, name) {
  if (env[name] === undefined || env[name] === '') return null;
  const value = Number(String(env[name]).replace(',', '.'));
  if (!Number.isFinite(value) || value < 0) throw new Error(name + ' precisa ser um número positivo ou ficar vazio.');
  return value;
}

function clock(env, name, fallback) {
  const value = env[name] || fallback;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(name + ' precisa usar o formato HH:MM.');
  return value;
}

function flag(env, name, fallback = false) {
  if (!['true', 'false', undefined, ''].includes(env[name])) throw new Error(name + ' precisa ser true ou false.');
  return env[name] === undefined || env[name] === '' ? fallback : env[name] === 'true';
}

function list(value, limit, size) {
  return String(value ?? '').split(',').map(part => part.trim().slice(0, size)).filter(Boolean).slice(0, limit);
}

const TEMPLATE_PARAMS = ['business', 'preview_url'];

export function readConfig(env = process.env) {
  const host = env.OFFICE_HOST || '127.0.0.1';
  const adminPassword = env.OFFICE_ADMIN_PASSWORD || '';
  const publicOrigin = env.OFFICE_PUBLIC_ORIGIN || '';
  const discoveryEnabled = flag(env, 'OFFICE_DISCOVERY_ENABLED');
  const outreachEnabled = flag(env, 'OFFICE_OUTREACH_ENABLED');

  if (!['localhost', '127.0.0.1', '::1'].includes(host) && (!adminPassword || !publicOrigin)) {
    throw new Error('Configure OFFICE_ADMIN_PASSWORD e OFFICE_PUBLIC_ORIGIN para disponibilizar o servidor na rede.');
  }
  if (adminPassword && adminPassword.length < 16) throw new Error('OFFICE_ADMIN_PASSWORD precisa ter pelo menos 16 caracteres.');
  if (publicOrigin) {
    const publicUrl = new URL(publicOrigin);
    if (publicUrl.protocol !== 'https:' || publicUrl.origin !== publicOrigin) {
      throw new Error('OFFICE_PUBLIC_ORIGIN precisa ser uma origem HTTPS, sem caminho ou barra final.');
    }
  }

  const openaiKey = env.OPENAI_API_KEY || '';
  if (discoveryEnabled && !openaiKey) throw new Error('OPENAI_API_KEY é necessária para a pesquisa automática.');

  const previewHosting = flag(env, 'OFFICE_PREVIEW_HOSTING');
  if (previewHosting && !publicOrigin) throw new Error('OFFICE_PREVIEW_HOSTING exige OFFICE_PUBLIC_ORIGIN com HTTPS.');

  const legacyCompany = flag(env, 'WHATSAPP_TEMPLATE_COMPANY_PARAMETER');
  const templateParams = env.WHATSAPP_TEMPLATE_PARAMS !== undefined && env.WHATSAPP_TEMPLATE_PARAMS !== ''
    ? list(env.WHATSAPP_TEMPLATE_PARAMS, 4, 20)
    : legacyCompany ? ['business'] : [];
  for (const param of templateParams) {
    if (!TEMPLATE_PARAMS.includes(param)) throw new Error('WHATSAPP_TEMPLATE_PARAMS aceita apenas: ' + TEMPLATE_PARAMS.join(', ') + '.');
  }
  const previewButton = flag(env, 'WHATSAPP_TEMPLATE_PREVIEW_BUTTON');
  if ((templateParams.includes('preview_url') || previewButton) && !previewHosting) {
    throw new Error('Para enviar o link da prévia no template, ative OFFICE_PREVIEW_HOSTING e configure OFFICE_PUBLIC_ORIGIN.');
  }

  const whatsapp = {
    token: env.WHATSAPP_ACCESS_TOKEN || '',
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    template: env.WHATSAPP_TEMPLATE_NAME || '',
    language: env.WHATSAPP_TEMPLATE_LANGUAGE || 'pt_BR',
    graphVersion: env.WHATSAPP_GRAPH_VERSION || 'v27.0',
    templateParams,
    previewButton,
    appSecret: env.WHATSAPP_APP_SECRET || '',
    verifyToken: env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '',
  };
  if (outreachEnabled && (
    !whatsapp.token || !/^\d+$/.test(whatsapp.phoneNumberId) ||
    !/^[a-z][a-z0-9_]{0,511}$/.test(whatsapp.template) ||
    !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(whatsapp.language) ||
    !/^v\d{1,3}\.\d$/.test(whatsapp.graphVersion) ||
    !whatsapp.appSecret || !whatsapp.verifyToken || !publicOrigin
  )) {
    throw new Error('Configure as credenciais, o template aprovado e o endereço HTTPS do webhook do WhatsApp antes de ativar os envios.');
  }

  const city = (env.OFFICE_CITY || 'Natal, RN').trim().slice(0, 100);
  return {
    host,
    port: integer(env, 'OFFICE_PORT', 8080, 1, 65535),
    adminUser: env.OFFICE_ADMIN_USER || 'jacque',
    adminPassword,
    publicOrigin,
    dbPath: resolve(env.OFFICE_DB_PATH || './data/office.sqlite'),
    city,
    region: list(env.OFFICE_REGION || 'Natal,Parnamirim,São Gonçalo do Amarante,Macaíba,Extremoz', 12, 60),
    niches: list(env.OFFICE_NICHES || 'clínicas odontológicas,climatização,serviços elétricos', 6, 90),
    discoveryEnabled,
    outreachEnabled,
    researchTime: clock(env, 'OFFICE_RESEARCH_TIME', '02:00'),
    sendTime: clock(env, 'OFFICE_SEND_TIME', '09:00'),
    researchWindowHours: integer(env, 'OFFICE_RESEARCH_WINDOW_HOURS', 4, 1, 12),
    sendWindowHours: integer(env, 'OFFICE_SEND_WINDOW_HOURS', 3, 1, 8),
    maxResults: integer(env, 'OFFICE_MAX_LEADS', 8, 1, 20),
    maxProposals: integer(env, 'OFFICE_MAX_SITES', 2, 0, 8),
    maxSends: integer(env, 'OFFICE_MAX_SENDS', 5, 1, 30),
    minimumScore: integer(env, 'OFFICE_MIN_SCORE', 70, 0, 100),
    searchCalls: integer(env, 'OFFICE_MAX_WEB_CALLS', 3, 1, 8),
    siteCheck: flag(env, 'OFFICE_SITE_CHECK', true),
    previewHosting,
    openaiKey,
    researchModel: env.OPENAI_RESEARCH_MODEL || 'gpt-5-mini',
    builderModel: env.OPENAI_BUILDER_MODEL || 'gpt-5-mini',
    prices: {
      currency: (env.OFFICE_PRICE_CURRENCY || '').trim().slice(0, 3).toUpperCase(),
      referenceDate: /^\d{4}-\d{2}-\d{2}$/.test(env.OFFICE_PRICE_REFERENCE_DATE || '') ? env.OFFICE_PRICE_REFERENCE_DATE : '',
      inputPerMillion: decimal(env, 'OPENAI_PRICE_INPUT_PER_1M'),
      outputPerMillion: decimal(env, 'OPENAI_PRICE_OUTPUT_PER_1M'),
      searchPerThousand: decimal(env, 'OPENAI_PRICE_WEB_SEARCH_PER_1K'),
      whatsappPerMessage: decimal(env, 'WHATSAPP_PRICE_PER_MESSAGE'),
    },
    whatsapp,
  };
}

// Configuração visível no painel: sem tokens, segredos ou senhas.
export function publicSettings(config) {
  const missing = [];
  if (!config.openaiKey) missing.push('Chave da OpenAI (OPENAI_API_KEY) para a pesquisa e as prévias com IA.');
  const w = config.whatsapp ?? {};
  if (!w.token || !w.phoneNumberId || !w.template) missing.push('Número, token e template aprovado do WhatsApp Business.');
  if (!w.appSecret || !w.verifyToken) missing.push('Segredo do app e token de verificação do webhook do WhatsApp.');
  if (!config.publicOrigin) missing.push('Endereço HTTPS público do escritório (OFFICE_PUBLIC_ORIGIN).');
  if (!config.previewHosting) missing.push('Hospedagem de prévias desativada: o template não leva link de prévia.');
  const prices = config.prices ?? {};
  const priced = prices.currency && prices.inputPerMillion !== null && prices.outputPerMillion !== null;
  if (!priced) missing.push('Preços de referência da API não informados: custos aparecem como desconhecidos.');
  return {
    timeZone,
    city: config.city,
    region: config.region ?? [],
    niches: config.niches,
    researchTime: config.researchTime,
    sendTime: config.sendTime,
    researchWindowHours: config.researchWindowHours ?? 1,
    sendWindowHours: config.sendWindowHours ?? 1,
    discoveryEnabled: config.discoveryEnabled,
    outreachEnabled: config.outreachEnabled,
    maxResults: config.maxResults,
    maxProposals: config.maxProposals,
    maxSends: config.maxSends,
    searchCalls: config.searchCalls,
    minimumScore: config.minimumScore,
    siteCheck: config.siteCheck !== false,
    previewHosting: !!config.previewHosting,
    researchModel: config.researchModel,
    builderModel: config.builderModel,
    openaiConfigured: !!config.openaiKey,
    whatsappConfigured: !!(w.token && w.phoneNumberId && w.template),
    webhookConfigured: !!(w.appSecret && w.verifyToken),
    template: w.template || '',
    templateParams: w.templateParams ?? [],
    prices: { currency: prices.currency || '', referenceDate: prices.referenceDate || '', configured: !!priced },
    missing,
  };
}

// Opções da camada de dados derivadas da configuração.
export function storeOptions(config) {
  return {
    context: { city: config.city, region: config.region, niches: config.niches, minimumScore: config.minimumScore },
    minimumScore: config.minimumScore,
    requirePublished: (config.whatsapp?.templateParams ?? []).includes('preview_url') || !!config.whatsapp?.previewButton,
    previewBase: config.previewHosting ? config.publicOrigin : '',
  };
}
