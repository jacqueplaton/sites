import { resolve } from 'node:path';

export const timeZone = 'America/Sao_Paulo';

function integer(env, name, fallback, min, max) {
  const value = env[name] === undefined || env[name] === '' ? fallback : Number(env[name]);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(name + ' precisa estar entre ' + min + ' e ' + max + '.');
  return value;
}

function clock(env, name, fallback) {
  const value = env[name] || fallback;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(name + ' precisa usar o formato HH:MM.');
  return value;
}

function enabled(env, name) {
  if (!['true', 'false', undefined, ''].includes(env[name])) throw new Error(name + ' precisa ser true ou false.');
  return env[name] === 'true';
}

export function readConfig(env = process.env) {
  const host = env.OFFICE_HOST || '127.0.0.1';
  const adminPassword = env.OFFICE_ADMIN_PASSWORD || '';
  const publicOrigin = env.OFFICE_PUBLIC_ORIGIN || '';
  const discoveryEnabled = enabled(env, 'OFFICE_DISCOVERY_ENABLED');
  const outreachEnabled = enabled(env, 'OFFICE_OUTREACH_ENABLED');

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

  const whatsapp = {
    token: env.WHATSAPP_ACCESS_TOKEN || '',
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    template: env.WHATSAPP_TEMPLATE_NAME || '',
    language: env.WHATSAPP_TEMPLATE_LANGUAGE || 'pt_BR',
    graphVersion: env.WHATSAPP_GRAPH_VERSION || 'v27.0',
    bodyCompany: enabled(env, 'WHATSAPP_TEMPLATE_COMPANY_PARAMETER'),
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

  return {
    host,
    port: integer(env, 'OFFICE_PORT', 8080, 1, 65535),
    adminUser: env.OFFICE_ADMIN_USER || 'jacque',
    adminPassword,
    publicOrigin,
    dbPath: resolve(env.OFFICE_DB_PATH || './data/office.sqlite'),
    city: (env.OFFICE_CITY || 'Natal, RN').trim().slice(0, 100),
    niches: (env.OFFICE_NICHES || 'clínicas odontológicas,climatização,serviços elétricos').split(',').map(part => part.trim().slice(0, 90)).filter(Boolean).slice(0, 6),
    discoveryEnabled,
    outreachEnabled,
    researchTime: clock(env, 'OFFICE_RESEARCH_TIME', '02:00'),
    sendTime: clock(env, 'OFFICE_SEND_TIME', '09:00'),
    maxResults: integer(env, 'OFFICE_MAX_LEADS', 8, 1, 20),
    maxProposals: integer(env, 'OFFICE_MAX_SITES', 2, 0, 8),
    maxSends: integer(env, 'OFFICE_MAX_SENDS', 5, 1, 30),
    minimumScore: integer(env, 'OFFICE_MIN_SCORE', 70, 0, 100),
    searchCalls: integer(env, 'OFFICE_MAX_WEB_CALLS', 3, 1, 8),
    openaiKey,
    researchModel: env.OPENAI_RESEARCH_MODEL || 'gpt-5-mini',
    builderModel: env.OPENAI_BUILDER_MODEL || 'gpt-5-mini',
    whatsapp,
  };
}

