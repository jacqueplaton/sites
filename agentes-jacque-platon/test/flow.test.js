import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { readConfig } from '../server/config.js';
import { createEngine, localClock } from '../server/engine.js';
import { createHttpServer } from '../server/http.js';
import { createProviders, ProviderError } from '../server/providers.js';
import { openStore } from '../server/store.js';
import { buildHtml } from '../public/domain.js';

const fixture = {
  business: 'Oficina Exemplo',
  segment: 'Climatização',
  city: 'Natal, RN',
  evidence: 'A pesquisa encontrou um perfil comercial, sem localizar um site próprio.',
  source: 'https://example.com/natal/oficina',
  websiteStatus: 'not_found',
};
const response = (payload, status = 200) => new Response(JSON.stringify(payload), { status });
const completed = (value, sources = []) => ({
  status: 'completed',
  output: [
    { type: 'web_search_call', action: { sources: sources.map(url => ({ type: 'url', url })) } },
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(value) }] },
  ],
  usage: { input_tokens: 120, output_tokens: 180 },
});

function config(overrides = {}) {
  return {
    ...readConfig({}),
    discoveryEnabled: true,
    outreachEnabled: true,
    openaiKey: 'chave-simulada',
    whatsapp: { phoneNumberId: '12345', graphVersion: 'v27.0', template: 'apresentacao_jacque', language: 'pt_BR', token: 'token-simulado' },
    ...overrides,
  };
}

test('limita buscas e mensagens e só inclui resultados com fonte consultada', async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    if (url.includes('openai.com')) {
      return response(completed({ leads: [fixture, { ...fixture, source: 'https://example.org/sem-fonte' }] }, [fixture.source + '?utm_source=teste']));
    }
    return response({ messages: [{ id: 'wamid.fake' }] });
  };

  const selected = config({ maxResults: 2, searchCalls: 3 });
  const providers = createProviders(selected, fetcher);
  const leads = await providers.research();
  assert.equal(leads.leads.length, 1);
  assert.deepEqual({ ...leads.leads[0], profileStatus: undefined }, {
    ...fixture, serviceArea: '', profileStatus: undefined, websiteUrl: '', profileUrl: '', cnpj: '', instagram: '', services: [], facts: [],
  });
  assert.equal(leads.usage.searches, 1);
  assert.equal(calls[0].body.max_tool_calls, 3);
  assert.equal(calls[0].body.store, false);
  assert.equal(await providers.send({ phone: '5584999000000', business: fixture.business }, 'delivery-id'), 'wamid.fake');
  assert.equal(calls[1].url, 'https://graph.facebook.com/v27.0/12345/messages');
  assert.equal(calls[1].body.type, 'template');
  assert.equal(calls[1].body.template.name, 'apresentacao_jacque');
  assert.equal(calls[1].body.biz_opaque_callback_data, 'delivery-id');
});

