import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readConfig, storeOptions } from '../server/config.js';
import { createEngine, localClock, windowState } from '../server/engine.js';
import { createHttpServer } from '../server/http.js';
import { createProviders, templateComponents } from '../server/providers.js';
import { createDemoProviders } from '../server/agents/demo.js';
import { createConstrutorAgent } from '../server/agents/construtor.js';
import { openStore, SCHEMA_VERSION } from '../server/store.js';
import { estimateCost } from '../server/usage.js';
import { completed, config, lead, response, sp } from './helpers.js';

const quiet = () => {};

test('agenda em America/Sao_Paulo: pesquisa às 02h e envios às 09h, independentemente do fuso do servidor', () => {
  assert.deepEqual(localClock(new Date('2026-07-07T05:00:00Z')), { day: '2026-07-07', minute: 120 });
  assert.deepEqual(localClock(new Date('2026-01-15T12:00:00Z')), { day: '2026-01-15', minute: 540 });
  assert.deepEqual(localClock(new Date('2026-07-07T02:30:00Z')), { day: '2026-07-06', minute: 1410 }, '23h30 ainda é o dia anterior em Brasília');
  assert.equal(windowState(119, '02:00', 4), 'before');
  assert.equal(windowState(120, '02:00', 4), 'open');
  assert.equal(windowState(359, '02:00', 4), 'open');
  assert.equal(windowState(360, '02:00', 4), 'after');
  const defaults = readConfig({});
  assert.equal(defaults.researchTime, '02:00');
  assert.equal(defaults.sendTime, '09:00');
  assert.deepEqual([defaults.maxResults, defaults.maxProposals, defaults.maxSends, defaults.searchCalls], [8, 2, 5, 3]);
  assert.equal(defaults.discoveryEnabled, false, 'rotinas de produção vêm desativadas');
  assert.equal(defaults.outreachEnabled, false);
  assert.throws(() => readConfig({ OFFICE_DISCOVERY_ENABLED: 'true' }), /OPENAI_API_KEY/);
  assert.throws(() => readConfig({ WHATSAPP_TEMPLATE_PARAMS: 'business,preview_url' }), /OFFICE_PREVIEW_HOSTING/);
});

test('recupera a pesquisa quando o servidor liga depois das 02h e registra janela perdida', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  let calls = 0;
  const providers = { async research() { calls++; return { leads: [lead()], usage: null }; }, async build() { return { sites: [] }; } };
  const engine = createEngine({ config: config({ outreachEnabled: false, maxProposals: 0, researchWindowHours: 4 }), store, providers, report: quiet });
  await engine.tick(sp('2026-07-07', '04:40'));
  assert.equal(calls, 1, 'servidor ligado às 04h40 ainda executa a pesquisa do dia');
  await engine.tick(sp('2026-07-08', '06:10'));
  assert.equal(calls, 1);
  assert.equal(store.run('research', '2026-07-08').status, 'missed');
  assert.equal(engine.status(sp('2026-07-08', '06:11').getTime()).agents.sdr.state, 'error');
});

test('retoma uma vez após reinício sem reenviar mensagem com resultado incerto', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'jacque-'));
  const path = join(dir, 'office.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const selected = config({ maxSends: 3, maxProposals: 0 });
  let store = openStore(path);
  const saved = store.saveLead(lead(), 'manual');
  store.giveConsent({ phone: '5584999000000', leadId: saved.id, evidence: 'Protocolo 1', consentAt: Date.now() - 5000 });
  // Simula queda no meio do ciclo: pesquisa e envio ficaram "running" e a reserva ficou em "sending".
  assert.equal(store.claim('research', '2026-07-07', sp('2026-07-07', '02:00').getTime()), true);
  assert.equal(store.claim('outreach', '2026-07-07', sp('2026-07-07', '09:00').getTime()), true);
  assert.ok(store.reserve({ phone: '5584999000000', lead_id: saved.id }, '2026-07-07'));
  store.close();

  store = openStore(path);
  t.after(() => store.close());
  store.interruptRunning();
  assert.equal(store.dashboard().leads[0].delivery, 'uncertain');
  assert.equal(store.dashboard().leads[0].stage, 'review');
  const calls = { research: 0, send: 0 };
  const providers = {
    async research() { calls.research++; return { leads: [lead({ business: 'Outra Empresa', instagram: 'outra' })], usage: null }; },
    async build() { return { sites: [] }; },
    async send() { calls.send++; return 'wamid.novo'; },
  };
  const engine = createEngine({ config: selected, store, providers, report: quiet });
  await engine.tick(sp('2026-07-07', '02:30'));
  assert.equal(calls.research, 1, 'pesquisa interrompida é retomada dentro da janela');
  assert.equal(store.run('research', '2026-07-07').attempts, 2);
  await engine.tick(sp('2026-07-07', '02:40'));
  assert.equal(calls.research, 1, 'execução única por dia');
  await engine.tick(sp('2026-07-07', '09:30'));
  assert.equal(calls.send, 0, 'resultado incerto não é reenviado');
  assert.equal(store.dashboard().leads.length, 2);
});

