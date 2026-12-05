// Provedores do modo de teste: empresas fictícias, fontes em domínio .invalid,
// nenhuma chamada de rede, nenhum custo e nenhum envio. Os registros ficam
// marcados como demonstração no banco e no painel.

function cityShort(config) {
  return String(config.city || 'Natal, RN').split(',')[0].trim();
}

export function demoLeads(config) {
  const city = config.city || 'Natal, RN';
  const place = cityShort(config);
  const [first = 'clínicas odontológicas', second = 'climatização', third = 'serviços elétricos'] = config.niches ?? [];
  const base = 'https://pesquisa-ficticia.invalid/';
  return [
    {
      business: 'Sorriso Aurora Odontologia (fictícia)',
      segment: first,
      city,
      serviceArea: '',
      evidence: 'Registro fictício do modo de teste: perfil em diretório sem link para site próprio.',
      source: base + 'sorriso-aurora',
      websiteStatus: 'not_found',
      profileStatus: 'improve',
      websiteUrl: '',
      profileUrl: '',
      cnpj: '',
      instagram: 'demo_sorriso_aurora',
      services: ['Avaliação odontológica', 'Limpeza', 'Clareamento'],
      facts: [
        { text: 'Exemplo fictício: o perfil não informa link de site.', source: base + 'sorriso-aurora' },
        { text: 'Exemplo fictício: o perfil lista três serviços.', source: base + 'sorriso-aurora' },
      ],
    },
    {
      business: 'Brisa Norte Climatização (fictícia)',
      segment: second,
      city,
      serviceArea: place + ', Parnamirim',
      evidence: 'Registro fictício do modo de teste: página em rede social com pedidos de orçamento por mensagem.',
      source: base + 'brisa-norte',
      websiteStatus: 'not_found',
      profileStatus: 'unknown',
      websiteUrl: '',
      profileUrl: '',
      cnpj: '',
      instagram: 'demo_brisa_norte',
      services: ['Instalação de split', 'Higienização', 'Manutenção preventiva'],
      facts: [{ text: 'Exemplo fictício: a página cita atendimento em ' + place + ' e Parnamirim.', source: base + 'brisa-norte' }],
    },
    {
      // Mesmo perfil social com grafia diferente: deve ser unido ao registro acima.
      business: 'Brisa Norte Climatizacao (fictícia)',
      segment: second,
      city,
      serviceArea: '',
      evidence: 'Registro fictício repetido com outra grafia, para demonstrar a deduplicação.',
      source: base + 'brisa-norte-diretorio',
      websiteStatus: 'not_found',
      profileStatus: 'unknown',
      websiteUrl: '',
      profileUrl: '',
      cnpj: '',
      instagram: '@demo_brisa_norte',
      services: ['Carga de gás'],
      facts: [],
    },
    {
      business: 'Volt Certo Elétrica (fictícia)',
      segment: third,
      city,
      serviceArea: '',
      evidence: 'Registro fictício do modo de teste: site encontrado, ainda sem verificação.',
      source: base + 'volt-certo',
      websiteStatus: 'unknown',
      profileStatus: 'found',
      websiteUrl: 'https://volt-certo.invalid/',
      profileUrl: '',
      cnpj: '',
      instagram: '',
      services: [],
      facts: [],
    },
  ].slice(0, config.maxResults ?? 8);
}

export function createDemoProviders(config, construtor) {
  return {
    async research() {
      return { leads: demoLeads(config), discarded: 0, usage: null };
    },
    async build(leads) {
      return construtor.local(leads);
    },
  };
}