test('executa pesquisa e prévia às 02h e envia somente para o melhor contato autorizado às 09h', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const morning = new Date('2026-07-07T12:02:00Z');
  const night = new Date('2026-07-07T05:02:00Z');
  assert.deepEqual(localClock(night), { day: '2026-07-07', minute: 122 });
  const calls = { research: 0, build: 0, send: [] };
  const selected = config({ maxSends: 1, maxProposals: 1 });
  const providers = {
    async research() { calls.research++; return { leads: [fixture], usage: { input: 10, output: 15 } }; },
    async build(leads) {
      calls.build++;
      return {
        sites: [{ leadId: leads[0].id, theme: 'solar', intro: 'Apresentação de serviços em Natal.', services: ['Serviços', 'Contato'] }],
        usage: { input: 9, output: 18 },
      };
    },
    async send(recipient) { calls.send.push(recipient.phone); return 'wamid.' + recipient.phone; },
  };
  const engine = createEngine({ config: selected, store, providers });
  await engine.tick(new Date('2026-07-07T04:00:00Z'));
  assert.equal(calls.research, 0);
  await Promise.all([engine.tick(night), engine.tick(night)]);
  await engine.tick(night);
  assert.equal(calls.research, 1);
  assert.equal(calls.build, 1);

  const researched = store.dashboard().leads[0];
  assert.equal(researched.has_proposal, 1);
  assert.equal(researched.authorized, 0);
  const consented = store.saveLead({ ...fixture, business: 'Contato A' }, 'manual');
  const consentedLower = store.saveLead({ ...fixture, business: 'Contato B', websiteStatus: 'improve' }, 'manual');
  const optedOut = store.saveLead({ ...fixture, business: 'Optou por sair' }, 'manual');
  const consentAt = Date.now() - 10_000;
  store.giveConsent({ phone: '5584999000000', leadId: consented.id, evidence: 'Protocolo A', consentAt });
  store.giveConsent({ phone: '5584999000001', leadId: consentedLower.id, evidence: 'Protocolo B', consentAt });
  store.giveConsent({ phone: '5584999000002', leadId: optedOut.id, evidence: 'Protocolo C', consentAt });
  store.withdraw('5584999000002');

  await engine.tick(morning);
  await engine.tick(morning);
  assert.deepEqual(calls.send, ['5584999000000']);
  await engine.tick(new Date('2026-07-08T12:03:00Z'));
  assert.deepEqual(calls.send, ['5584999000000', '5584999000001']);
  assert.equal(store.dashboard().leads.find(row => row.id === consented.id).delivery, 'accepted');
});

test('preserva a reserva após falha sem confirmação e deixa o webhook atualizar a entrega', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const lead = store.saveLead(fixture, 'manual');
  store.giveConsent({ phone: '5584999000000', leadId: lead.id, evidence: 'Protocolo de autorização', consentAt: Date.now() - 20_000 });
  let attempt = 0;
  let reservedId;
  const engine = createEngine({
    config: config({ discoveryEnabled: false }),
    store,
    providers: {
      async send(_candidate, id) {
        reservedId = id;
        attempt++;
        throw new ProviderError('WhatsApp', 0, 'sem_confirmacao_de_resposta');
      },
    },
  });
  await engine.tick(new Date('2026-07-07T12:01:00Z'));
  assert.equal(store.dashboard().leads[0].delivery, 'uncertain');
  await engine.tick(new Date('2026-07-08T12:01:00Z'));
  assert.equal(attempt, 1);
  store.webhookStatus('wamid.fake', 'delivered', reservedId);
  store.webhookStatus('wamid.fake', 'sent', '');
  assert.equal(store.dashboard().leads[0].delivery, 'delivered');
});

