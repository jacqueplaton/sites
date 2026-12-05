import { COMMERCIAL, DELIVERY, ELIGIBILITY, STAGES, STAGE_ORDER } from './stages.js';
import { priorityOf, WEBSITE_STATUS, PROFILE_STATUS } from './sdr-rules.js';

const get = id => document.getElementById(id);
const runLabels = { running: 'Em andamento', ok: 'Concluída', partial: 'Parcial', failed: 'Falhou', interrupted: 'Interrompida', missed: 'Janela perdida' };
const runKinds = { research: 'Pesquisa e prévias', outreach: 'Envios pelo WhatsApp', 'research-demo': 'Pesquisa de teste' };
const clock = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' });
const numbers = new Intl.NumberFormat('pt-BR');
const ACTIVE_HIDDEN = new Set(['cancelled']);

function element(tag, className, text) {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text !== undefined) value.textContent = text;
  return value;
}

function action(label, handler, className = 'button compact secondary') {
  const control = element('button', className, label);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

function link(label, href, className = 'text-button night-link') {
  const anchor = element('a', className, label);
  anchor.href = href;
  if (/^https?:/.test(href)) {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  return anchor;
}

export async function api(path, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  let response;
  try {
    response = await fetch(path, { cache: 'no-store', ...options });
  } catch {
    throw new Error('Não foi possível falar com o servidor do escritório. Verifique se ele está ligado.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'O servidor da automação está indisponível.');
    error.details = result?.validation;
    throw error;
  }
  return result;
}

export async function download(path, data, fallbackName) {
  const response = await fetch(path, data === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const error = new Error(result?.error || 'Não foi possível exportar.');
    error.details = result?.validation;
    throw error;
  }
  const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const anchor = element('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function formatCost(summary) {
  if (!summary.entries) return 'sem consumo registrado';
  if (summary.cost === null || summary.cost === undefined) return 'custo desconhecido (preços não configurados)';
  return summary.cost.toLocaleString('pt-BR', { style: 'currency', currency: summary.currency || 'USD', maximumFractionDigits: 4 });
}

function cycleLines(run) {
  if (!run) return ['Ainda sem execuções.'];
  const s = run.summary ?? {};
  const when = clock.format(run.finished_at ?? run.started_at);
  const head = (runKinds[run.kind] ?? run.kind) + ' · ' + (runLabels[run.status] ?? run.status) + ' · ' + when;
  if (run.kind === 'outreach') {
    return [head, (s.eligible ?? 0) + ' aptos · ' + (s.accepted ?? 0) + ' aceitos pela Meta · ' + (s.uncertain ?? 0) + ' sem confirmação · ' + (s.rejected ?? 0) + ' recusados', s.error].filter(Boolean);
  }
  return [
    head,
    (s.researched ?? 0) + ' empresas com fonte · ' + (s.created ?? 0) + ' novas · ' + (s.merged ?? 0) + ' unidas a registros existentes',
    (s.checked ?? 0) + ' sites verificados · ' + (s.qualified ?? 0) + ' qualificadas · ' + (s.sites ?? 0) + ' prévias' + (s.previewFailures ? ' · ' + s.previewFailures + ' prévias falharam' : ''),
    s.ungrounded ? s.ungrounded + ' resultados descartados por falta de fonte consultada' : '',
    s.error || s.buildError || '',
  ].filter(Boolean);
}

export function renderCycle(container, runs) {
  container.replaceChildren();
  const latest = ['research', 'research-demo', 'outreach'].map(kind => runs.find(run => run.kind === kind)).filter(Boolean)
    .sort((a, b) => b.started_at - a.started_at);
  if (!latest.length) {
    container.append(element('p', 'empty-copy', 'Ainda sem execuções. Use a pesquisa de teste para ver o fluxo com dados fictícios.'));
    return;
  }
  for (const run of latest.slice(0, 2)) {
    const block = element('div', 'cycle-block' + (run.kind === 'research-demo' ? ' is-demo' : ''));
    const [head, ...rest] = cycleLines(run);
    block.append(element('strong', '', head));
    for (const line of rest) block.append(element('p', 'empty-copy', line));
    container.append(block);
  }
}

function renderSchedule(settings) {
  const cards = get('night-schedule');
  cards.replaceChildren();
  const end = (time, hours) => {
    const [h, m] = time.split(':').map(Number);
    const total = Math.min(h * 60 + m + hours * 60, 24 * 60);
    return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  };
  for (const schedule of [
    { title: 'Pesquisa e prévias', at: settings.researchTime, detail: 'Até ' + settings.maxResults + ' empresas, ' + settings.searchCalls + ' buscas e ' + settings.maxProposals + ' prévias · janela até ' + end(settings.researchTime, settings.researchWindowHours) },
    { title: 'Envios pelo WhatsApp', at: settings.sendTime, detail: 'Até ' + settings.maxSends + ' envios por dia, só para autorizados · janela até ' + end(settings.sendTime, settings.sendWindowHours) },
    { title: 'Mercado', at: settings.city, detail: settings.niches.join(' · ') },
  ]) {
    const card = element('article', 'panel night-schedule-card');
    card.append(element('h2', '', schedule.title), element('strong', '', schedule.at), element('p', '', schedule.detail));
    cards.append(card);
  }
}

function renderControls(status, settings, refresh, notify) {
  const box = get('routine-controls');
  box.replaceChildren();
  if (!status) {
    box.append(element('p', 'empty-copy', 'O agendador não está ativo neste processo.'));
    return;
  }
  for (const [routine, title] of [['discovery', 'Pesquisa e prévias às ' + settings.researchTime], ['outreach', 'Envios às ' + settings.sendTime]]) {
    const state = status.routines[routine];
    const row = element('div', 'routine-row');
    const text = element('div');
    text.append(element('strong', '', title));
    const label = !state.configured ? 'Desativada na configuração do servidor' : state.paused ? 'Pausada no painel' : 'Ativa · horário de Brasília';
    text.append(element('p', 'empty-copy', label));
    const toggle = action(state.active ? 'Pausar' : 'Iniciar', async () => {
      toggle.disabled = true;
      try {
        await api('/api/controls', { routine, paused: state.active });
        notify(state.active ? 'Rotina pausada.' : 'Rotina iniciada.');
        await refresh();
      } catch (error) { notify(error.message); }
      finally { toggle.disabled = false; }
    }, state.active ? 'button compact secondary' : 'button compact primary');
    if (!state.configured) {
      toggle.disabled = true;
      toggle.title = 'Configure as credenciais no servidor e reinicie para habilitar.';
    }
    row.append(text, toggle);
    box.append(row);
  }
  get('run-demo').disabled = status.busy;
}

function renderConfig(settings) {
  const missing = get('config-missing');
  missing.replaceChildren();
  if (!settings.missing.length) missing.append(element('li', 'ok', 'Integrações configuradas.'));
  for (const item of settings.missing) missing.append(element('li', '', item));
  const visible = get('config-visible');
  visible.replaceChildren();
  const rows = [
    ['Fuso', settings.timeZone],
    ['Região', settings.region.join(', ')],
    ['Pontuação mínima para envio', String(settings.minimumScore)],
    ['Modelo de pesquisa', settings.researchModel + (settings.openaiConfigured ? '' : ' (sem chave)')],
    ['Modelo do construtor', settings.builderModel + (settings.openaiConfigured ? '' : ' (sem chave; usa modelo local)')],
    ['Verificação de sites', settings.siteCheck ? 'Ativada' : 'Desativada'],
    ['Template do WhatsApp', settings.template ? settings.template + (settings.templateParams.length ? ' · ' + settings.templateParams.join(', ') : '') : 'Não configurado'],
    ['Webhook', settings.webhookConfigured ? 'Configurado' : 'Não configurado'],
    ['Hospedagem de prévias', settings.previewHosting ? 'Ativada (link privado)' : 'Desativada (apenas exportação)'],
    ['Preços de referência', settings.prices.configured ? settings.prices.currency + (settings.prices.referenceDate ? ' · ' + settings.prices.referenceDate : '') : 'Não informados'],
  ];
  for (const [term, value] of rows) visible.append(element('dt', '', term), element('dd', '', value));
}

function renderUsage(usage) {
  const box = get('usage-summary');
  box.replaceChildren();
  for (const [label, summary] of [['Hoje', usage.today], ['Últimos 30 dias', usage.last30]]) {
    const block = element('div', 'usage-block');
    block.append(element('strong', '', label));
    block.append(element('p', 'empty-copy', numbers.format(summary.input) + ' tokens de entrada · ' + numbers.format(summary.output) + ' de saída'));
    block.append(element('p', 'empty-copy', numbers.format(summary.searches) + ' buscas · ' + numbers.format(summary.requests) + ' chamadas · ' + numbers.format(summary.messages) + ' mensagens'));
    block.append(element('p', 'empty-copy', 'Estimativa: ' + formatCost(summary)));
    box.append(block);
  }
  box.append(element('p', 'empty-copy', 'A API tem cobrança própria, separada do uso do chat. Testes e dados de demonstração não entram no consumo.'));
}

function renderRuns(runs) {
  const history = get('night-history');
  history.replaceChildren();
  if (!runs.length) history.append(element('li', 'empty-copy', 'Ainda sem execuções.'));
  for (const run of runs) {
    const record = element('li');
    const [head, ...rest] = cycleLines(run);
    const content = element('div');
    content.append(element('strong', '', head.split(' · ').slice(0, 2).join(' · ')));
    for (const line of rest) content.append(element('p', 'empty-copy', line));
    const usage = Array.isArray(run.summary?.usage) ? run.summary.usage.filter(Boolean) : [];
    if (usage.length) {
      const prompt = usage.reduce((total, use) => total + (use?.input ?? 0), 0);
      const result = usage.reduce((total, use) => total + (use?.output ?? 0), 0);
      content.append(element('p', 'empty-copy', prompt + ' tokens de entrada · ' + result + ' de saída'));
    }
    const time = element('time', '', clock.format(run.started_at));
    time.dateTime = new Date(run.started_at).toISOString();
    record.append(content, time);
    history.append(record);
  }
}

const EVENT_LABELS = { stage: 'Etapa', created: 'Novo', merged: 'Unido', preview: 'Prévia', approved: 'Aprovada', consent: 'Autorização', withdrawn: 'Cancelamento', reply: 'Resposta', commercial: 'Comercial', discarded: 'Descartado', restored: 'Reativado', preview_error: 'Falha na prévia', preview_request: 'Prévia solicitada', published: 'Link', unpublished: 'Link', site_check: 'Site', draft: 'Rascunho' };

function renderEvents(events) {
  const list = get('night-events');
  list.replaceChildren();
  if (!events.length) list.append(element('li', 'empty-copy', 'Sem eventos.'));
  for (const item of events.slice(0, 25)) {
    const detail = item.kind === 'stage' ? STAGES[item.detail] ?? item.detail : item.kind === 'commercial' ? COMMERCIAL[item.detail] ?? item.detail : item.detail;
    const record = element('li');
    const content = element('div');
    content.append(element('strong', '', item.business), element('p', 'empty-copy', (EVENT_LABELS[item.kind] ?? item.kind) + ' · ' + detail));
    const time = element('time', '', clock.format(item.at));
    time.dateTime = new Date(item.at).toISOString();
    record.append(content, time);
    list.append(record);
  }
}

export function setupAutomation({ notify, openBrief, onData = () => {} }) {
  const permissionForm = get('consent-form');
  const optOutForm = get('optout-form');
  const stageFilter = get('stage-filter');
  const search = get('queue-search');
  const expanded = new Set();
  let pending;
  let latest = null;

  for (const key of STAGE_ORDER) stageFilter.append(new Option(STAGES[key], key));
  stageFilter.append(new Option('Descartados', 'discarded'));

  async function openProposal(id) {
    try { openBrief(await api('/api/leads/' + id + '/brief')); }
    catch (error) { notify(error.message); }
  }

  function chip(text, className = 'state-chip') {
    return element('span', className, text);
  }

  function leadCard(row) {
    const card = element('article', 'night-lead' + (row.demo ? ' is-demo' : '') + (row.discarded_at ? ' is-discarded' : ''));
    const head = element('div', 'panel-heading');
    const title = element('h3', '', row.business);
    if (row.demo) title.append(' ', chip('Demonstração', 'demo-chip'));
    const priority = priorityOf(row.score);
    head.append(title, chip(priority + ' · ' + row.score, 'priority-chip ' + priority.toLocaleLowerCase('pt-BR')));
    card.append(head);
    const researched = row.researched_at ? 'pesquisa em ' + dayFormat.format(row.researched_at) : 'cadastro manual';
    card.append(element('p', 'detail-subtitle', row.segment + ' · ' + row.city + ' · ' + researched));

    const chips = element('div', 'chip-row');
    chips.append(chip('Etapa: ' + (STAGES[row.stage] ?? row.stage), 'state-chip stage-' + row.stage));
    chips.append(chip(ELIGIBILITY[row.eligibility] ?? row.eligibility, 'state-chip eligibility-' + row.eligibility));
    if (row.delivery) chips.append(chip('Meta: ' + (DELIVERY[row.delivery] ?? row.delivery), 'state-chip delivery'));
    card.append(chips);
    card.append(element('p', 'night-evidence', row.evidence));

    const why = element('details', 'night-details');
    why.append(element('summary', '', 'Por que esta prioridade'));
    const criteria = element('ul', 'criteria');
    for (const item of row.criteria) {
      const entry = element('li');
      entry.append(element('strong', '', item.label + ' ' + item.points + '/' + item.max), element('span', '', ' ' + item.reason));
      criteria.append(entry);
    }
    why.append(criteria);

    const facts = element('details', 'night-details');
    facts.append(element('summary', '', 'Fatos, fontes e presença digital'));
    const factList = element('ul', 'criteria');
    factList.append(element('li', '', WEBSITE_STATUS[row.website_status] ?? WEBSITE_STATUS.unknown));
    factList.append(element('li', '', PROFILE_STATUS[row.profile_status] ?? PROFILE_STATUS.unknown));
    factList.append(element('li', '', 'Área de atendimento: ' + (row.service_area || 'desconhecida')));
    factList.append(element('li', '', 'Serviços confirmados: ' + (row.services.length ? row.services.join(', ') : 'desconhecidos')));
    for (const fact of row.facts) {
      const item = element('li', '', fact.text + ' ');
      if (fact.source) item.append(link('fonte', fact.source));
      factList.append(item);
    }
    if (row.site_check && !row.site_check.ok) factList.append(element('li', '', 'Verificação do site sem resposta: ' + (row.site_check.error || 'erro HTTP ' + row.site_check.status)));
    facts.append(factList);

    const draftBox = element('details', 'night-details');
    draftBox.append(element('summary', '', 'Mensagem para revisar' + (row.draft_edited ? ' (editada)' : '')));
    const draft = element('textarea');
    draft.rows = 7;
    draft.maxLength = 1500;
    draft.value = row.draft;
    draft.setAttribute('aria-label', 'Mensagem para ' + row.business);
    const draftActions = element('div', 'actions');
    draftActions.append(
      action('Copiar', async () => {
        try { await navigator.clipboard.writeText(draft.value); notify('Mensagem copiada.'); }
        catch { draft.select(); notify('Mensagem selecionada. Use o comando de copiar do aparelho.'); }
      }),
      action('Salvar rascunho', async () => {
        try { await api('/api/leads/' + row.id + '/draft', { draft: draft.value }); notify('Rascunho salvo.'); }
        catch (error) { notify(error.message); }
      }),
      action('Voltar ao texto automático', async () => {
        try { const result = await api('/api/leads/' + row.id + '/draft', { draft: '' }); draft.value = result.draft; notify('Rascunho automático restaurado.'); }
        catch (error) { notify(error.message); }
      }, 'text-button'),
    );
    draftBox.append(draft, draftActions, element('p', 'empty-copy', 'O envio automático usa o template aprovado na Meta; este rascunho é para revisão e envio manual.'));

    for (const details of [why, facts, draftBox]) {
      const key = row.id + ':' + details.firstChild.textContent;
      details.open = expanded.has(key);
      details.addEventListener('toggle', () => (details.open ? expanded.add(key) : expanded.delete(key)));
    }
    card.append(why, facts, draftBox);

    const preview = row.latest_preview;
    const previewText = row.preview_requested_at ? 'Prévia em preparação.'
      : preview ? 'Prévia versão ' + preview.version + (preview.status === 'approved' ? ' · aprovada' : ' · aguardando revisão') + (preview.published ? ' · link ativo' : '')
        : row.preview_error ? 'Falha na prévia: ' + row.preview_error : 'Sem prévia.';
    card.append(element('p', 'empty-copy', previewText));

    const commercial = element('label', 'commercial-select');
    commercial.append(element('span', '', 'Status comercial'));
    const select = element('select');
    for (const [value, label] of Object.entries(COMMERCIAL)) select.append(new Option(label, value));
    select.value = row.commercial_status;
    select.addEventListener('change', async () => {
      try { await api('/api/leads/' + row.id + '/commercial', { status: select.value }); notify('Status comercial atualizado.'); }
      catch (error) { notify(error.message); }
    });
    commercial.append(select);

    const controls = element('div', 'actions');
    if (row.source) controls.append(link('Ver fonte', row.source));
    if (!row.discarded_at) {
      controls.append(action(preview ? 'Gerar nova prévia' : 'Gerar prévia', async event => {
        event.currentTarget.disabled = true;
        try {
          const result = await api('/api/leads/' + row.id + '/preview', {});
          notify(result.ai ? 'O construtor está preparando a prévia.' : 'Preparando prévia conceitual sem IA (modelo local).');
          setTimeout(refresh, 1500);
        } catch (error) { notify(error.message); }
      }, 'button compact primary'));
    }
    if (preview) {
      controls.append(action('Abrir no construtor', () => openProposal(row.id)));
      controls.append(action('Exportar pacote', async () => {
        try { await download('/api/previews/' + preview.id + '/export', undefined, 'previa.zip'); }
        catch (error) { notify(error.message); }
      }));
    }
    if (!row.demo && !row.discarded_at) {
      controls.append(action('Registrar autorização', () => {
        permissionForm.elements.leadId.value = row.id;
        permissionForm.elements.phone.focus();
      }, 'text-button'));
    }
    controls.append(action(row.discarded_at ? 'Reativar' : 'Descartar', async () => {
      try { await api('/api/leads/' + row.id + '/discard', { discarded: !row.discarded_at }); await refresh(); }
      catch (error) { notify(error.message); }
    }, 'text-button'));
    card.append(commercial, controls);
    return card;
  }

  function showLeads(rows) {
    const list = get('night-leads');
    const select = permissionForm.elements.leadId;
    const last = select.value;
    const stage = stageFilter.value;
    const keyword = search.value.trim().toLocaleLowerCase('pt-BR');
    const visible = rows.filter(row => {
      if (stage === 'discarded') return !!row.discarded_at;
      if (stage) return row.stage === stage && !row.discarded_at;
      return !row.discarded_at && !ACTIVE_HIDDEN.has(row.stage);
    }).filter(row => !keyword || [row.business, row.segment, row.city].join(' ').toLocaleLowerCase('pt-BR').includes(keyword));
    list.replaceChildren();
    select.replaceChildren(new Option('Selecione uma empresa', ''));
    get('night-count').textContent = visible.length;
    if (!visible.length) {
      list.append(element('p', 'empty-copy', rows.length
        ? 'Nenhuma empresa nesta etapa.'
        : 'A fila está vazia. As empresas pesquisadas de madrugada e os cadastros enviados pelo SDR aparecem aqui. Use a pesquisa de teste para conhecer o fluxo.'));
    }
    for (const row of rows) if (!row.demo && !row.discarded_at) select.append(new Option(row.business + ' · ' + row.city, row.id));
    for (const row of visible) list.append(leadCard(row));
    if (Array.from(select.options).some(option => option.value === last)) select.value = last;
    permissionForm.querySelector('button').disabled = select.options.length <= 1;
  }

  function renderPermissions(contacts) {
    const list = get('permission-list');
    list.replaceChildren();
    for (const record of contacts.slice(0, 6)) {
      const when = record.withdrawn_at ? 'cancelado em ' + dayFormat.format(record.withdrawn_at) : 'autorizado em ' + dayFormat.format(record.consent_at);
      const item = element('li', 'empty-copy', (record.business || 'Contato') + ' · final ' + record.phone.slice(-4) + ' · ' + when + (record.evidence ? ' · ' + record.evidence : ''));
      if (!record.withdrawn_at) {
        item.append(action('Preencher cancelamento', () => {
          optOutForm.elements.phone.value = record.phone;
          optOutForm.elements.phone.focus();
        }, 'text-button'));
      }
      list.append(item);
    }
  }

  function render() {
    if (!latest) return;
    renderSchedule(latest.settings);
    renderControls(latest.status, latest.settings, refresh, notify);
    renderConfig(latest.settings);
    renderCycle(get('night-cycle'), latest.runs);
    showLeads(latest.leads);
    renderRuns(latest.runs);
    renderEvents(latest.events);
    renderPermissions(latest.consents);
    renderUsage(latest.usage);
  }

  async function refresh() {
    if (pending) return pending;
    pending = (async () => {
      const message = get('night-error');
      try {
        latest = await api('/api/painel');
        if (!get('page-automacao').hidden) render();
        message.hidden = true;
        onData(latest);
      } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
        onData(null, error);
      }
    })().finally(() => { pending = null; });
    return pending;
  }

  permissionForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = permissionForm.querySelector('button');
    const { phone, leadId, evidence, consentAt } = Object.fromEntries(new FormData(permissionForm));
    const date = new Date(consentAt);
    if (Number.isNaN(date.getTime())) { notify('Informe a data e a hora da autorização.'); return; }
    submit.disabled = true;
    try {
      await api('/api/consents', { phone, leadId, evidence, consentAt: date.toISOString(), confirmed: permissionForm.elements.confirmed.checked });
      permissionForm.reset();
      notify('Autorização registrada.');
      await refresh();
    } catch (error) { notify(error.message); }
    finally { submit.disabled = false; }
  });

  optOutForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = optOutForm.querySelector('button');
    submit.disabled = true;
    try {
      await api('/api/optouts', { phone: optOutForm.elements.phone.value });
      optOutForm.reset();
      notify('Cancelamento registrado.');
      await refresh();
    } catch (error) { notify(error.message); }
    finally { submit.disabled = false; }
  });

  get('run-demo').addEventListener('click', async event => {
    const control = event.currentTarget;
    if (!confirm('Executar a pesquisa de teste? Ela cria empresas fictícias marcadas como demonstração, sem chamar APIs pagas e sem enviar mensagens.')) return;
    control.disabled = true;
    try {
      await api('/api/runs/demo', { confirmed: true });
      notify('Pesquisa de teste iniciada.');
      setTimeout(refresh, 800);
    } catch (error) { notify(error.message); control.disabled = false; }
  });
  get('clear-demo').addEventListener('click', async () => {
    if (!confirm('Remover todas as empresas e prévias de demonstração? Dados reais não são afetados.')) return;
    try {
      const result = await api('/api/demo/clear', {});
      notify(result.removed + ' registros de demonstração removidos.');
      await refresh();
    } catch (error) { notify(error.message); }
  });
  stageFilter.addEventListener('change', () => latest && showLeads(latest.leads));
  search.addEventListener('input', () => latest && showLeads(latest.leads));
  get('night-reload').addEventListener('click', refresh);

  return {
    refresh,
    render,
    get data() { return latest; },
    async importLead(lead) {
      const websiteStates = { missing: 'not_found', improve: 'improve', good: 'found', unknown: 'unknown' };
      try {
        const result = await api('/api/leads', {
          business: lead.business,
          segment: lead.segment,
          city: lead.city,
          evidence: lead.observation || 'Presença digital informada no cadastro do SDR.',
          websiteStatus: websiteStates[lead.website] ?? 'unknown',
          profileStatus: websiteStates[lead.profile] ?? 'unknown',
        });
        notify(result.merged ? 'Empresa já estava na fila; os dados foram combinados.' : 'Empresa adicionada à fila. O cadastro é independente da autorização de contato.');
        await refresh();
        return true;
      } catch (error) {
        notify(error.message);
        return false;
      }
    },
  };
}
