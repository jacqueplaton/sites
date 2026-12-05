// Pacote estático de uma prévia: funciona sem credenciais e não publica nada.
import { normalizeProject, projectPending, renderSite, validateSite } from '../public/site.js';
import { createZip } from './zip.js';

const stamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

export function slug(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'previa';
}

export function exportPackage(input, meta = {}, now = new Date()) {
  const project = normalizeProject(input);
  const html = renderSite(project);
  const validation = validateSite(html, project);
  if (!validation.ok) return { ok: false, validation };
  const pending = projectPending(project);
  const readme = [
    'PRÉVIA DEMONSTRATIVA — ' + project.business,
    '',
    'Gerada em ' + stamp.format(now) + (meta.version ? ' · versão ' + meta.version : '') + (meta.status === 'approved' ? ' · aprovada por Jacque' : ' · ainda não aprovada'),
    'Composição: ' + project.layout + (project.generator ? ' · conteúdo: ' + project.generator : ''),
    project.demo ? 'ATENÇÃO: dados fictícios do modo de teste. Não usar com clientes.' : '',
    '',
    'Fontes consultadas:',
    ...(project.sources.length ? project.sources.map(url => '- ' + url) : ['- (nenhuma registrada)']),
    '',
    'Itens a confirmar antes da publicação:',
    ...(pending.length ? pending.map(item => '- ' + item) : ['- nenhum']),
    '',
    'Avisos da validação:',
    ...(validation.warnings.length ? validation.warnings.map(item => '- ' + item) : ['- nenhum']),
    '',
    'Antes de colocar no ar:',
    '1. Revise e confirme todas as informações com a empresa e obtenha a autorização dela para publicar.',
    '2. Use apenas fotos e marcas autorizadas pela empresa.',
    '3. Remova a meta "robots noindex" e o aviso de prévia somente na versão final aprovada.',
    '4. Inclua dados estruturados (LocalBusiness) apenas com endereço, horário e contatos confirmados.',
    '5. Publique em uma hospedagem configurada. Exportar este pacote não coloca o site no ar.',
  ].filter(line => line !== null).join('\n');
  const files = [
    { name: 'index.html', data: html },
    { name: 'robots.txt', data: 'User-agent: *\nDisallow: /\n' },
    { name: 'LEIA-ME.txt', data: readme + '\n' },
    { name: 'projeto.json', data: JSON.stringify(project, null, 2) + '\n' },
  ];
  return { ok: true, validation, zip: createZip(files, now), filename: 'previa-' + slug(project.business) + (meta.version ? '-v' + meta.version : '') + '.zip' };
}