test('passa do SDR ao construtor priorizando prévias solicitadas e sem enviar a quem não autorizou', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const low = store.saveLead(lead({ business: 'Baixa Prioridade', city: 'Recife, PE', websiteStatus: 'found' }), 'manual');
  store.qualify(low.id);
  store.requestPreview(low.id);
  const received = [];
  const sends = [];
  const providers = {
    async research() { return { leads: [lead({ business: 'Alta Prioridade', services: ['Instalação'] })], usage: { input: 10, output: 20, searches: 1 } }; },
    async build(leads) {
      received.push(...leads.map(item => item.business));
      return { sites: leads.map(item => ({ leadId: item.id, layout: 'geral', headline: 'Título', intro: 'Texto.', services: [{ index: 0, summary: '' }], pending: [] })), usage: { input: 5, output: 5 } };
    },
    async send(recipient) { sends.push(recipient.phone); return 'wamid.x'; },
  };
  const engine = createEngine({ config: config({ maxProposals: 1 }), store, providers, report: quiet });
  await engine.tick(sp('2026-07-07', '02:00'));
  assert.deepEqual(received, ['Baixa Prioridade'], 'pedido explícito da Jacque vem primeiro');
  await engine.tick(sp('2026-07-08', '02:00'));
  assert.deepEqual(received, ['Baixa Prioridade', 'Alta Prioridade']);
  const high = store.dashboard().leads.find(row => row.business === 'Alta Prioridade');
  assert.equal(high.latest_preview.version, 1);
  assert.equal(JSON.parse(store.lead(high.id).proposal).services[0].name, 'Instalação');
  await engine.tick(sp('2026-07-08', '09:00'));
  assert.deepEqual(sends, []);
});

test('modo de teste usa dados fictícios, não chama APIs, não envia e não consome', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  let network = 0;
  const fetcher = async () => { network++; return response({}); };
  const selected = config({ discoveryEnabled: false, outreachEnabled: false, prices: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 1, searchPerThousand: 10, whatsappPerMessage: 0.1 } });
  const providers = createProviders(selected, fetcher);
  const engine = createEngine({ config: selected, store, providers, demoProviders: createDemoProviders(selected, createConstrutorAgent(selected, fetcher)), report: quiet });
  const result = await engine.runDemo(sp('2026-07-07', '15:00'));
  assert.equal(network, 0);
  assert.equal(result.summary.mode, 'demo');
  assert.equal(result.summary.merged, 1, 'registro repetido com outra grafia é unido');
  const leads = store.dashboard().leads;
  assert.equal(leads.length, 3);
  assert.ok(leads.every(row => row.demo === 1 && /fictícia/.test(row.business) && row.eligibility === 'demo'));
  assert.equal(leads.filter(row => row.has_proposal).length, 2);
  assert.throws(() => store.giveConsent({ phone: '5584999000000', leadId: leads[0].id, evidence: 'Protocolo teste', consentAt: Date.now() - 1000 }), /demonstração/);
  assert.equal(store.usageSummary(0).entries, 0);
  assert.equal(store.recipients(0).length, 0);
  assert.equal(engine.status().agents.sdr.state, 'done');
  assert.equal(store.removeDemo(), 3);
  assert.equal(store.dashboard().leads.length, 0);
});

