import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { normalizePhone } from '../public/domain.js';
import { normalizeProject, renderSite, validateSite } from '../public/site.js';
import { COMMERCIAL } from '../public/stages.js';
import { applyEvent, authentic } from './webhook.js';
import { publicSettings } from './config.js';
import { localClock } from './engine.js';
import { exportPackage } from './export.js';

class RequestError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ...['app.css', 'automation.css'].map(file => ['/' + file, [file, 'text/css; charset=utf-8']]),
  ...['app.js', 'automation.js', 'office.js', 'domain.js', 'site.js', 'sdr-rules.js', 'stages.js']
    .map(file => ['/' + file, [file, 'text/javascript; charset=utf-8']]),
]);

const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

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
  try { value = JSON.parse(body.toString('utf8') || '{}'); }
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
  return objectFrom(await rawBody(request, 65_536));
}

function validatePhone(value) {
  const phone = normalizePhone(value);
  if (!phone) throw new RequestError(400, 'Informe um WhatsApp brasileiro com DDD.');
  return phone;
}

function userError(task) {
  try {
    return task();
  } catch (error) {
    if (error instanceof TypeError || error.code) throw error;
    throw new RequestError(400, error.message);
  }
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

function usageSince(store, now) {
  const { minute } = localClock(new Date(now));
  const startOfDay = now - minute * 60_000 - (now % 60_000);
  return {
    today: store.usageSummary(startOfDay),
    last30: store.usageSummary(now - 30 * 86_400_000),
  };
}

function editedProject(data, lead) {
  const input = data.project && typeof data.project === 'object' ? data.project : null;
  if (!input) throw new RequestError(400, 'Envie o conteúdo da prévia.');
  const project = normalizeProject({ ...input, version: 3, leadId: lead.id, demo: !!lead.demo, generator: 'editado por Jacque' });
  if (!project.business || !project.segment || !project.city) throw new RequestError(400, 'Informe empresa, segmento e cidade.');
  if (input.phone && !project.phone) throw new RequestError(400, 'Informe um WhatsApp brasileiro com DDD.');
  return project;
}

function zipResponse(response, result) {
  if (!result.ok) throw new RequestError(422, 'A prévia não passou na validação.', { validation: result.validation });
  return send(response, 200, result.zip, 'application/zip', { 'Content-Disposition': 'attachment; filename="' + result.filename + '"' });
}

export function createHttpServer({ config, store, engine = null }) {
  const background = (task, label) => task().catch(error => console.error(label, error.code || error.name || error.message));

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://local.invalid');
      if (url.pathname === '/webhooks/whatsapp') return await webhook(request, response, url, config, store);

      // Link privado da prévia aprovada, para o negócio avaliar: sem login, sem indexação.
      const hosted = /^\/p\/([\w-]{20,40})$/.exec(url.pathname);
      if (hosted && ['GET', 'HEAD'].includes(request.method)) {
        const preview = config.previewHosting ? store.previewByToken(hosted[1]) : null;
        if (!preview) return send(response, 404, 'Prévia não encontrada.', 'text/plain; charset=utf-8', { 'X-Robots-Tag': 'noindex, nofollow' });
        return send(response, 200, request.method === 'HEAD' ? '' : renderSite(preview.project), 'text/html; charset=utf-8', {
          'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': PREVIEW_CSP,
        });
      }

      if (!signedIn(request, config)) {
        return send(response, 401, 'Acesso reservado ao escritório.', 'text/plain; charset=utf-8', {
          'WWW-Authenticate': 'Basic realm="Escritorio Jacque Platon", charset="UTF-8"',
        });
      }

      const isRead = ['GET', 'HEAD'].includes(request.method);
      const route = request.method + ' ' + url.pathname;
      if (isRead && publicFiles.has(url.pathname)) {
        const [file, mime] = publicFiles.get(url.pathname);
        const bytes = request.method === 'HEAD' ? '' : await readFile(new URL('../public/' + file, import.meta.url));
        return send(response, 200, bytes, mime);
      }
      if (route === 'GET /api/painel') {
        const now = Date.now();
        return json(response, 200, {
          ...store.dashboard(now),
          settings: publicSettings(config),
          status: engine ? engine.status(now) : null,
          usage: usageSince(store, now),
        });
      }
      if (route === 'POST /api/leads') {
        const data = await jsonBody(request, config);
        const lead = userError(() => store.saveLead(data, 'manual'));
        store.qualify(lead.id);
        return json(response, 201, { id: lead.id, merged: lead.merged });
      }
      if (route === 'POST /api/consents') {
        const data = await jsonBody(request, config);
        const phone = validatePhone(data.phone);
        if (data.confirmed !== true) throw new RequestError(400, 'Confirme que a pessoa autorizou as mensagens comerciais.');
        if (typeof data.leadId !== 'string') throw new RequestError(400, 'Escolha uma empresa.');
        if (typeof data.consentAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+Z$/.test(data.consentAt)) {
          throw new RequestError(400, 'Informe a data da autorização.');
        }
        userError(() => store.giveConsent({ phone, leadId: data.leadId, evidence: data.evidence, consentAt: Date.parse(data.consentAt) }));
        return json(response, 201, { authorized: true });
      }
      if (route === 'POST /api/optouts') {
        const data = await jsonBody(request, config);
        store.withdraw(validatePhone(data.phone));
        return json(response, 200, { withdrawn: true });
      }
      if (route === 'POST /api/controls') {
        const data = await jsonBody(request, config);
        if (!engine) throw new RequestError(503, 'O agendador não está ativo neste processo.');
        if (typeof data.paused !== 'boolean') throw new RequestError(400, 'Informe se a rotina deve ficar pausada.');
        userError(() => engine.setPaused(data.routine, data.paused));
        return json(response, 200, engine.status());
      }
      if (route === 'POST /api/runs/demo') {
        const data = await jsonBody(request, config);
        if (data.confirmed !== true) throw new RequestError(400, 'Confirme a execução da pesquisa de teste com dados fictícios.');
        if (!engine) throw new RequestError(503, 'O agendador não está ativo neste processo.');
        if (engine.busy) throw new RequestError(409, 'Há uma rotina em andamento. Aguarde a conclusão.');
        background(() => engine.runDemo(), 'Falha na pesquisa de teste');
        return json(response, 202, { started: true, demo: true });
      }
      if (route === 'POST /api/demo/clear') {
        await jsonBody(request, config);
        if (engine?.busy) throw new RequestError(409, 'Há uma rotina em andamento. Aguarde a conclusão.');
        return json(response, 200, { removed: store.removeDemo() });
      }
      if (route === 'POST /api/export') {
        const data = await jsonBody(request, config);
        if (!data.project || typeof data.project !== 'object') throw new RequestError(400, 'Envie o conteúdo da prévia.');
        return zipResponse(response, exportPackage(data.project, {}));
      }

      const leadRoute = /^\/api\/leads\/([a-f0-9-]{36})\/(brief|site|previews|preview|draft|commercial|discard|events)$/.exec(url.pathname);
      if (leadRoute) {
        const [, id, action] = leadRoute;
        const lead = store.lead(id);
        if (!lead) throw new RequestError(404, 'Empresa não encontrada.');
        if (request.method === 'GET' && (action === 'brief' || action === 'site')) {
          const latest = store.latestPreview(id);
          if (!latest) throw new RequestError(404, 'Prévia não encontrada.');
          if (action === 'brief') {
            return json(response, 200, { ...normalizeProject(latest.project), previewId: latest.id, previewVersion: latest.version, previewStatus: latest.status });
          }
          return send(response, 200, renderSite(latest.project), 'text/html; charset=utf-8', {
            'Content-Disposition': 'attachment; filename="index.html"',
          });
        }
        if (request.method === 'GET' && action === 'previews') return json(response, 200, { previews: store.previews(id) });
        if (request.method === 'GET' && action === 'events') return json(response, 200, { events: store.events(id) });
        if (request.method === 'POST' && action === 'previews') {
          const data = await jsonBody(request, config);
          const project = editedProject(data, lead);
          const saved = store.savePreview(id, project, { createdBy: 'jacque', note: data.note || 'Editada no construtor', generator: 'editado por Jacque' });
          return json(response, 201, { ...saved, validation: validateSite(renderSite(project), project) });
        }
        if (request.method === 'POST' && action === 'preview') {
          await jsonBody(request, config);
          if (!engine) throw new RequestError(503, 'O agendador não está ativo neste processo.');
          if (engine.busy) throw new RequestError(409, 'Há uma rotina em andamento. Tente novamente em instantes.');
          if (!store.requestPreview(id)) throw new RequestError(400, 'Reative a empresa antes de gerar a prévia.');
          background(() => engine.buildNow(id), 'Falha ao gerar prévia');
          return json(response, 202, { requested: true, ai: !!config.openaiKey && !lead.demo });
        }
        if (request.method === 'POST' && action === 'draft') {
          const data = await jsonBody(request, config);
          if (typeof data.draft !== 'string') throw new RequestError(400, 'Envie o texto do rascunho.');
          store.setDraft(id, data.draft);
          return json(response, 200, { draft: store.lead(id).draft });
        }
        if (request.method === 'POST' && action === 'commercial') {
          const data = await jsonBody(request, config);
          if (!Object.hasOwn(COMMERCIAL, data.status)) throw new RequestError(400, 'Status comercial inválido.');
          store.setCommercial(id, data.status);
          return json(response, 200, { status: data.status });
        }
        if (request.method === 'POST' && action === 'discard') {
          const data = await jsonBody(request, config);
          store.discard(id, data.discarded !== false);
          return json(response, 200, { discarded: data.discarded !== false });
        }
      }

      const previewRoute = /^\/api\/previews\/([a-f0-9-]{36})(?:\/(html|export|approve|publish|restore))?$/.exec(url.pathname);
      if (previewRoute) {
        const [, id, action = ''] = previewRoute;
        const preview = store.preview(id);
        if (!preview) throw new RequestError(404, 'Versão não encontrada.');
        const html = renderSite(preview.project);
        if (request.method === 'GET' && action === '') {
          return json(response, 200, {
            id: preview.id, leadId: preview.lead_id, version: preview.version, status: preview.status,
            published: !!preview.public_token,
            publicUrl: preview.public_token && config.previewHosting ? config.publicOrigin + '/p/' + preview.public_token : '',
            project: normalizeProject(preview.project), validation: validateSite(html, preview.project),
          });
        }
        if (request.method === 'GET' && action === 'html') {
          return send(response, 200, html, 'text/html; charset=utf-8', { 'Content-Security-Policy': PREVIEW_CSP, 'X-Robots-Tag': 'noindex, nofollow' });
        }
        if (request.method === 'GET' && action === 'export') {
          return zipResponse(response, exportPackage(preview.project, { version: preview.version, status: preview.status }));
        }
        if (request.method === 'POST' && action === 'restore') {
          await jsonBody(request, config);
          return json(response, 201, userError(() => store.restorePreview(id)));
        }
        if (request.method === 'POST' && action === 'approve') {
          await jsonBody(request, config);
          const validation = validateSite(html, preview.project);
          if (!validation.ok) throw new RequestError(422, 'Corrija os erros da validação antes de aprovar.', { validation });
          store.approvePreview(id);
          return json(response, 200, { approved: true, validation });
        }
        if (request.method === 'POST' && action === 'publish') {
          const data = await jsonBody(request, config);
          if (data.publish !== false && !config.previewHosting) {
            throw new RequestError(409, 'A hospedagem de prévias não está configurada. Exporte o pacote ou configure OFFICE_PREVIEW_HOSTING e OFFICE_PUBLIC_ORIGIN.');
          }
          if (data.publish !== false && preview.project.demo) throw new RequestError(400, 'Prévias de demonstração não podem ser publicadas.');
          const token = userError(() => store.publishPreview(id, data.publish !== false));
          return json(response, 200, { published: !!token, publicUrl: token ? config.publicOrigin + '/p/' + token : '' });
        }
      }
      throw new RequestError(404, 'Página não encontrada.');
    } catch (error) {
      if (error instanceof RequestError) return json(response, error.status, { error: error.message, ...error.extra });
      console.error('Falha no servidor', error.code || error.name);
      return json(response, 500, { error: 'Falha interna no escritório.' });
    }
  });
}
