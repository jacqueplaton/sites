// Regras do SDR compartilhadas pelo servidor e pelo SDR manual do navegador:
// pontuação com critérios explícitos, prioridade e rascunho de mensagem.
// A pontuação mede atratividade comercial. Elegibilidade para receber
// mensagens é calculada à parte, a partir da autorização registrada.

export const WEBSITE_STATUS = {
  not_found: 'A busca não localizou site próprio',
  improve: 'Site com ponto de melhoria observado',
  found: 'Site encontrado',
  unknown: 'Site ainda não verificado',
};

export const PROFILE_STATUS = {
  not_found: 'A busca não localizou Perfil da Empresa no Google',
  improve: 'Perfil no Google com ponto de melhoria observado',
  found: 'Perfil no Google encontrado',
  unknown: 'Perfil no Google ainda não verificado',
};

export const DEFAULT_CONTEXT = {
  city: 'Natal, RN',
  region: ['Natal', 'Parnamirim', 'São Gonçalo do Amarante', 'Macaíba', 'Extremoz'],
  niches: ['clínicas odontológicas', 'climatização', 'serviços elétricos'],
  minimumScore: 70,
};

export function plain(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();
}

// Palavras-chave por nicho para reconhecer variações do segmento informado.
const NICHE_HINTS = [
  { pattern: /odont|dent|sorriso|ortodon|implante/, label: 'odontologia' },
  { pattern: /clima|ar condicionado|refrigera|split/, label: 'climatização' },
  { pattern: /eletric|eletrica|eletricista|instalacoes eletricas/, label: 'serviços elétricos' },
];

function nicheMatch(segment, niches) {
  const value = plain(segment);
  if (!value) return '';
  for (const niche of niches) {
    const target = plain(niche);
    if (!target) continue;
    if (value.includes(target) || target.includes(value)) return niche;
    const hint = NICHE_HINTS.find(item => item.pattern.test(target));
    if (hint && hint.pattern.test(value)) return niche;
  }
  return '';
}

function regionMatch(city, context) {
  const value = plain(String(city ?? '').split(/[,/-]/)[0]);
  if (!value) return '';
  const places = [String(context.city ?? '').split(',')[0], ...(context.region ?? [])];
  return places.find(place => plain(place) && plain(place) === value) ?? '';
}

export function scoreLead(lead, context = DEFAULT_CONTEXT) {
  const criteria = [];
  const add = (key, label, points, max, reason) => criteria.push({ key, label, points, max, reason });

  const website = {
    not_found: [30, 'A busca não localizou site próprio. Isso não prova que ele não exista.'],
    improve: [28, 'Ponto de melhoria observado no site.'],
    unknown: [10, 'Site ainda não verificado.'],
    found: [4, 'Site encontrado, sem ponto de melhoria registrado.'],
  }[lead.websiteStatus] ?? [10, 'Site ainda não verificado.'];
  add('site', 'Oportunidade de site', website[0], 30, website[1]);

  const profile = {
    improve: [20, 'Ponto de melhoria observado no Perfil da Empresa no Google.'],
    not_found: [16, 'A busca não localizou Perfil da Empresa no Google.'],
    unknown: [6, 'Perfil no Google ainda não verificado.'],
    found: [4, 'Perfil no Google encontrado, sem ponto de melhoria registrado.'],
  }[lead.profileStatus] ?? [6, 'Perfil no Google ainda não verificado.'];
  add('google', 'Presença no Google', profile[0], 20, profile[1]);

  add('source', 'Fonte verificável', lead.source ? 10 : 0, 10,
    lead.source ? 'Há uma fonte pública registrada.' : 'Sem fonte pública registrada.');

  const facts = Array.isArray(lead.facts) ? lead.facts.length : 0;
  const evidence = facts >= 3 ? 15 : facts === 2 ? 11 : facts === 1 ? 8 : lead.evidence ? 6 : 0;
  add('evidence', 'Evidências observadas', evidence, 15,
    facts ? facts + (facts === 1 ? ' fato registrado com origem.' : ' fatos registrados com origem.')
      : lead.evidence ? 'Apenas um resumo da observação.' : 'Nenhuma evidência registrada.');

  const niche = nicheMatch(lead.segment, context.niches ?? []);
  add('niche', 'Nicho prioritário', niche ? 10 : 3, 10, niche ? 'Corresponde ao nicho "' + niche + '".' : 'Fora dos nichos prioritários configurados.');

  const place = regionMatch(lead.city, context);
  add('region', 'Região atendida', place ? 10 : 0, 10, place ? 'Localizada em ' + place + '.' : 'Fora da região configurada ou cidade desconhecida.');

  const identifiers = [lead.cnpj, lead.profileUrl, lead.websiteUrl, lead.instagram].filter(Boolean).length;
  add('identity', 'Identificação comercial', identifiers ? 5 : 0, 5,
    identifiers ? 'Possui identificador comercial (CNPJ, perfil, site ou rede social).' : 'Sem identificador comercial além do nome.');

  const score = Math.max(0, Math.min(100, criteria.reduce((total, item) => total + item.points, 0)));
  return { score, priority: priorityOf(score), criteria };
}

