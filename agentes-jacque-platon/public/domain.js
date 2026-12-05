const SITE_LABELS = {
  unknown: 'Site ainda não verificado',
  missing: 'Site não identificado',
  improve: 'Site com oportunidade de melhoria',
  good: 'Site adequado',
};

const PROFILE_LABELS = {
  unknown: 'Perfil no Google ainda não verificado',
  missing: 'Perfil no Google não identificado',
  improve: 'Perfil no Google com oportunidade de melhoria',
  good: 'Perfil no Google bem preenchido',
};

export const themes = {
  solar: { accent: '#f7a751', ink: '#24190d', tint: '#fff1de', dark: '#211b17', surface: '#faf7f3', text: '#201810' },
  coastal: { accent: '#5fe2cf', ink: '#0d322c', tint: '#def8f3', dark: '#122923', surface: '#f1faf7', text: '#112a25' },
  studio: { accent: '#bfb2ff', ink: '#251952', tint: '#eee9ff', dark: '#201934', surface: '#f7f4ff', text: '#251a39' },
};

export function normalizePhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (/^[1-9]\d\d{8,9}$/.test(digits)) return '55' + digits;
  if (/^55[1-9]\d\d{8,9}$/.test(digits)) return digits;
  return '';
}

export function qualify(lead) {
  const websitePoints = { unknown: 14, missing: 58, improve: 48, good: 10 };
  const profilePoints = { unknown: 0, missing: 19, improve: 22, good: 6 };
  const score = Math.min(100,
    (websitePoints[lead.website] ?? 0)
    + (profilePoints[lead.profile] ?? 0)
    + (lead.phone ? 14 : 0)
    + (lead.observation ? 8 : 0)
  );

  const priority = score >= 70 ? 'Alta' : score >= 42 ? 'Média' : 'Baixa';
  const findings = [
    SITE_LABELS[lead.website] ?? SITE_LABELS.unknown,
    PROFILE_LABELS[lead.profile] ?? PROFILE_LABELS.unknown,
    lead.phone ? 'WhatsApp comercial informado' : 'WhatsApp comercial a confirmar',
  ];

  let pitch = 'Eu sou Jacque Platon e trabalho com presença digital. Como vocês recebem pedidos e orçamentos pela internet hoje?';
  if (lead.website === 'missing') {
    pitch = 'Eu sou Jacque Platon e trabalho com sites para negócios locais. Posso te mostrar uma ideia de página para apresentar seus serviços e facilitar os pedidos pelo WhatsApp?';
  } else if (lead.website === 'improve') {
    pitch = 'Eu sou Jacque Platon e trabalho com sites para negócios locais. Posso te mostrar uma ideia para deixar o caminho do site até o pedido de orçamento mais simples?';
  } else if (['improve', 'missing'].includes(lead.profile)) {
    pitch = 'Eu sou Jacque Platon e ajudo negócios locais a aparecerem melhor no Google. Posso compartilhar uma ideia para facilitar que clientes encontrem e entrem em contato com vocês?';
  }

  return { score, priority, findings, message: 'Oi, pessoal da ' + lead.business + '! Tudo bem?\n\n' + pitch };
}

function escapeHtml(value) {
  const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, character => characters[character]);
}

export function parseServices(value) {
  return String(value ?? '').split(/\r?\n/).flatMap(line => {
    const [title, ...detail] = line.split('|');
    const name = title.trim().slice(0, 95);
    return name ? [{ name, detail: detail.join('|').trim().slice(0, 240) }] : [];
  }).slice(0, 8);
}

