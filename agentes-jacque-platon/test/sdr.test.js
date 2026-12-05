import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../server/engine.js';
import { createProviders } from '../server/providers.js';
import { openStore, identifiersOf } from '../server/store.js';
import { checkWebsite } from '../server/agents/sitecheck.js';
import { draftMessage, scoreLead } from '../public/sdr-rules.js';
import { deriveStage } from '../public/stages.js';
import { qualify } from '../public/domain.js';
import { completed, config, lead, response, sp } from './helpers.js';

test('pesquisa guarda fonte, evidência, data e marca desconhecidos; descarta fatos e sites sem fonte consultada', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const source = 'https://example.com/natal/clinica-sol';
  const providers = createProviders(config(), async () => response(completed({ leads: [{
    ...lead({ business: 'Clínica Sol', segment: 'Clínica odontológica', source }),
    serviceArea: '', profileStatus: 'unknown', profileUrl: '', cnpj: '', instagram: '',
    websiteUrl: 'https://site-inventado.example.net/',
    services: ['Clareamento'],
    facts: [
      { text: 'O perfil lista clareamento.', source },
      { text: 'Fato sem fonte consultada.', source: 'https://outro.example.org/x' },
    ],
  }] }, [source])));
  const engine = createEngine({ config: config({ outreachEnabled: false, maxProposals: 0 }), store, providers, report: () => {} });
  const night = sp('2026-07-07', '02:05');
  await engine.tick(night);
  const [row] = store.dashboard().leads;
  assert.equal(row.business, 'Clínica Sol');
  assert.equal(row.source, source);
  assert.equal(row.researched_at, night.getTime());
  assert.equal(row.website_url, '', 'site sem fonte consultada não é aceito');
  assert.equal(row.profile_status, 'unknown');
  assert.deepEqual(row.facts.map(fact => fact.text), ['O perfil lista clareamento.']);
  assert.equal(row.stage, 'qualified');
  assert.ok(row.criteria.length >= 6);
  assert.match(row.draft, /Jacque Platon, especialista em presença digital, sites e Google/);
});

test('pontuação usa critérios explícitos, separa atratividade de elegibilidade e não trata "não encontrado" como prova', () => {
  const high = scoreLead({ ...lead(), facts: [] });
  assert.equal(high.score, high.criteria.reduce((total, item) => total + item.points, 0));
  assert.equal(high.priority, 'Alta');
  assert.match(high.criteria.find(item => item.key === 'site').reason, /não prova que ele não exista/);
  assert.equal(high.criteria.reduce((total, item) => total + item.max, 0), 100);
  const outside = scoreLead({ ...lead({ city: 'Recife, PE', segment: 'Padaria' }) });
  assert.ok(outside.score < high.score);
  assert.equal(outside.criteria.find(item => item.key === 'region').points, 0);

  const store = openStore(':memory:');
  const saved = store.saveLead(lead(), 'research');
  const [row] = store.dashboard().leads;
  assert.ok(row.score >= 70);
  assert.equal(row.eligibility, 'no_consent', 'pontuação alta não autoriza mensagens');
  store.giveConsent({ phone: '5584999000000', leadId: saved.id, evidence: 'Formulário 123', consentAt: Date.now() - 1000 });
  assert.equal(store.dashboard().leads[0].eligibility, 'eligible');
  assert.equal(store.dashboard().leads[0].stage, 'eligible');
  store.close();
});