export function priorityOf(score) {
  return score >= 70 ? 'Alta' : score >= 45 ? 'Média' : 'Baixa';
}

function siteFinding(check) {
  if (!check?.ok || !check.findings) return '';
  if (check.findings.viewport === false) return 'a página inicial não declara ajuste para telas de celular';
  if (check.findings.whatsapp === false && check.findings.tel === false) return 'não encontrei na página inicial um link direto para WhatsApp ou telefone';
  if (check.https === false) return 'o endereço do site ainda não usa conexão segura (https)';
  return '';
}

// Rascunho curto e consultivo, montado só com fatos verificados pelo sistema.
// Não cita velocidade, SEO, faturamento, urgência ou relação prévia.
export function draftMessage(lead, options = {}) {
  const business = String(lead.business ?? '').trim();
  const segment = String(lead.segment ?? '').trim().toLocaleLowerCase('pt-BR');
  const city = String(lead.city ?? '').split(',')[0].trim();
  const lines = ['Olá, equipe ' + business + '! Tudo bem?', ''];
  lines.push('Aqui é Jacque Platon, especialista em presença digital, sites e Google para pequenos negócios.');

  const finding = siteFinding(options.siteCheck ?? lead.siteCheck);
  if (finding) {
    lines.push('Visitei o site de vocês e notei que ' + finding + '.');
  } else if (lead.websiteStatus === 'not_found') {
    lines.push('Pesquisando ' + segment + (city ? ' em ' + city : '') + ', não localizei um site próprio de vocês nos resultados que consultei (talvez eu não tenha encontrado).');
  } else if (lead.profileStatus === 'not_found') {
    lines.push('Pesquisando ' + segment + (city ? ' em ' + city : '') + ', não localizei o Perfil da Empresa de vocês no Google nos resultados que consultei.');
  } else {
    lines.push('Encontrei vocês pesquisando ' + segment + (city ? ' em ' + city : '') + '.');
  }

  if (options.previewUrl) {
    lines.push('Preparei uma prévia conceitual de página para vocês avaliarem: ' + options.previewUrl);
  } else if (options.hasPreview) {
    lines.push('Preparei uma prévia conceitual de página. Posso enviar para vocês avaliarem?');
  } else if (['not_found', 'improve'].includes(lead.websiteStatus) || finding) {
    lines.push('Posso mostrar uma ideia de página para apresentar os serviços e facilitar os pedidos de orçamento?');
  } else {
    lines.push('Posso compartilhar algumas ideias para facilitar que clientes encontrem e falem com vocês?');
  }
  lines.push('', 'Se preferir não receber mensagens, é só me avisar.');
  return lines.join('\n').slice(0, 900);
}
