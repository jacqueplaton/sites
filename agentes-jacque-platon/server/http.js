import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { buildHtml, normalizePhone } from '../public/domain.js';
import { applyEvent, authentic } from './webhook.js';
import { timeZone } from './config.js';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/automation.css', ['automation.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/automation.js', ['automation.js', 'text/javascript; charset=utf-8']],
  ['/office.js', ['office.js', 'text/javascript; charset=utf-8']],
  ['/domain.js', ['domain.js', 'text/javascript; charset=utf-8']],
]);

function send(response, status, data, contentType, otherHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    ...otherHeaders,
  });
  response.end(data);
}

function json(response, status, data) {
  send(response, status, JSON.stringify(data), 'application/json; charset=utf-8');
}

function sameSecret(left, right) {
  const hash = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(left), hash(right));
}

function signedIn(request, config) {
  if (!config.adminPassword) return true;
  const match = /^Basic ([a-zA-Z0-9+/=]+)$/.exec(request.headers.authorization || '');
  if (!match) return false;
  const credentials = Buffer.from(match[1], 'base64').toString('utf8');
  return sameSecret(credentials, config.adminUser + ':' + config.adminPassword);
}

async function rawBody(request, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, 'Corpo da requisição grande demais.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function objectFrom(body) {
  let value;
  try { value = JSON.parse(body.toString('utf8')); }
  catch { throw new RequestError(400, 'JSON inválido.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RequestError(400, 'Envie um objeto JSON.');
  return value;
}

async function jsonBody(request, config) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new RequestError(415, 'Use Content-Type application/json.');
  }
  const origin = request.headers.origin;
  const officeOrigin = config.publicOrigin || 'http://' + request.headers.host;
  if (origin && origin !== officeOrigin) throw new RequestError(403, 'Origem da requisição inválida.');
  if (request.headers['sec-fetch-site'] === 'cross-site') throw new RequestError(403, 'Ação disponível no próprio escritório.');
  return objectFrom(await rawBody(request, 32_768));
}

function validatePhone(value) {
  const phone = normalizePhone(value);
  if (!phone) throw new RequestError(400, 'Informe um WhatsApp brasileiro com DDD.');
  return phone;
}

async function webhook(request, response, url, config, store) {
  const settings = config.whatsapp;
  if (request.method === 'GET') {
    const token = url.searchParams.get('hub.verify_token') || '';
    if (!settings.verifyToken || url.searchParams.get('hub.mode') !== 'subscribe' || !sameSecret(token, settings.verifyToken)) {
      throw new RequestError(403, 'Verificação do webhook recusada.');
    }
    return send(response, 200, url.searchParams.get('hub.challenge') ?? '', 'text/plain; charset=utf-8');
  }
  if (request.method !== 'POST') throw new RequestError(405, 'Método inválido.');
  const body = await rawBody(request);
  if (!authentic(body, request.headers['x-hub-signature-256'], settings.appSecret)) {
    throw new RequestError(403, 'Assinatura do webhook inválida.');
  }
  applyEvent(objectFrom(body), settings, store);
  return json(response, 200, { received: true });
}

function jobSettings(config) {
  return {
    timeZone,
    city: config.city,
    niches: config.niches,
    researchTime: config.researchTime,
    sendTime: config.sendTime,
    discoveryEnabled: config.discoveryEnabled,
    outreachEnabled: config.outreachEnabled,
    maxResults: config.maxResults,
    maxProposals: config.maxProposals,
    maxSends: config.maxSends,
    minimumScore: config.minimumScore,
  };
}

export function createHttpServer({ config, store }) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://local.invalid');
      if (url.pathname === '/webhooks/whatsapp') return await webhook(request, response, url, config, store);
      if (!signedIn(request, config)) {
        return send(response, 401, 'Acesso reservado ao escritório.', 'text/plain; charset=utf-8', {
          'WWW-Authenticate': 'Basic realm="Escritorio Jacque Platon", charset="UTF-8"',
        });
      }

      const isRead = ['GET', 'HEAD'].includes(request.method);
      if (isRead && publicFiles.has(url.pathname)) {
        const [file, mime] = publicFiles.get(url.pathname);
        const bytes = request.method === 'HEAD' ? '' : await readFile(new URL('../public/' + file, import.meta.url));
        return send(response, 200, bytes, mime);
      }
      if (request.method === 'GET' && url.pathname === '/api/painel') {
        return json(response, 200, { ...store.dashboard(), settings: jobSettings(config) });
      }
      if (request.method === 'POST' && url.pathname === '/api/leads') {
        const data = await jsonBody(request, config);
        try {
          const lead = store.saveLead(data, 'manual');
          return json(response, 201, { id: lead.id });
        } catch (error) {
          if (error instanceof TypeError || error.code) throw error;
          throw new RequestError(400, error.message);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/consents') {
        const data = await jsonBody(request, config);
        const phone = validatePhone(data.phone);
        if (data.confirmed !== true) throw new RequestError(400, 'Confirme que a pessoa autorizou as mensagens comerciais.');
        if (typeof data.leadId !== 'string') throw new RequestError(400, 'Escolha uma empresa.');
        if (typeof data.consentAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+Z$/.test(data.consentAt)) {
          throw new RequestError(400, 'Informe a data da autorização.');
        }
        try {
          store.giveConsent({ phone, leadId: data.leadId, evidence: data.evidence, consentAt: Date.parse(data.consentAt) });
          return json(response, 201, { authorized: true });
        } catch (error) {
          if (error instanceof TypeError || error.code) throw error;
          throw new RequestError(400, error.message);
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/optouts') {
        const data = await jsonBody(request, config);
        store.withdraw(validatePhone(data.phone));
        return json(response, 200, { withdrawn: true });
      }
      const match = /^\/api\/leads\/([a-f0-9-]{36})\/(brief|site)$/.exec(url.pathname);
      if (request.method === 'GET' && match) {
        const lead = store.lead(match[1]);
        if (!lead?.proposal) throw new RequestError(404, 'Prévia não encontrada.');
        const project = JSON.parse(lead.proposal);
        if (match[2] === 'brief') return json(response, 200, project);
        return send(response, 200, buildHtml(project), 'text/html; charset=utf-8', {
          'Content-Disposition': 'attachment; filename="index.html"',
        });
      }
      throw new RequestError(404, 'Página não encontrada.');
    } catch (error) {
      if (error instanceof RequestError) return json(response, error.status, { error: error.message });
      console.error('Falha no servidor', error.code || error.name);
      return json(response, 500, { error: 'Falha interna no escritório.' });
    }
  });
}