test('mensagem é curta, consultiva e usa apenas fatos observados', () => {
  const message = draftMessage({ ...lead(), profileStatus: 'unknown' });
  assert.ok(message.length < 600);
  assert.match(message, /Olá, equipe Oficina Exemplo/);
  assert.match(message, /não localizei um site próprio/);
  assert.match(message, /talvez eu não tenha encontrado/);
  assert.match(message, /é só me avisar/);
  assert.doesNotMatch(message, /urgente|garant|fatur|lucro|SEO|velocidade|lento|como combinamos|depoimento/i);
  const withCheck = draftMessage({ ...lead({ websiteStatus: 'improve' }) }, {
    siteCheck: { ok: true, https: true, findings: { viewport: false, whatsapp: true, tel: false } },
  });
  assert.match(withCheck, /não declara ajuste para telas de celular/);
  assert.doesNotMatch(draftMessage(lead(), { hasPreview: true }), /https?:\/\//, 'sem link publicado, nenhum link é prometido');
  assert.match(draftMessage(lead(), { previewUrl: 'https://escritorio.example/p/abc' }), /https:\/\/escritorio\.example\/p\/abc/);
  const manual = qualify({ business: 'Teste', segment: 'Climatização', city: 'Natal, RN', website: 'missing', profile: 'improve', phone: '84999990000', observation: 'Sem botão de orçamento.' });
  assert.equal(manual.priority, 'Alta');
  assert.match(manual.findings[2], /não é autorização/);
});

test('deduplica por identificadores comerciais sem unir empresas diferentes', () => {
  const store = openStore(':memory:');
  const first = store.saveLead(lead({ business: 'Frio Bom', cnpj: '12.345.678/0001-90' }), 'research');
  const sameCnpj = store.saveLead(lead({ business: 'Frio Bom Climatização Ltda', cnpj: '12345678000190', source: 'https://example.com/b' }), 'research');
  assert.equal(sameCnpj.id, first.id);
  assert.equal(sameCnpj.merged, true);

  const sameNameOtherCnpj = store.saveLead(lead({ business: 'Frio Bom', cnpj: '98765432000110' }), 'research');
  assert.notEqual(sameNameOtherCnpj.id, first.id, 'mesmo nome com CNPJ diferente é outra empresa');

  const igA = store.saveLead(lead({ business: 'Volts', segment: 'Serviços elétricos', instagram: '@volts_natal' }), 'research');
  const igB = store.saveLead(lead({ business: 'Volts Natal', segment: 'Serviços elétricos', websiteUrl: 'https://www.instagram.com/volts_natal/' }), 'research');
  assert.equal(igB.id, igA.id, 'mesmo perfil social, grafias diferentes');
  const otherHandle = store.saveLead(lead({ business: 'Volts Natal', segment: 'Serviços elétricos', instagram: 'outra_volts' }), 'research');
  assert.notEqual(otherHandle.id, igA.id, 'mesma plataforma não une empresas diferentes');

  const similar = store.saveLead(lead({ business: 'Frio Bom Natal' }), 'research');
  assert.notEqual(similar.id, first.id, 'nomes parecidos não são unidos');
  assert.deepEqual(identifiersOf({ websiteUrl: 'https://www.google.com/maps/place/x' }), []);
  assert.deepEqual(identifiersOf({ websiteUrl: 'https://friobom.com.br/contato' }), ['site:friobom.com.br']);

  const manual = store.saveLead(lead({ business: 'Cadastro Manual', evidence: 'Observação da Jacque.' }), 'manual');
  const researched = store.saveLead(lead({ business: 'Cadastro Manual', evidence: 'Texto da pesquisa.', instagram: 'cadastro_manual' }), 'research');
  assert.equal(researched.id, manual.id);
  assert.equal(store.lead(manual.id).evidence, 'Observação da Jacque.', 'pesquisa não sobrescreve cadastro manual');
  assert.equal(store.lead(manual.id).instagram, 'cadastro_manual', 'mas completa lacunas');
  store.close();
});

test('sem chave ou com falha da API não chama serviços pagos nem cria dados falsos', async t => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  let calls = 0;
  const failures = [];
  const keyless = createProviders(config({ openaiKey: '' }), async () => { calls++; return response({}); });
  const engine = createEngine({ config: config({ openaiKey: '', outreachEnabled: false }), store, providers: keyless, report: error => failures.push(error) });
  await engine.tick(sp('2026-07-07', '02:01'));
  assert.equal(calls, 0);
  assert.equal(store.dashboard().leads.length, 0);
  assert.match(failures[0], /chave_ausente/);
  assert.equal(store.run('research', '2026-07-07').status, 'failed');

  const broken = createProviders(config(), async () => response({ error: { code: 'server_error' } }, 500));
  const engine2 = createEngine({ config: config({ outreachEnabled: false }), store, providers: broken, report: error => failures.push(error) });
  await engine2.tick(sp('2026-07-08', '02:01'));
  assert.equal(store.dashboard().leads.length, 0);
  assert.match(store.run('research', '2026-07-08').summary.error, /HTTP 500/);

  const invalid = createProviders(config(), async () => response({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'não é json' }] }] }));
  await createEngine({ config: config({ outreachEnabled: false }), store, providers: invalid, report: () => {} }).tick(sp('2026-07-09', '02:01'));
  assert.equal(store.dashboard().leads.length, 0);
  assert.equal(store.usageSummary(0).entries, 0, 'nenhum consumo registrado sem resposta válida');
});

