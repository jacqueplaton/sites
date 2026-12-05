// Renderizador das prévias do construtor. Recebe somente dados estruturados,
// escapa todo o texto e gera HTML estático sem JavaScript. Nada vindo do
// modelo ou de páginas pesquisadas é interpretado como código.

export const LAYOUTS = {
  clinica: 'Clínica e saúde',
  climatizacao: 'Climatização',
  eletrica: 'Serviços elétricos',
  geral: 'Negócio local',
};

// Paletas da composição "geral" (compatíveis com os projetos antigos).
export const PALETTES = {
  solar: { accent: '#f7a751', onAccent: '#24190d', tint: '#fff1de', dark: '#211b17', surface: '#faf7f3', text: '#201810', muted: '#4d4339' },
  coastal: { accent: '#5fe2cf', onAccent: '#0d322c', tint: '#def8f3', dark: '#122923', surface: '#f1faf7', text: '#112a25', muted: '#3c5650' },
  studio: { accent: '#bfb2ff', onAccent: '#251952', tint: '#eee9ff', dark: '#201934', surface: '#f7f4ff', text: '#251a39', muted: '#4c4362' },
};

// Cores usadas por cada composição; os pares texto/fundo são verificados
// nos testes com a razão de contraste mínima de 4,5:1.
export const LAYOUT_COLORS = {
  clinica: { surface: '#f5f8f7', card: '#ffffff', text: '#15302b', muted: '#465955', accent: '#1d6b64', onAccent: '#ffffff', tint: '#e2efed' },
  climatizacao: { surface: '#f3f7fb', card: '#ffffff', text: '#0c2340', muted: '#3d5068', accent: '#0a5cb8', onAccent: '#ffffff', hero: '#0c2340', onHero: '#ffffff', highlight: '#ffd166', onHighlight: '#0c2340' },
  eletrica: { surface: '#f7f6f2', card: '#ffffff', text: '#1b1d21', muted: '#4a4d52', hero: '#15171a', onHero: '#f5f5f0', accent: '#ffc93c', onAccent: '#15171a' },
};

export function contrastRatio(foreground, background) {
  const luminance = hex => {
    const [r, g, b] = hex.slice(1).match(/../g).map(part => {
      const channel = parseInt(part, 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

export function escapeHtml(value) {
  const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, character => characters[character]);
}

export function normalizePhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (/^[1-9]\d\d{8,9}$/.test(digits)) return '55' + digits;
  if (/^55[1-9]\d\d{8,9}$/.test(digits)) return digits;
  return '';
}

export function parseServices(value) {
  if (Array.isArray(value)) {
    return value.flatMap(item => {
      const name = String(item?.name ?? item ?? '').replace(/\s+/g, ' ').trim().slice(0, 95);
      return name ? [{ name, detail: String(item?.detail ?? '').replace(/\s+/g, ' ').trim().slice(0, 240) }] : [];
    }).slice(0, 8);
  }
  return String(value ?? '').split(/\r?\n/).flatMap(line => {
    const [title, ...detail] = line.split('|');
    const name = title.trim().slice(0, 95);
    return name ? [{ name, detail: detail.join('|').trim().slice(0, 240) }] : [];
  }).slice(0, 8);
}

function lines(value, limit, size) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/\r?\n/);
  return list.map(item => String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, size)).filter(Boolean).slice(0, limit);
}

function clean(value, size) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, size);
}