export function buildHtml(project) {
  const theme = themes[project.theme] ?? themes.solar;
  const name = escapeHtml(project.business);
  const segment = escapeHtml(project.segment);
  const city = escapeHtml(project.city);
  const intro = escapeHtml(project.intro || 'Conheça os serviços de ' + project.business + ' em ' + project.city + '.');
  const phone = normalizePhone(project.phone);
  const contact = phone ? 'https://wa.me/' + phone + '?text=' + encodeURIComponent('Olá! Encontrei ' + project.business + ' pelo site e gostaria de saber mais sobre os serviços.') : '';
  const cards = parseServices(project.services).map(service =>
    '<article class="service"><h3>' + escapeHtml(service.name) + '</h3>'
    + (service.detail ? '<p>' + escapeHtml(service.detail) + '</p>' : '') + '</article>'
  ).join('\n');
  const contactButton = contact
    ? '<a class="cta" href="' + escapeHtml(contact) + '" target="_blank" rel="noopener noreferrer">Falar pelo WhatsApp</a>'
    : '<a class="cta" href="#servicos">Conhecer os serviços</a>';
  const monogram = escapeHtml(project.business.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('pt-BR'));
  const contactSection = contact
    ? '<section class="contact" id="contato"><div><h2>Fale com a equipe</h2><p>Conte o que você precisa e tire suas dúvidas.</p></div>' + contactButton + '</section>'
    : '';
  return '<!doctype html>\n<html lang="pt-BR"><head>\n'
    + '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
    + '<title>' + name + ' em ' + city + ' | ' + segment + '</title>\n'
    + '<meta name="description" content="' + intro + '">\n'
    + '<meta name="theme-color" content="' + theme.dark + '">\n'
    + '<style>\n'
    + ':root{color-scheme:light;--accent:' + theme.accent + ';--ink:' + theme.ink + ';--tint:' + theme.tint
    + ';--dark:' + theme.dark + ';--surface:' + theme.surface + ';--text:' + theme.text + ';font:16px/1.6 system-ui,sans-serif}'
    + '*{box-sizing:border-box}body{margin:0;background:var(--surface);color:var(--text)}a{color:inherit;text-decoration:none}a:focus-visible{outline:3px solid currentColor;outline-offset:5px}'
    + '.wrap{width:min(1120px,calc(100% - 44px));margin:auto}.top{background:var(--dark);color:#fff}.nav{min-height:77px;display:flex;justify-content:space-between;gap:16px;align-items:center}.brand{display:flex;align-items:center;gap:10px;font-weight:750}.mark{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:var(--accent);color:var(--ink);font-size:14px}.nav a:last-child{font-weight:600}'
    + '.hero{overflow:hidden;background:var(--dark);color:#fff}.hero-inner{position:relative;isolation:isolate;padding:clamp(64px,12vw,132px) 0}.hero-inner:after{content:"";position:absolute;z-index:-1;width:440px;height:440px;right:-140px;top:-80px;border:1px solid var(--accent);border-radius:47%;box-shadow:0 0 0 36px rgba(255,255,255,.045),0 0 0 74px rgba(255,255,255,.035),0 0 0 112px rgba(255,255,255,.02);opacity:.46;transform:rotate(28deg)}'
    + '.location{color:var(--accent);font-weight:700;font-size:15px;margin:0 0 14px}.hero h1{max-width:13ch;overflow-wrap:anywhere;font-size:clamp(2.35rem,7.4vw,5.75rem);line-height:1;letter-spacing:-.058em;margin:0}.intro{max-width:55ch;color:#eeedf1;font-size:clamp(1.06rem,2vw,1.28rem);margin:22px 0 28px}.cta{display:inline-flex;align-items:center;min-height:50px;justify-content:center;padding:11px 18px;border-radius:11px;background:var(--accent);color:var(--ink);font-weight:750}.cta:hover{filter:brightness(1.08)}'
    + 'main{display:block}.section{padding:60px 0}.section h2,.contact h2{font-size:clamp(1.74rem,4vw,2.7rem);line-height:1.1;letter-spacing:-.04em;margin:0 0 24px}.services{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr));gap:14px}.service{padding:22px;border-radius:15px;border:1px solid #160d191a;background:#fff;overflow-wrap:anywhere}.service h3{font-size:1.12rem;line-height:1.3;margin:0}.service p{margin:9px 0 0;color:#3e4147}'
    + '.contact{display:flex;align-items:center;justify-content:space-between;gap:24px;background:var(--tint);padding:29px;border-radius:16px;margin:0 0 55px}.contact h2{margin:0 0 8px}.contact p{margin:0}.foot{border-top:1px solid #160d1920;padding:24px 0;color:#3e4147}.foot p{margin:0}.foot strong{color:var(--text)}'
    + '@media(max-width:520px){.wrap{width:calc(100% - 32px)}.nav{min-height:68px}.section{padding:44px 0}.contact{align-items:flex-start;flex-direction:column;padding:22px}.hero-inner:after{right:-340px;opacity:.37}}\n'
    + '</style></head><body>\n'
    + '<header class="top"><nav class="nav wrap" aria-label="Menu"><a class="brand" href="#inicio"><span class="mark" aria-hidden="true">' + monogram + '</span>' + name + '</a><a href="#servicos">Serviços</a></nav></header>\n'
    + '<main id="inicio"><section class="hero"><div class="hero-inner wrap"><p class="location">' + segment + ' · ' + city + '</p><h1>' + name + '</h1><p class="intro">' + intro + '</p>' + contactButton + '</div></section>\n'
    + '<div class="wrap"><section class="section" id="servicos"><h2>Serviços</h2><div class="services">' + cards + '</div></section>' + contactSection + '</div></main>\n'
    + '<footer class="foot"><div class="wrap"><p><strong>' + name + '</strong> · ' + city + '</p></div></footer>\n'
    + '</body></html>\n';
}

