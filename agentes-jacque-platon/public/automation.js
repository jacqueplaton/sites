const get = id => document.getElementById(id);

const deliveryLabels = {
  sending: 'Processando envio',
  accepted: 'Aceito pela Meta',
  sent: 'Enviado',
  delivered: 'Entregue',
  read: 'Lido',
  rejected: 'Recusado pela Meta',
  failed: 'Falha de entrega',
  uncertain: 'Envio sem confirmação',
};

const runLabels = { running: 'Em andamento', ok: 'Concluída', partial: 'Parcial', failed: 'Falhou', interrupted: 'Interrompida' };
const clock = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

function element(tag, className, text) {
  const value = document.createElement(tag);
  if (className) value.className = className;
  if (text !== undefined) value.textContent = text;
  return value;
}

function action(label, handler) {
  const control = element('button', 'button compact secondary', label);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

async function api(path, data) {
  const options = data === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
  const response = await fetch(path, { cache: 'no-store', ...options });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || 'O servidor da automação está indisponível.');
  return result;
}

function renderSchedule(settings) {
  const cards = get('night-schedule');
  cards.replaceChildren();
  for (const schedule of [
    { title: 'Pesquisa e prévias', enabled: settings.discoveryEnabled, at: settings.researchTime, detail: 'Até ' + settings.maxResults + ' empresas e ' + settings.maxProposals + ' prévias' },
    { title: 'Envios pelo WhatsApp', enabled: settings.outreachEnabled, at: settings.sendTime, detail: 'Até ' + settings.maxSends + ' envios por dia' },
    { title: 'Mercado', enabled: true, at: settings.city, detail: settings.niches.join(' · ') },
  ]) {
    const card = element('article', 'panel night-schedule-card');
    card.append(element('h2', '', schedule.title));
    card.append(element('strong', '', schedule.at), element('p', '', schedule.detail));
    if (schedule.title !== 'Mercado') {
      card.append(element('small', 'state-chip', schedule.enabled ? 'Ativa · horário de Brasília' : 'Desativada'));
    }
    cards.append(card);
  }
}

function renderRuns(runs) {
  const history = get('night-history');
  history.replaceChildren();
  if (!runs.length) history.append(element('li', 'empty-copy', 'Ainda sem execuções.'));
  for (const run of runs) {
    const record = element('li');
    const summary = run.summary;
    const type = run.kind === 'research' ? 'Pesquisa' : 'WhatsApp';
    const counts = run.kind === 'research'
      ? [summary.stored ?? 0, ' empresas · ', summary.sites ?? 0, ' prévias'].join('')
      : [summary.accepted ?? 0, ' aceitos · ', summary.uncertain ?? 0, ' sem confirmação'].join('');
    const content = element('div');
    content.append(element('strong', '', type + ' · ' + (runLabels[run.status] ?? run.status)));
    content.append(element('p', 'empty-copy', counts));
    const usage = Array.isArray(summary.usage) ? summary.usage : [];
    if (usage.length) {
      const prompt = usage.reduce((total, use) => total + (use?.input ?? 0), 0);
      const result = usage.reduce((total, use) => total + (use?.output ?? 0), 0);
      content.append(element('p', 'empty-copy', prompt + ' tokens de entrada · ' + result + ' de saída'));
    }
    if (summary.error) content.append(element('p', 'empty-copy', summary.error));
    const time = element('time', '', clock.format(run.started_at));
    time.dateTime = new Date(run.started_at).toISOString();
    record.append(content, time);
    history.append(record);
  }
}

export function setupAutomation({ notify, openBrief }) {
  const permissionForm = get('consent-form');
  const optOutForm = get('optout-form');
  let pending;

  async function openProposal(id) {
    try { openBrief(await api('/api/leads/' + id + '/brief')); }
    catch (error) { notify(error.message); }
  }

  function showLeads(rows) {
    const list = get('night-leads');
    const select = permissionForm.elements.leadId;
    const last = select.value;
    list.replaceChildren();
    select.replaceChildren(new Option('Selecione uma empresa', ''));
    get('night-count').textContent = rows.length;

    if (!rows.length) list.append(element('p', 'empty-copy', 'As empresas pesquisadas e os cadastros enviados pelo SDR aparecem aqui.'));

    for (const row of rows) {
      select.append(new Option(row.business + ' · ' + row.city, row.id));
      const card = element('article', 'night-lead');
      const head = element('div', 'panel-heading');
      head.append(element('h3', '', row.business), element('span', 'priority-chip', 'Prioridade ' + row.score));
      card.append(head, element('p', 'detail-subtitle', row.segment + ' · ' + row.city), element('p', 'night-evidence', row.evidence));
      card.append(element('p', 'state-chip', deliveryLabels[row.delivery] ?? (row.authorized ? 'Autorizado para contato' : 'Aguardando autorização')));

      const controls = element('div', 'actions');
      if (row.source) {
        const source = element('a', 'text-button night-link', 'Ver fonte');
        source.href = row.source;
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        controls.append(source);
      }
      if (row.has_proposal) {
        const download = element('a', 'button compact secondary', 'Baixar prévia');
        download.href = '/api/leads/' + row.id + '/site';
        download.download = 'index.html';
        controls.append(action('Abrir no construtor', () => openProposal(row.id)), download);
      }
      controls.append(action('Registrar autorização', () => {
        select.value = row.id;
        permissionForm.elements.phone.focus();
      }));
      card.append(controls);
      list.append(card);
    }
    if (Array.from(select.options).some(option => option.value === last)) select.value = last;
    permissionForm.querySelector('button').disabled = !rows.length;
  }

  function renderPermissions(contacts) {
    const list = get('permission-list');
    list.replaceChildren();
    for (const record of contacts.slice(0, 5)) {
      const text = (record.business || 'Contato') + ' · final ' + record.phone.slice(-4)
        + (record.withdrawn_at ? ' · cancelado' : ' · autorizado');
      const item = element('li', 'empty-copy', text);
      if (!record.withdrawn_at) {
        item.append(action('Preencher cancelamento', () => {
          optOutForm.elements.phone.value = record.phone;
          optOutForm.elements.phone.focus();
        }));
      }
      list.append(item);
    }
  }

  async function refresh() {
    if (pending) return pending;
    pending = (async () => {
      const message = get('night-error');
      try {
        const data = await api('/api/painel');
        renderSchedule(data.settings);
        showLeads(data.leads);
        renderRuns(data.runs);
        renderPermissions(data.consents);
        message.hidden = true;
      } catch (error) {
        message.textContent = error.message;
        message.hidden = false;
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

  get('night-reload').addEventListener('click', refresh);
  setInterval(() => {
    if (!document.hidden && !get('page-automacao').hidden) refresh();
  }, 30_000);

  return {
    refresh,
    async importLead(lead) {
      const websiteStates = { missing: 'not_found', improve: 'improve', good: 'found', unknown: 'unknown' };
      try {
        await api('/api/leads', {
          business: lead.business,
          segment: lead.segment,
          city: lead.city,
          evidence: lead.observation || 'Presença digital informada no cadastro do SDR.',
          websiteStatus: websiteStates[lead.website] ?? 'unknown',
        });
        notify('Empresa adicionada à fila. O cadastro é independente da autorização de contato.');
        await refresh();
        return true;
      } catch (error) {
        notify(error.message);
        return false;
      }
    },
  };
}

