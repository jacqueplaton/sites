import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { assembleProject, sanitizeCopy } from '../server/agents/construtor.js';
import { exportPackage } from '../server/export.js';
import { createHttpServer } from '../server/http.js';
import { openStore } from '../server/store.js';
import { readZip } from '../server/zip.js';
import { LAYOUT_COLORS, PALETTES, contrastRatio, normalizeProject, renderSite, validateSite } from '../public/site.js';
import { config, lead } from './helpers.js';

const verified = { business: 'Clínica Sol', segment: 'Clínica odontológica', city: 'Natal, RN', services: ['Clareamento', 'Limpeza'], source: 'https://example.com/sol', facts: [], id: 'lead-1' };

test('cada nicho tem composição própria, com contraste adequado', () => {
  const clinic = renderSite({ ...verified, version: 3, layout: 'clinica', intro: 'Atendimento.' });
  const climate = renderSite({ ...verified, version: 3, layout: 'climatizacao', intro: 'Atendimento.' });
  const electric = renderSite({ ...verified, version: 3, layout: 'eletrica', intro: 'Atendimento.' });
  assert.match(clinic, /class="info" aria-label="Atendimento"/);
  assert.match(clinic, /Palatino/);
  assert.match(climate, /<ol class="rows">/);
  assert.match(climate, /Onde atende/);
  assert.match(electric, /<ul class="checks">/);
  assert.match(electric, /font-stretch:condensed/);
  assert.notEqual(clinic.replace(/#[0-9a-f]{6}/gi, ''), climate.replace(/#[0-9a-f]{6}/gi, ''), 'não é só troca de cor');

  for (const [name, colors] of Object.entries(LAYOUT_COLORS)) {
    assert.ok(contrastRatio(colors.text, colors.surface) >= 4.5, name + ' texto');
    assert.ok(contrastRatio(colors.muted, colors.surface) >= 4.5, name + ' texto secundário');
    assert.ok(contrastRatio(colors.onAccent, colors.accent) >= 4.5, name + ' botão');
    if (colors.hero) assert.ok(contrastRatio(colors.onHero, colors.hero) >= 4.5, name + ' destaque');
    if (colors.highlight) assert.ok(contrastRatio(colors.onHighlight, colors.highlight) >= 4.5, name + ' selo');
  }
  for (const [name, palette] of Object.entries(PALETTES)) {
    assert.ok(contrastRatio(palette.onAccent, palette.accent) >= 4.5, name);
    assert.ok(contrastRatio(palette.muted, palette.surface) >= 4.5, name);
  }
});

test('renderizador escapa conteúdo, mantém metadados e só mostra WhatsApp com contato verificado', () => {
  const hostile = { version: 3, business: '<script>alert(1)</script> Elétrica', segment: 'Serviços elétricos', city: 'Natal, RN', intro: '" onmouseover="x', services: [{ name: '<img src=x onerror=alert(1)>', detail: 'javascript:alert(1)' }], phone: '84999990000' };
  const html = renderSite(hostile);
  assert.doesNotMatch(html, /<script>|<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<html lang="pt-BR">/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /Prévia demonstrativa/);
  assert.doesNotMatch(html, /wa\.me/, 'número sem verificação não vira botão');
  assert.equal(validateSite(html, hostile).ok, true);

  const confirmed = renderSite({ ...hostile, phoneVerified: true });
  assert.match(confirmed, /https:\/\/wa\.me\/5584999990000/);
  assert.equal(validateSite(confirmed, { ...hostile, phoneVerified: true }).ok, true);
  assert.equal(validateSite(confirmed, hostile).ok, false, 'validação recusa botão sem verificação');
  assert.equal(validateSite(html.replace('noindex, nofollow', 'index'), hostile).ok, false);
  assert.equal(validateSite(html.replace('</body>', '<a href="javascript:alert(1)">x</a></body>'), hostile).ok, false);

  const legacy = normalizeProject({ business: 'Antiga', segment: 'Climatização', city: 'Natal, RN', services: 'Instalação | Split\nLimpeza', phone: '84999990000', theme: 'coastal' });
  assert.equal(legacy.layout, 'geral');
  assert.equal(legacy.palette, 'coastal');
  assert.equal(legacy.services.length, 2);
  assert.equal(legacy.phoneVerified, true, 'projetos antigos tinham o WhatsApp digitado pela Jacque');
});

test('construtor usa apenas serviços confirmados e remove contatos ou links inventados pelo modelo', () => {
  const project = assembleProject(verified, {
    leadId: 'lead-1', layout: 'clinica', headline: 'Sorrisos em Natal www.falso.com',
    intro: 'Ligue (84) 99999-0000 ou acesse https://falso.example para agendar. <b>Equipe</b>',
    services: [{ index: 1, summary: 'Limpeza periódica.' }, { index: 7, summary: 'Implante inventado' }, { index: 1, summary: 'repetido' }],
    pending: ['Confirmar horários'],
  }, 'openai:teste');
  assert.deepEqual(project.services, [{ name: 'Limpeza', detail: 'Limpeza periódica.' }]);
  assert.doesNotMatch(project.intro + project.headline, /\d{4}-\d{4}|https?:|www\.|<b>/);
  assert.equal(project.phone, '');
  assert.equal(project.phoneVerified, false);
  assert.deepEqual(project.sources, ['https://example.com/sol']);
  assert.equal(sanitizeCopy('contato@empresa.com.br responde', 80), 'responde');

  const empty = assembleProject({ ...verified, services: [] }, { leadId: 'lead-1', layout: 'clinica', headline: '', intro: '', services: [], pending: [] }, 'modelo local');
  const html = renderSite(empty);
  assert.match(html, /Lista de serviços a confirmar/);
  assert.match(html, /Itens a confirmar antes da publicação/);
  assert.match(html, /Confirmar o WhatsApp ou telefone da empresa/);
  assert.doesNotMatch(html, /avalia(ç|c)ões|depoimento|\bCRO\b|R\$/);
});

test('exporta pacote estático validado sem credenciais', () => {
  const result = exportPackage({ ...verified, sources: [verified.source], version: 3, layout: 'eletrica', intro: 'Texto.' }, { version: 2, status: 'approved' }, new Date('2026-07-07T12:00:00Z'));
  assert.equal(result.ok, true);
  const files = readZip(result.zip);
  assert.deepEqual(Array.from(files.keys()), ['index.html', 'robots.txt', 'LEIA-ME.txt', 'projeto.json']);
  assert.match(files.get('index.html'), /noindex/);
  assert.match(files.get('robots.txt'), /Disallow: \//);
  assert.match(files.get('LEIA-ME.txt'), /Exportar este pacote não coloca o site no ar/);
  assert.match(files.get('LEIA-ME.txt'), /https:\/\/example\.com\/sol/);
  assert.match(result.filename, /^previa-clinica-sol-v2\.zip$/);
  assert.equal(exportPackage({ business: '', segment: '', city: '' }).ok, false);
});

test('painel edita, versiona, restaura, aprova, exporta e só publica com hospedagem configurada', async t => {
  const store = openStore(':memory:');
  const saved = store.saveLead(lead(), 'research');
  const first = store.savePreview(saved.id, { version: 3, business: 'Oficina Exemplo', segment: 'Climatização', city: 'Natal, RN', intro: 'Primeira.', layout: 'climatizacao' });
  const conf = config({ previewHosting: false, publicOrigin: '' });
  const server = createHttpServer({ config: conf, store }).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await once(server, 'close'); store.close(); });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const edited = await post('/api/leads/' + saved.id + '/previews', { project: { business: 'Oficina Exemplo', segment: 'Climatização', city: 'Natal, RN', intro: 'Segunda versão.', services: 'Instalação | Split', phone: '84999990000', phoneVerified: true, layout: 'climatizacao' } });
  assert.equal(edited.status, 201);
  const second = await edited.json();
  assert.equal(second.version, 2);
  assert.equal(second.validation.ok, true);
  const brief = await (await fetch(base + '/api/leads/' + saved.id + '/brief')).json();
  assert.equal(brief.previewVersion, 2);
  assert.equal(brief.intro, 'Segunda versão.');

  const restored = await (await post('/api/previews/' + first.id + '/restore', {})).json();
  assert.equal(restored.version, 3);
  assert.equal(JSON.parse(store.lead(saved.id).proposal).intro, 'Primeira.');
  const versions = await (await fetch(base + '/api/leads/' + saved.id + '/previews')).json();
  assert.deepEqual(versions.previews.map(item => item.version), [3, 2, 1]);

  const html = await fetch(base + '/api/previews/' + second.id + '/html');
  assert.match(html.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await post('/api/previews/' + second.id + '/approve', {})).status, 200);
  assert.equal(store.lead(saved.id).stage, 'awaiting_consent');
  const zip = await fetch(base + '/api/previews/' + second.id + '/export');
  assert.equal(zip.headers.get('content-type'), 'application/zip');
  assert.match(readZip(Buffer.from(await zip.arrayBuffer())).get('index.html'), /wa\.me\/5584999990000/);

  const publish = await post('/api/previews/' + second.id + '/publish', { publish: true });
  assert.equal(publish.status, 409);
  assert.match((await publish.json()).error, /hospedagem de prévias não está configurada/i);
  const manual = await post('/api/export', { project: { business: 'Manual', segment: 'Climatização', city: 'Natal, RN', services: 'Instalação' } });
  assert.equal(manual.status, 200);
});

test('link privado da prévia aprovada é servido sem login e com noindex', async t => {
  const store = openStore(':memory:');
  const saved = store.saveLead(lead(), 'research');
  const version = store.savePreview(saved.id, { version: 3, business: 'Oficina Exemplo', segment: 'Climatização', city: 'Natal, RN', intro: 'Texto.' });
  const conf = config({ previewHosting: true, publicOrigin: 'https://escritorio.example', adminPassword: 'senha-local-protegida-123' });
  const server = createHttpServer({ config: conf, store }).listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await once(server, 'close'); store.close(); });
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.throws(() => store.publishPreview(version.id, true), /Aprove a versão/);
  store.approvePreview(version.id);
  const token = store.publishPreview(version.id, true);
  const page = await fetch(base + '/p/' + token);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await page.text(), /Oficina Exemplo/);
  assert.equal((await fetch(base + '/p/' + 'x'.repeat(24))).status, 404);
  assert.equal((await fetch(base + '/api/painel')).status, 401, 'o restante continua protegido');
  store.publishPreview(version.id, false);
  assert.equal((await fetch(base + '/p/' + token)).status, 404);
});