test('verificação de site registra só o que foi observado e bloqueia endereços internos', async () => {
  const html = '<html><head><title>Loja</title></head><body><a href="mailto:x@y.z">e-mail</a></body></html>';
  const fetcher = async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
  const lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  const check = await checkWebsite('https://loja.example.com/', { fetcher, lookup, now: Date.parse('2026-07-07T05:00:00Z') });
  assert.equal(check.ok, true);
  assert.equal(check.findings.viewport, false);
  assert.equal(check.findings.whatsapp, false);
  assert.ok(check.notes.some(note => /meta viewport/.test(note)));
  assert.ok(check.notes.every(note => !/velocidade|SEO/i.test(note)));

  let fetched = false;
  const internal = await checkWebsite('https://intranet.example.com/', { fetcher: async () => { fetched = true; }, lookup: async () => [{ address: '10.0.0.5', family: 4 }] });
  assert.equal(internal.ok, false);
  assert.equal(fetched, false);
  const redirected = await checkWebsite('https://loja.example.com/', {
    fetcher: async () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1/admin' } }),
    lookup: async host => host === '127.0.0.1' ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '93.184.216.34', family: 4 }],
  });
  assert.equal(redirected.ok, false);

  const store = openStore(':memory:');
  const saved = store.saveLead(lead({ websiteStatus: 'found', websiteUrl: 'https://loja.example.com/' }), 'research');
  store.setSiteCheck(saved.id, check);
  store.qualify(saved.id);
  const row = store.dashboard().leads[0];
  assert.equal(row.website_status, 'improve');
  assert.match(row.draft, /Visitei o site de vocês e notei que a página inicial não declara ajuste para telas de celular/);
  store.close();
});

test('etapas são persistidas com histórico e status técnico separado do comercial', () => {
  assert.equal(deriveStage({ delivery: 'uncertain' }), 'review');
  assert.equal(deriveStage({ delivery: 'delivered', replied: true }), 'replied');
  assert.equal(deriveStage({ delivery: 'delivered', withdrawn: true }), 'cancelled');
  assert.equal(deriveStage({ consent: true, scoreOk: true, demo: true, qualified: true }), 'qualified');

  const store = openStore(':memory:');
  const saved = store.saveLead(lead(), 'research');
  assert.equal(store.lead(saved.id).stage, 'researched');
  store.qualify(saved.id);
  store.requestPreview(saved.id);
  assert.equal(store.lead(saved.id).stage, 'preview_pending');
  const preview = store.savePreview(saved.id, { business: 'Oficina Exemplo', segment: 'Climatização', city: 'Natal, RN', intro: 'Texto.', services: [] });
  assert.equal(store.lead(saved.id).stage, 'preview_ready');
  store.approvePreview(preview.id);
  assert.equal(store.lead(saved.id).stage, 'awaiting_consent');
  store.giveConsent({ phone: '5584999000000', leadId: saved.id, evidence: 'Protocolo 9', consentAt: Date.now() - 1000 });
  assert.equal(store.lead(saved.id).stage, 'eligible');
  const delivery = store.reserve({ phone: '5584999000000', lead_id: saved.id }, '2026-07-07');
  store.sent(delivery, 'wamid.1');
  assert.equal(store.lead(saved.id).stage, 'send_accepted');
  store.webhookStatus('wamid.1', 'delivered', delivery);
  assert.equal(store.lead(saved.id).stage, 'delivered');
  assert.equal(store.lead(saved.id).commercial_status, 'open', 'entrega não é venda');
  assert.equal(store.reply('5584999000000'), true);
  assert.equal(store.lead(saved.id).stage, 'replied');
  store.setCommercial(saved.id, 'talking');
  store.withdraw('5584999000000');
  assert.equal(store.lead(saved.id).stage, 'cancelled');
  const stages = store.events(saved.id).filter(item => item.kind === 'stage').map(item => item.detail).reverse();
  assert.deepEqual(stages, ['researched', 'qualified', 'preview_pending', 'preview_ready', 'awaiting_consent', 'eligible', 'send_accepted', 'delivered', 'replied', 'cancelled']);
  store.close();
});