test('controles do painel pausam e iniciam com validação e autenticação', async t => {
  const store = openStore(':memory:');
  const selected = config({ outreachEnabled: false, adminPassword: 'senha-de-teste-com-16', adminUser: 'jacque' });
  const engine = createEngine({ config: selected, store, providers: {}, demoProviders: createDemoProviders(selected, createConstrutorAgent(selected)), report: quiet });
  const server = createHttpServer({ config: selected, store, engine }).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await once(server, 'close'); store.close(); });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { Authorization: 'Basic ' + Buffer.from('jacque:senha-de-teste-com-16').toString('base64'), 'Content-Type': 'application/json' };
  const post = (path, body, extra = headers) => fetch(base + path, { method: 'POST', headers: extra, body: JSON.stringify(body) });

  assert.equal((await post('/api/controls', { routine: 'discovery', paused: true }, { 'Content-Type': 'application/json' })).status, 401);
  assert.equal((await post('/api/controls', { routine: 'discovery', paused: true }, { ...headers, Origin: 'https://outro.example' })).status, 403);
  assert.equal((await post('/api/controls', { routine: 'discovery', paused: 'sim' })).status, 400);
  const paused = await (await post('/api/controls', { routine: 'discovery', paused: true })).json();
  assert.equal(paused.routines.discovery.active, false);
  assert.equal(paused.agents.sdr.state, 'disabled');
  assert.match(paused.agents.sdr.detail, /Pausado no painel/);
  const blocked = await post('/api/controls', { routine: 'outreach', paused: false });
  assert.equal(blocked.status, 400);
  assert.match((await blocked.json()).error, /OFFICE_OUTREACH_ENABLED/);
  assert.equal((await post('/api/controls', { routine: 'discovery', paused: false })).status, 200);

  assert.equal((await post('/api/runs/demo', {})).status, 400, 'modo de teste precisa ser explícito');
  assert.equal((await post('/api/runs/demo', { confirmed: true })).status, 202);
  for (let index = 0; index < 50 && engine.busy; index++) await new Promise(resolve => setTimeout(resolve, 10));
  const panel = await (await fetch(base + '/api/painel', { headers })).json();
  assert.ok(panel.leads.length > 0 && panel.leads.every(row => row.demo === 1));
  assert.equal(panel.settings.openaiConfigured, true);
  assert.equal(JSON.stringify(panel).includes('chave-simulada'), false, 'nenhum segredo no painel');
  assert.equal(JSON.stringify(panel).includes('token-simulado'), false);
  assert.ok(Array.isArray(panel.settings.missing));
});

test('registra tokens, buscas e mensagens; custo desconhecido sem preço configurado', async t => {
  assert.equal(estimateCost({ provider: 'OpenAI', input: 1000, output: 1000 }, {}), null);
  assert.equal(estimateCost({ provider: 'OpenAI', input: 1_000_000, output: 500_000, searches: 2 }, { currency: 'USD', inputPerMillion: 0.25, outputPerMillion: 2, searchPerThousand: 10 }), 1.27);
  assert.equal(estimateCost({ provider: 'OpenAI', input: 10, output: 10, searches: 1 }, { currency: 'USD', inputPerMillion: 1, outputPerMillion: 1, searchPerThousand: null }), null, 'busca sem preço deixa o total desconhecido');

  const store = openStore(':memory:');
  t.after(() => store.close());
  const source = 'https://example.com/natal/oficina';
  const providers = createProviders(config(), async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.includes('graph.facebook.com')) return response({ messages: [{ id: 'wamid.ok' }] });
    if (body.text.format.name === 'companies_from_public_sources') return response(completed({ leads: [] }, [source], { input_tokens: 300, output_tokens: 50 }));
    return response(completed({ sites: [] }));
  });
  const engine = createEngine({ config: config({ maxProposals: 0 }), store, providers, report: quiet });
  await engine.tick(sp('2026-07-07', '02:00'));
  const saved = store.saveLead(lead(), 'manual');
  store.giveConsent({ phone: '5584999000000', leadId: saved.id, evidence: 'Protocolo 2', consentAt: Date.now() - 1000 });
  await engine.tick(sp('2026-07-07', '09:00'));
  const totals = store.usageSummary(0);
  assert.equal(totals.input, 300);
  assert.equal(totals.output, 50);
  assert.equal(totals.searches, 1);
  assert.equal(totals.messages, 1);
  assert.equal(totals.cost, null);
});