test('protege os dados e registra cancelamento em um webhook autêntico', async t => {
  const store = openStore(':memory:');
  const conf = config({ adminUser: 'jacque', adminPassword: 'demonstracao-local-protegida', whatsapp: {
    phoneNumberId: '12345', appSecret: 'segredo-simulado', verifyToken: 'verify-simulado',
  } });
  const server = createHttpServer({ config: conf, store }).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await once(server, 'close'); store.close(); });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;

  assert.equal((await fetch(base + '/api/painel')).status, 401);
  const headers = {
    Authorization: 'Basic ' + Buffer.from(conf.adminUser + ':' + conf.adminPassword).toString('base64'),
    'Content-Type': 'application/json',
  };
  assert.equal((await fetch(base, { headers })).status, 200);
  for (const asset of ['app.js', 'automation.js', 'app.css', 'automation.css', 'office.js', 'domain.js']) {
    assert.equal((await fetch(base + '/' + asset, { headers })).status, 200);
  }
  const create = await fetch(base + '/api/leads', { method: 'POST', headers, body: JSON.stringify(fixture) });
  assert.equal(create.status, 201);
  const { id } = await create.json();
  const consent = { leadId: id, evidence: 'Formulário de autorização', phone: '5584999000000', consentAt: new Date(Date.now() - 30_000).toISOString() };
  const post = (url, payload, requestHeaders = headers) => fetch(base + url, { method: 'POST', headers: requestHeaders, body: JSON.stringify(payload) });
  assert.equal((await post('/api/consents', consent)).status, 400);
  assert.equal((await post('/api/consents', { ...consent, confirmed: true }, { ...headers, Origin: 'https://example.invalid' })).status, 403);
  assert.equal((await post('/api/consents', { ...consent, confirmed: true })).status, 201);
  assert.equal(store.recipients(70).length, 1);

  const challenge = await fetch(base + '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-simulado&hub.challenge=42');
  assert.equal(await challenge.text(), '42');
  const event = { object: 'whatsapp_business_account', entry: [{ changes: [{
    field: 'messages',
    value: {
      metadata: { phone_number_id: '12345' },
      messages: [{ from: '5584999000000', timestamp: String(Math.floor(Date.now() / 1000)), text: { body: 'Não quero mais receber.' } }],
    },
  }] }] };
  const signature = 'sha256=' + createHmac('sha256', conf.whatsapp.appSecret).update(JSON.stringify(event)).digest('hex');
  assert.equal((await post('/webhooks/whatsapp', event, { 'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64) })).status, 403);
  assert.equal((await post('/webhooks/whatsapp', event, { 'X-Hub-Signature-256': signature })).status, 200);
  assert.equal(store.recipients(70).length, 0);
  assert.equal((await post('/api/consents', { ...consent, confirmed: true })).status, 400);

  store.saveProposal(id, { business: fixture.business, segment: fixture.segment, city: fixture.city, services: 'Serviços', phone: '', theme: 'solar' });
  const html = await fetch(base + '/api/leads/' + id + '/site', { headers });
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-disposition'), /index\.html/);
  assert.match(await html.text(), /Oficina Exemplo/);
});

test('encadeia os módulos SDR e construtor em uma prévia sem disparar contato não autorizado', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const calls = [];
  const selected = config({ maxProposals: 1 });
  const providers = createProviders(selected, async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push(url);
    assert.equal(url, 'https://api.openai.com/v1/responses');
    if (body.text.format.name === 'companies_from_public_sources') {
      return response(completed({ leads: [fixture] }, [fixture.source]));
    }
    const [lead] = JSON.parse(body.input);
    assert.equal(lead.business, fixture.business);
    assert.equal(lead.evidence, fixture.evidence);
    return response(completed({ sites: [{
      leadId: lead.leadId,
      layout: 'climatizacao',
      headline: 'Climatização em Natal',
      intro: 'Informações sobre atendimento & orçamento em Natal.',
      services: [],
      pending: ['Confirmar horário de atendimento'],
    }] }));
  });
  const engine = createEngine({ config: selected, store, providers });
  await engine.tick(new Date('2026-07-07T05:02:00Z'));
  const row = store.dashboard().leads[0];
  assert.equal(row.has_proposal, 1);
  const project = JSON.parse(store.lead(row.id).proposal);
  const html = buildHtml(project);
  assert.match(html, /Oficina Exemplo/);
  assert.match(html, /Prévia demonstrativa para avaliação/);
  assert.match(html, /atendimento &amp; orçamento/);
  assert.match(html, /Confirmar horário de atendimento/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(html, /https:\/\/wa\.me\//);
  await engine.tick(new Date('2026-07-07T12:02:00Z'));
  assert.equal(calls.length, 2);
});

test('mantém a oportunidade e não cria prévia falsa quando o construtor retorna resposta incompleta', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const selected = config({ outreachEnabled: false });
  let callCount = 0;
  const providers = createProviders(selected, async () => {
    callCount++;
    if (callCount === 1) return response(completed({ leads: [fixture] }, [fixture.source]));
    return response({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] });
  });
  const failures = [];
  const engine = createEngine({ config: selected, store, providers, report: error => failures.push(error) });
  await engine.tick(new Date('2026-07-07T05:02:00Z'));
  const leads = store.dashboard().leads;
  assert.equal(leads.length, 1);
  assert.equal(leads[0].has_proposal, 0);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /max_output_tokens/);
});