export function layoutFor(segment) {
  const value = String(segment ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (/odont|dent|clinic|consultorio|saude|fisio|estetic/.test(value)) return 'clinica';
  if (/clima|ar.condicionado|refrigera|split/.test(value)) return 'climatizacao';
  if (/eletric|eletricista|energia|solar/.test(value)) return 'eletrica';
  return 'geral';
}

// Converte projetos antigos (tema + serviços em texto) e novos para um formato único.
export function normalizeProject(input = {}) {
  const legacy = !input.version;
  const layout = Object.hasOwn(LAYOUTS, input.layout) ? input.layout
    : legacy && input.theme ? 'geral' : layoutFor(input.segment);
  const phone = normalizePhone(input.phone);
  return {
    version: 3,
    leadId: typeof input.leadId === 'string' ? input.leadId : null,
    business: clean(input.business, 96),
    segment: clean(input.segment, 75),
    city: clean(input.city, 75),
    serviceArea: clean(input.serviceArea, 160),
    layout,
    palette: Object.hasOwn(PALETTES, input.palette) ? input.palette : Object.hasOwn(PALETTES, input.theme) ? input.theme : 'solar',
    headline: clean(input.headline, 110),
    intro: clean(input.intro, 360),
    services: parseServices(input.services),
    pending: lines(input.pending, 8, 160),
    phone,
    // Projetos antigos tinham o WhatsApp digitado pela própria Jacque no construtor.
    phoneVerified: !!phone && (input.phoneVerified === true || (legacy && input.phoneVerified === undefined)),
    sources: lines(input.sources, 8, 600).filter(url => /^https?:\/\//.test(url)),
    demo: input.demo === true,
    generator: clean(input.generator, 60),
  };
}

export function projectPending(project) {
  const pending = [...project.pending];
  const add = item => { if (!pending.some(existing => existing.toLowerCase() === item.toLowerCase())) pending.push(item); };
  if (!project.services.length) add('Confirmar com a empresa a lista de serviços oferecidos.');
  if (!project.serviceArea) add('Confirmar a área de atendimento.');
  if (!project.phoneVerified) add('Confirmar o WhatsApp ou telefone da empresa para ativar o botão de contato.');
  return pending.slice(0, 10);
}

function whatsappLink(project) {
  if (!project.phoneVerified || !project.phone) return '';
  return 'https://wa.me/' + project.phone + '?text=' + encodeURIComponent('Olá! Vi a página de ' + project.business + ' e gostaria de mais informações.');
}

function monogram(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('pt-BR');
}

const baseCss = '*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0}a{color:inherit}'
  + 'a:focus-visible{outline:3px solid currentColor;outline-offset:4px}'
  + '.skip{position:absolute;left:12px;top:-60px;padding:10px 14px;background:#fff;color:#111;z-index:9;border-radius:8px}.skip:focus{top:12px}'
  + '.wrap{width:min(1120px,calc(100% - 40px));margin:auto}'
  + '.notice{background:#1f1f1f;color:#fff;font:600 13px/1.45 system-ui,sans-serif;padding:9px 0;text-align:center}.notice p{margin:0}'
  + '.pending{border:2px dashed currentColor;border-radius:14px;padding:18px 20px;margin:0 0 48px}.pending h2{font-size:1.05rem;margin:0 0 8px}.pending ul{margin:0;padding-left:20px}'
  + '.svc-empty{margin:0;padding:18px;border-radius:12px;border:1px dashed currentColor}'
  + '@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}';

function noticeBar(project) {
  return '<div class="notice" role="note"><p>Prévia demonstrativa para avaliação de ' + escapeHtml(project.business)
    + '. Não é o site oficial da empresa.</p></div>';
}

function pendingBox(pending) {
  if (!pending.length) return '';
  return '<aside class="pending" aria-labelledby="pendencias"><h2 id="pendencias">Itens a confirmar antes da publicação</h2><ul>'
    + pending.map(item => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul></aside>';
}

function servicesMarkup(services, kind) {
  if (!services.length) return '<p class="svc-empty">Lista de serviços a confirmar com a empresa.</p>';
  if (kind === 'rows') {
    return '<ol class="rows">' + services.map((service, index) => '<li><span class="num" aria-hidden="true">'
      + String(index + 1).padStart(2, '0') + '</span><div><h3>' + escapeHtml(service.name) + '</h3>'
      + (service.detail ? '<p>' + escapeHtml(service.detail) + '</p>' : '') + '</div></li>').join('') + '</ol>';
  }
  if (kind === 'checks') {
    return '<ul class="checks">' + services.map(service => '<li><h3>' + escapeHtml(service.name) + '</h3>'
      + (service.detail ? '<p>' + escapeHtml(service.detail) + '</p>' : '') + '</li>').join('') + '</ul>';
  }
  return '<div class="cards">' + services.map(service => '<article class="card"><h3>' + escapeHtml(service.name) + '</h3>'
    + (service.detail ? '<p>' + escapeHtml(service.detail) + '</p>' : '') + '</article>').join('') + '</div>';
}

function contactBlock(project, link, heading) {
  if (link) {
    return '<section class="contact" id="contato" aria-labelledby="contato-titulo"><div><h2 id="contato-titulo">' + heading
      + '</h2><p>Envie sua dúvida ou pedido de orçamento pelo WhatsApp.</p></div><a class="cta" href="' + escapeHtml(link)
      + '" target="_blank" rel="noopener noreferrer">Falar pelo WhatsApp</a></section>';
  }
  return '<section class="contact" id="contato" aria-labelledby="contato-titulo"><div><h2 id="contato-titulo">' + heading
    + '</h2><p>Contato a confirmar. O botão de WhatsApp aparece depois que o número da empresa for verificado.</p></div></section>';
}

function heroCta(link) {
  return link
    ? '<a class="cta" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">Falar pelo WhatsApp</a>'
    : '<a class="cta" href="#servicos">Ver serviços</a>';
}

function page(project, css, body, theme) {
  const title = project.business + (project.city ? ' em ' + project.city : '') + (project.segment ? ' | ' + project.segment : '');
  const description = project.intro || project.headline || (project.segment + ' em ' + project.city + '.');
  return '<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">\n'
    + '<meta name="robots" content="noindex, nofollow">\n'
    + '<title>' + escapeHtml(title.slice(0, 120)) + '</title>\n'
    + '<meta name="description" content="' + escapeHtml(description.slice(0, 200)) + '">\n'
    + '<meta name="theme-color" content="' + theme + '">\n'
    + '<style>' + baseCss + css + '</style>\n</head>\n<body>\n'
    + '<a class="skip" href="#conteudo">Pular para o conteúdo</a>\n' + noticeBar(project) + '\n' + body + '\n</body>\n</html>\n';
}

function clinicLayout(project, link, pending) {
  const c = LAYOUT_COLORS.clinica;
  const css = 'body{background:' + c.surface + ';color:' + c.text + ';font:17px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}'
    + 'h1,h2,h3{font-family:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;font-weight:600;letter-spacing:-.01em}'
    + '.top{background:' + c.card + ';border-bottom:1px solid #d5e2df}.nav{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:72px}'
    + '.brand{display:flex;gap:10px;align-items:center;font-weight:700;text-decoration:none}.mark{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:' + c.tint + ';color:' + c.accent + ';font-family:Georgia,serif}'
    + '.nav a.link{color:' + c.accent + ';font-weight:600}'
    + '.hero{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(260px,.9fr);gap:clamp(24px,5vw,64px);align-items:center;padding:clamp(48px,9vw,104px) 0}'
    + '.eyebrow{color:' + c.accent + ';font-weight:700;letter-spacing:.06em;text-transform:uppercase;font-size:.8rem;margin:0 0 14px}'
    + 'h1{font-size:clamp(2.3rem,6vw,4.2rem);line-height:1.05;margin:0}.lead{font-size:clamp(1.1rem,2.2vw,1.35rem);color:' + c.text + ';margin:18px 0 0}.intro{color:' + c.muted + ';max-width:56ch;margin:14px 0 28px}'
    + '.cta{display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:12px 22px;border-radius:999px;background:' + c.accent + ';color:' + c.onAccent + ';font-weight:700;text-decoration:none}.cta:hover{filter:brightness(1.1)}'
    + '.info{background:' + c.card + ';border-radius:24px;padding:26px;box-shadow:0 18px 50px -30px #15302b66}.info h2{font-size:1.3rem;margin:0 0 14px}.info dl{margin:0;display:grid;gap:12px}.info dt{font-size:.8rem;text-transform:uppercase;letter-spacing:.06em;color:' + c.muted + '}.info dd{margin:2px 0 0;font-weight:600}'
    + '.section{padding:56px 0;border-top:1px solid #d5e2df}.section>h2,.contact h2{font-size:clamp(1.8rem,4vw,2.6rem);margin:0 0 26px}'
    + '.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px}.card{background:' + c.card + ';border-radius:18px;padding:22px 22px 22px 58px;position:relative;overflow-wrap:anywhere}'
    + '.card:before{content:"";position:absolute;left:22px;top:26px;width:20px;height:20px;border-radius:50%;background:' + c.tint + ';box-shadow:inset 0 0 0 6px ' + c.accent + '}'
    + '.card h3{margin:0;font-size:1.2rem}.card p{margin:8px 0 0;color:' + c.muted + '}'
    + '.contact{display:flex;justify-content:space-between;align-items:center;gap:24px;background:' + c.tint + ';border-radius:24px;padding:30px;margin:8px 0 48px}.contact p{margin:0;color:' + c.muted + '}'
    + '.foot{border-top:1px solid #d5e2df;padding:24px 0;color:' + c.muted + ';font-size:.95rem}.foot p{margin:0}'
    + '@media(max-width:760px){.hero{grid-template-columns:1fr}.contact{flex-direction:column;align-items:flex-start}}';
  const info = '<aside class="info" aria-label="Atendimento"><h2>Atendimento</h2><dl>'
    + '<div><dt>Cidade</dt><dd>' + escapeHtml(project.city || 'A confirmar') + '</dd></div>'
    + '<div><dt>Área atendida</dt><dd>' + escapeHtml(project.serviceArea || 'A confirmar') + '</dd></div>'
    + '<div><dt>Contato</dt><dd>' + (link ? 'WhatsApp verificado' : 'A confirmar') + '</dd></div></dl></aside>';
  const body = '<header class="top"><nav class="nav wrap" aria-label="Menu"><a class="brand" href="#conteudo"><span class="mark" aria-hidden="true">'
    + escapeHtml(monogram(project.business)) + '</span>' + escapeHtml(project.business) + '</a><a class="link" href="#servicos">Serviços</a></nav></header>\n'
    + '<main id="conteudo" class="wrap"><section class="hero"><div><p class="eyebrow">' + escapeHtml(project.segment) + ' · ' + escapeHtml(project.city) + '</p>'
    + '<h1>' + escapeHtml(project.business) + '</h1>' + (project.headline ? '<p class="lead">' + escapeHtml(project.headline) + '</p>' : '')
    + (project.intro ? '<p class="intro">' + escapeHtml(project.intro) + '</p>' : '<p class="intro"></p>') + heroCta(link) + '</div>' + info + '</section>'
    + '<section class="section" id="servicos" aria-labelledby="servicos-titulo"><h2 id="servicos-titulo">Serviços</h2>' + servicesMarkup(project.services, 'cards') + '</section>'
    + contactBlock(project, link, 'Fale com a clínica') + pendingBox(pending) + '</main>\n'
    + '<footer class="foot"><div class="wrap"><p><strong>' + escapeHtml(project.business) + '</strong> · ' + escapeHtml(project.city) + '</p></div></footer>';
  return page(project, css, body, c.accent);
}

function climateLayout(project, link, pending) {
  const c = LAYOUT_COLORS.climatizacao;
  const area = project.serviceArea
    ? '<ul class="chips">' + project.serviceArea.split(/[,;]/).map(part => part.trim()).filter(Boolean).slice(0, 10).map(part => '<li>' + escapeHtml(part) + '</li>').join('') + '</ul>'
    : '<p class="muted">Área de atendimento a confirmar.</p>';
  const css = 'body{background:' + c.surface + ';color:' + c.text + ';font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
    + 'h1,h2,h3{letter-spacing:-.03em;line-height:1.1}'
    + '.hero{background:' + c.hero + ';color:' + c.onHero + ';clip-path:polygon(0 0,100% 0,100% 88%,0 100%);padding-bottom:clamp(56px,9vw,96px)}'
    + '.nav{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:72px}.brand{font-weight:800;text-decoration:none;font-size:1.05rem}.nav a.link{font-weight:600;text-decoration:none;border-bottom:2px solid ' + c.highlight + '}'
    + '.hero-body{padding:clamp(40px,8vw,92px) 0 0;max-width:780px}.tag{display:inline-block;background:' + c.highlight + ';color:' + c.onHighlight + ';font-weight:800;font-size:.82rem;padding:5px 12px;border-radius:6px;margin:0 0 18px}'
    + 'h1{font-size:clamp(2.4rem,7vw,4.9rem);font-weight:850;margin:0}.lead{font-size:clamp(1.1rem,2.4vw,1.4rem);margin:18px 0 0;font-weight:600}.intro{max-width:58ch;margin:12px 0 28px;color:#dfe8f3}'
    + '.cta{display:inline-flex;align-items:center;justify-content:center;min-height:52px;padding:12px 24px;border-radius:10px;background:' + c.highlight + ';color:' + c.onHighlight + ';font-weight:800;text-decoration:none}.cta:hover{filter:brightness(1.05)}'
    + '.section{padding:48px 0}.section>h2,.contact h2{font-size:clamp(1.8rem,4.4vw,2.8rem);margin:0 0 22px}.muted{color:' + c.muted + '}'
    + '.rows{list-style:none;margin:0;padding:0;display:grid;gap:2px;background:#d4e0ee;border-radius:16px;overflow:hidden}.rows li{display:flex;gap:20px;align-items:flex-start;background:' + c.card + ';padding:20px 22px;overflow-wrap:anywhere}'
    + '.num{font-weight:850;font-size:1.4rem;color:' + c.accent + ';min-width:2.2ch}.rows h3{margin:2px 0 0;font-size:1.2rem}.rows p{margin:6px 0 0;color:' + c.muted + '}'
    + '.chips{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0}.chips li{background:' + c.card + ';border:1px solid #c5d5e8;border-radius:999px;padding:6px 14px;font-weight:600}'
    + '.contact{display:flex;justify-content:space-between;align-items:center;gap:24px;border:2px solid ' + c.text + ';border-radius:16px;padding:28px;margin:8px 0 48px}.contact p{margin:0;color:' + c.muted + '}.contact .cta{background:' + c.accent + ';color:' + c.onAccent + '}'
    + '.foot{background:' + c.hero + ';color:' + c.onHero + ';padding:22px 0}.foot p{margin:0}'
    + '.dock{position:sticky;bottom:0;display:none;padding:10px 16px;background:' + c.card + ';border-top:1px solid #c5d5e8}.dock .cta{width:100%;background:' + c.accent + ';color:' + c.onAccent + '}'
    + '@media(max-width:640px){.contact{flex-direction:column;align-items:flex-start}.dock{display:block}.rows li{gap:12px}}';
  const body = '<header class="hero"><div class="wrap"><nav class="nav" aria-label="Menu"><a class="brand" href="#conteudo">' + escapeHtml(project.business)
    + '</a><a class="link" href="#servicos">Serviços</a></nav><div class="hero-body"><p class="tag">' + escapeHtml(project.segment) + ' · ' + escapeHtml(project.city) + '</p>'
    + '<h1>' + escapeHtml(project.business) + '</h1>' + (project.headline ? '<p class="lead">' + escapeHtml(project.headline) + '</p>' : '')
    + '<p class="intro">' + escapeHtml(project.intro) + '</p>' + heroCta(link) + '</div></div></header>\n'
    + '<main id="conteudo" class="wrap"><section class="section" id="servicos" aria-labelledby="servicos-titulo"><h2 id="servicos-titulo">Serviços</h2>' + servicesMarkup(project.services, 'rows') + '</section>'
    + '<section class="section" aria-labelledby="area-titulo"><h2 id="area-titulo">Onde atende</h2>' + area + '</section>'
    + contactBlock(project, link, 'Peça seu orçamento') + pendingBox(pending) + '</main>\n'
    + (link ? '<div class="dock"><a class="cta" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">Pedir orçamento pelo WhatsApp</a></div>\n' : '')
    + '<footer class="foot"><div class="wrap"><p><strong>' + escapeHtml(project.business) + '</strong> · ' + escapeHtml(project.city) + '</p></div></footer>';
  return page(project, css, body, c.hero);
}

function electricLayout(project, link, pending) {
  const c = LAYOUT_COLORS.eletrica;
  const css = 'body{background:' + c.surface + ';color:' + c.text + ';font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}'
    + 'h1,h2,h3{font-family:"Arial Narrow","Roboto Condensed","Helvetica Neue",system-ui,sans-serif;font-stretch:condensed;text-transform:uppercase;letter-spacing:.01em;line-height:1}'
    + '.hero{background:' + c.hero + ';color:' + c.onHero + ';position:relative}.hero:after{content:"";display:block;height:14px;background:repeating-linear-gradient(-45deg,' + c.accent + ' 0 18px,' + c.hero + ' 18px 36px)}'
    + '.nav{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:70px;border-bottom:1px solid #ffffff22}.brand{display:flex;align-items:center;gap:10px;font-weight:800;text-decoration:none;text-transform:uppercase;letter-spacing:.04em}'
    + '.bolt{width:30px;height:30px;background:' + c.accent + ';clip-path:polygon(55% 0,15% 58%,45% 58%,35% 100%,85% 38%,55% 38%,70% 0)}.nav a.link{font-weight:700;color:' + c.accent + ';text-decoration:none}'
    + '.hero-body{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(220px,.8fr);gap:32px;align-items:end;padding:clamp(48px,9vw,104px) 0 clamp(40px,6vw,72px)}'
    + '.kicker{color:' + c.accent + ';font-weight:800;letter-spacing:.12em;text-transform:uppercase;font-size:.8rem;margin:0 0 12px}h1{font-size:clamp(2.8rem,9vw,6rem);margin:0}'
    + '.lead{font-size:clamp(1.1rem,2.4vw,1.35rem);margin:18px 0 0;font-weight:600}.intro{color:#d9d9d2;max-width:56ch;margin:12px 0 0}'
    + '.panel{border:2px solid ' + c.accent + ';padding:20px}.panel p{margin:0 0 16px;color:#d9d9d2}'
    + '.cta{display:inline-flex;align-items:center;justify-content:center;min-height:52px;padding:12px 22px;background:' + c.accent + ';color:' + c.onAccent + ';font-weight:800;text-transform:uppercase;letter-spacing:.05em;text-decoration:none}.cta:hover{filter:brightness(1.07)}'
    + '.section{padding:56px 0}.section>h2,.contact h2{font-size:clamp(2rem,5vw,3.2rem);margin:0 0 24px}'
    + '.checks{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:0;border-top:3px solid ' + c.text + '}'
    + '.checks li{padding:20px 18px 20px 46px;border-bottom:1px solid #c9c7bd;position:relative;overflow-wrap:anywhere}.checks li:before{content:"";position:absolute;left:14px;top:24px;width:16px;height:16px;background:' + c.text + '}'
    + '.checks h3{font-size:1.35rem;margin:0}.checks p{margin:6px 0 0;color:' + c.muted + '}'
    + '.contact{display:flex;justify-content:space-between;align-items:center;gap:24px;background:' + c.hero + ';color:' + c.onHero + ';padding:30px;margin:0 0 48px}.contact p{margin:8px 0 0;color:#d9d9d2}'
    + '.foot{border-top:3px solid ' + c.text + ';padding:22px 0;color:' + c.muted + '}.foot p{margin:0}'
    + '@media(max-width:720px){.hero-body{grid-template-columns:1fr}.contact{flex-direction:column;align-items:flex-start}}';
  const body = '<header class="hero"><div class="wrap"><nav class="nav" aria-label="Menu"><a class="brand" href="#conteudo"><span class="bolt" aria-hidden="true"></span>'
    + escapeHtml(project.business) + '</a><a class="link" href="#servicos">Serviços</a></nav><div class="hero-body"><div><p class="kicker">' + escapeHtml(project.segment) + ' · ' + escapeHtml(project.city) + '</p>'
    + '<h1>' + escapeHtml(project.business) + '</h1>' + (project.headline ? '<p class="lead">' + escapeHtml(project.headline) + '</p>' : '')
    + '<p class="intro">' + escapeHtml(project.intro) + '</p></div><div class="panel"><p>' + escapeHtml(project.serviceArea ? 'Atende: ' + project.serviceArea : 'Área de atendimento a confirmar.') + '</p>' + heroCta(link) + '</div></div></div></header>\n'
    + '<main id="conteudo" class="wrap"><section class="section" id="servicos" aria-labelledby="servicos-titulo"><h2 id="servicos-titulo">Serviços</h2>' + servicesMarkup(project.services, 'checks') + '</section>'
    + contactBlock(project, link, 'Solicite atendimento') + pendingBox(pending) + '</main>\n'
    + '<footer class="foot"><div class="wrap"><p><strong>' + escapeHtml(project.business) + '</strong> · ' + escapeHtml(project.city) + '</p></div></footer>';
  return page(project, css, body, c.hero);
}

function generalLayout(project, link, pending) {
  const t = PALETTES[project.palette] ?? PALETTES.solar;
  const css = ':root{color-scheme:light}body{background:' + t.surface + ';color:' + t.text + ';font:16px/1.6 system-ui,sans-serif}'
    + '.top{background:' + t.dark + ';color:#fff}.nav{min-height:76px;display:flex;justify-content:space-between;gap:16px;align-items:center}.brand{display:flex;align-items:center;gap:10px;font-weight:750;text-decoration:none}'
    + '.mark{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:' + t.accent + ';color:' + t.onAccent + ';font-size:14px}.nav a.link{font-weight:600;text-decoration:none}'
    + '.hero{overflow:hidden;background:' + t.dark + ';color:#fff}.hero-inner{position:relative;isolation:isolate;padding:clamp(64px,12vw,132px) 0}'
    + '.hero-inner:after{content:"";position:absolute;z-index:-1;width:440px;height:440px;right:-140px;top:-80px;border:1px solid ' + t.accent + ';border-radius:47%;box-shadow:0 0 0 36px rgba(255,255,255,.045),0 0 0 74px rgba(255,255,255,.035);opacity:.46;transform:rotate(28deg)}'
    + '.location{color:' + t.accent + ';font-weight:700;font-size:15px;margin:0 0 14px}h1{max-width:13ch;overflow-wrap:anywhere;font-size:clamp(2.35rem,7.4vw,5.6rem);line-height:1;letter-spacing:-.05em;margin:0}'
    + '.lead{font-size:clamp(1.1rem,2.2vw,1.35rem);margin:18px 0 0;font-weight:600}.intro{max-width:55ch;color:#eeedf1;font-size:1.06rem;margin:12px 0 28px}'
    + '.cta{display:inline-flex;align-items:center;min-height:50px;justify-content:center;padding:11px 18px;border-radius:11px;background:' + t.accent + ';color:' + t.onAccent + ';font-weight:750;text-decoration:none}.cta:hover{filter:brightness(1.08)}'
    + '.section{padding:60px 0}.section>h2,.contact h2{font-size:clamp(1.74rem,4vw,2.7rem);line-height:1.1;letter-spacing:-.04em;margin:0 0 24px}'
    + '.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr));gap:14px}.card{padding:22px;border-radius:15px;border:1px solid #160d191a;background:#fff;overflow-wrap:anywhere}.card h3{font-size:1.12rem;line-height:1.3;margin:0}.card p{margin:9px 0 0;color:' + t.muted + '}'
    + '.contact{display:flex;align-items:center;justify-content:space-between;gap:24px;background:' + t.tint + ';padding:29px;border-radius:16px;margin:0 0 55px}.contact h2{margin:0 0 8px}.contact p{margin:0}'
    + '.foot{border-top:1px solid #160d1920;padding:24px 0;color:' + t.muted + '}.foot p{margin:0}'
    + '@media(max-width:520px){.wrap{width:calc(100% - 32px)}.section{padding:44px 0}.contact{align-items:flex-start;flex-direction:column;padding:22px}.hero-inner:after{right:-340px}}';
  const body = '<header class="top"><nav class="nav wrap" aria-label="Menu"><a class="brand" href="#conteudo"><span class="mark" aria-hidden="true">' + escapeHtml(monogram(project.business))
    + '</span>' + escapeHtml(project.business) + '</a><a class="link" href="#servicos">Serviços</a></nav></header>\n'
    + '<main id="conteudo"><section class="hero"><div class="hero-inner wrap"><p class="location">' + escapeHtml(project.segment) + ' · ' + escapeHtml(project.city) + '</p><h1>' + escapeHtml(project.business) + '</h1>'
    + (project.headline ? '<p class="lead">' + escapeHtml(project.headline) + '</p>' : '') + '<p class="intro">' + escapeHtml(project.intro || 'Conheça os serviços de ' + project.business + ' em ' + project.city + '.') + '</p>' + heroCta(link) + '</div></section>\n'
    + '<div class="wrap"><section class="section" id="servicos" aria-labelledby="servicos-titulo"><h2 id="servicos-titulo">Serviços</h2>' + servicesMarkup(project.services, 'cards') + '</section>'
    + contactBlock(project, link, 'Fale com a equipe') + pendingBox(pending) + '</div></main>\n'
    + '<footer class="foot"><div class="wrap"><p><strong>' + escapeHtml(project.business) + '</strong> · ' + escapeHtml(project.city) + '</p></div></footer>';
  return page(project, css, body, t.dark);
}

export function renderSite(input) {
  const project = normalizeProject(input);
  const link = whatsappLink(project);
  const pending = projectPending(project);
  const render = { clinica: clinicLayout, climatizacao: climateLayout, eletrica: electricLayout }[project.layout] ?? generalLayout;
  return render(project, link, pending);
}

function decode(value) {
  return value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// Verificação antes de aprovar, exportar ou publicar uma prévia.
export function validateSite(html, input) {
  const project = normalizeProject(input);
  const errors = [];
  const warnings = [];
  if (!/<html lang="pt-BR">/.test(html)) errors.push('O documento precisa declarar lang="pt-BR".');
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.trim() ?? '';
  if (!title) errors.push('Título da página ausente.');
  else if (title.length > 120) warnings.push('Título longo; mecanismos de busca podem cortá-lo.');
  const description = /<meta name="description" content="([^"]*)">/.exec(html)?.[1]?.trim() ?? '';
  if (!description) errors.push('Descrição da página ausente.');
  if (!/<meta name="viewport" content="width=device-width,initial-scale=1">/.test(html)) errors.push('Meta viewport ausente.');
  if (!/<meta name="robots" content="noindex, nofollow">/.test(html)) errors.push('Prévias precisam de noindex.');
  const handlers = (html.match(/<[^>]+>/g) ?? []).some(tag => /\son\w+\s*=/i.test(tag.replace(/"[^"]*"/g, '""')));
  if (/<script|<iframe|<object|<embed/i.test(html) || handlers) errors.push('O HTML contém código ativo, que não é permitido em prévias.');
  if ((html.match(/<h1[\s>]/g) ?? []).length !== 1) errors.push('A página precisa de exatamente um título principal (h1).');
  if (!project.business) errors.push('Nome da empresa ausente.');
  const ids = new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), match => match[1]));
  for (const [, raw] of html.matchAll(/\shref="([^"]*)"/g)) {
    const href = decode(raw);
    if (href.startsWith('#')) {
      if (!ids.has(href.slice(1))) errors.push('Link interno sem destino: ' + href);
      continue;
    }
    let url;
    try { url = new URL(href); } catch { errors.push('Link inválido: ' + href.slice(0, 80)); continue; }
    if (url.protocol !== 'https:') { errors.push('Link sem https: ' + href.slice(0, 80)); continue; }
    if (url.hostname === 'wa.me') {
      const number = url.pathname.slice(1);
      if (!project.phoneVerified || number !== project.phone) errors.push('Botão de WhatsApp sem contato verificado da empresa.');
    }
  }
  if (!project.services.length) warnings.push('Nenhum serviço confirmado; a prévia mostra a lista como pendente.');
  if (!project.phoneVerified) warnings.push('Sem contato verificado da empresa; a prévia não exibe botão de WhatsApp.');
  if (!project.intro) warnings.push('Texto principal vazio.');
  const pending = projectPending(project);
  if (pending.length) warnings.push(pending.length + (pending.length === 1 ? ' item a confirmar' : ' itens a confirmar') + ' antes da publicação.');
  return { ok: errors.length === 0, errors: Array.from(new Set(errors)), warnings };
}