test('template do WhatsApp só leva link quando a prévia aprovada está publicada', () => {
  const whatsapp = { templateParams: ['business', 'preview_url'], previewButton: false };
  assert.deepEqual(templateComponents(whatsapp, { business: 'Oficina', preview_token: 'abcdefghijklmnopqrstuvwx' }, 'https://escritorio.example'), [
    { type: 'body', parameters: [{ type: 'text', text: 'Oficina' }, { type: 'text', text: 'https://escritorio.example/p/abcdefghijklmnopqrstuvwx' }] },
  ]);
  assert.throws(() => templateComponents(whatsapp, { business: 'Oficina' }, 'https://escritorio.example'), /previa_nao_publicada/);
  assert.deepEqual(templateComponents({ templateParams: [] }, { business: 'Oficina' }, ''), []);

  const selected = readConfig({ OFFICE_PREVIEW_HOSTING: 'true', OFFICE_PUBLIC_ORIGIN: 'https://escritorio.example', WHATSAPP_TEMPLATE_PARAMS: 'business,preview_url' });
  const store = openStore(':memory:', storeOptions(selected));
  const saved = store.saveLead(lead(), 'manual');
  store.giveConsent({ phone: '5584999000000', leadId: saved.id, evidence: 'Protocolo 3', consentAt: Date.now() - 1000 });
  assert.equal(store.recipients(0).length, 0, 'sem prévia publicada não há envio com link');
  assert.equal(store.dashboard().leads[0].eligibility, 'needs_published_preview');
  const version = store.savePreview(saved.id, { business: 'Oficina Exemplo', segment: 'Climatização', city: 'Natal, RN', intro: 'Texto.' });
  store.approvePreview(version.id);
  store.publishPreview(version.id, true);
  assert.equal(store.recipients(0).length, 1);
  assert.match(store.lead(saved.id).draft, /https:\/\/escritorio\.example\/p\//);
  store.close();
});

test('migra um banco da versão 2.1.0 sem perder dados', t => {
  const dir = mkdtempSync(join(tmpdir(), 'jacque-'));
  const path = join(dir, 'office.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new DatabaseSync(path);
  old.exec('CREATE TABLE leads (id TEXT PRIMARY KEY, identity_key TEXT NOT NULL UNIQUE, business TEXT NOT NULL, segment TEXT NOT NULL, city TEXT NOT NULL, evidence TEXT NOT NULL, source TEXT NOT NULL, website_status TEXT NOT NULL, score INTEGER NOT NULL, origin TEXT NOT NULL, updated_at INTEGER NOT NULL, proposal TEXT);'
    + 'CREATE TABLE permissions (phone TEXT PRIMARY KEY, lead_id TEXT REFERENCES leads(id), evidence TEXT NOT NULL DEFAULT \'\', consent_at INTEGER, withdrawn_at INTEGER);'
    + 'CREATE TABLE deliveries (id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE REFERENCES permissions(phone), lead_id TEXT NOT NULL UNIQUE REFERENCES leads(id), day TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT UNIQUE, result TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);'
    + 'CREATE TABLE runs (kind TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, summary TEXT, PRIMARY KEY (kind, day));');
  const id = '11111111-2222-3333-4444-555555555555';
  old.prepare('INSERT INTO leads VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, 'chave-antiga', 'Oficina Antiga', 'Climatização', 'Natal, RN', 'Evidência antiga', 'https://example.com/antiga', 'not_found', 78, 'research', 1_700_000_000_000,
    JSON.stringify({ business: 'Oficina Antiga', segment: 'Climatização', city: 'Natal, RN', intro: 'Prévia conceitual para revisão. Texto.', services: 'Serviços', phone: '', theme: 'solar' }));
  old.prepare('INSERT INTO permissions VALUES (?,?,?,?,?)').run('5584999000000', id, 'Protocolo antigo', 1_700_000_000_000, null);
  old.prepare('INSERT INTO deliveries VALUES (?,?,?,?,?,?,?,?,?)').run('d1', '5584999000000', id, '2026-07-01', 'delivered', 'wamid.antigo', null, 1, 2);
  old.prepare('INSERT INTO runs VALUES (?,?,?,?,?,?)').run('research', '2026-07-01', 'ok', 1, 2, '{"stored":1}');
  old.close();

  const store = openStore(path);
  t.after(() => store.close());
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  const [row] = store.dashboard().leads;
  assert.equal(row.business, 'Oficina Antiga');
  assert.equal(row.delivery, 'delivered');
  assert.equal(row.stage, 'delivered');
  assert.equal(store.previews(id).length, 1);
  assert.equal(store.latestPreview(id).project.theme, 'solar');
  assert.equal(store.dashboard().runs[0].summary.stored, 1);
  assert.equal(store.dashboard().consents[0].evidence, 'Protocolo antigo');
  const again = openStore(path);
  assert.equal(again.previews(id).length, 1, 'migração não se repete');
  again.close();
});
