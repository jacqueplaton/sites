import { normalizePhone, qualify } from './domain.js';
import { normalizeProject, renderSite, validateSite } from './site.js';
import { startOffice } from './office.js';
import { api, download, renderCycle, setupAutomation } from './automation.js';

const get = id => document.getElementById(id);
const STORAGE_KEY = 'jacque-platon-office-v1';
const VIEWS = ['escritorio', 'sdr', 'construtor', 'automacao'];
const leadForm = get('lead-form');
const builderForm = get('builder-form');
const leadDialog = get('lead-dialog');
const office = startOffice(get('office-canvas'));
const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

let currentView = '';
let selectedLeadId = null;
let editingLeadId = null;
let selectedProjectId = null;
let projectLeadId = null;
let currentHtml = '';
let prefill = {};
let toastTimer;
let working = { sdr: false, builder: false };
let server = null;
// Prévia vinculada a uma empresa da fila do servidor (versões, aprovação, link).
let serverPreview = null;
let dirty = false;

const db = readData();
const automation = setupAutomation({ notify, openBrief, onData: handleServerData });

function node(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function button(label, className, action) {
  const control = node('button', className, label);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function readData() {
  const empty = { leads: [], projects: [], activity: [], lastProject: null };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved) return empty;
    return {
      leads: Array.isArray(saved.leads) ? saved.leads.filter(record => record && typeof record.business === 'string' && record.id) : [],
      projects: Array.isArray(saved.projects) ? saved.projects.filter(record => record && typeof record.business === 'string' && record.id) : [],
      activity: Array.isArray(saved.activity) ? saved.activity.filter(record => record?.text && Number.isFinite(record.time)) : [],
      lastProject: saved.lastProject,
    };
  } catch {
    return empty;
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch {
    notify('O navegador não conseguiu salvar os dados. Eles ficam disponíveis nesta sessão.');
    document.querySelector('.sidebar-note span:last-child').textContent = 'Dados temporários nesta sessão';
    return false;
  }
}

function log(text) {
  db.activity.unshift({ text, time: Date.now() });
  db.activity = db.activity.slice(0, 30);
}

function notify(message) {
  const toast = get('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4700);
}

function selectedLead() {
  return db.leads.find(lead => lead.id === selectedLeadId);
}

function fill(form, values) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key);
    if (field?.type === 'checkbox') field.checked = value === true || value === 'on';
    else if (field) field.value = value ?? '';
  }
}

function collect(form) {
  return Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value).trim()]));
}

function clearValidity(form) {
  for (const control of form.elements) control.setCustomValidity?.('');
}

function validateFields(form, values, required) {
  clearValidity(form);
  for (const field of required) {
    if (!values[field]) form.elements[field].setCustomValidity('Preencha este campo.');
  }
  if (values.phone && !normalizePhone(values.phone)) {
    form.elements.phone.setCustomValidity('Informe um WhatsApp brasileiro com DDD.');
  }
  return form.reportValidity();
}

function changeView(name) {
  if (location.hash === '#' + name) {
    showView(name);
  } else {
    location.hash = name;
  }
}

function showView(name = location.hash.slice(1)) {
  const next = VIEWS.includes(name) ? name : 'escritorio';
  const changed = next !== currentView;
  const hasVisitedView = currentView !== '';
  currentView = next;

  for (const view of VIEWS) get('page-' + view).hidden = view !== next;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === next) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  if (changed) {
    if (next === 'sdr') renderLeads();
    if (next === 'construtor') renderProjects();
    if (next === 'automacao') { automation.render(); automation.refresh(); }
    if (hasVisitedView) {
      window.scrollTo({ top: 0 });
      get('page-' + next).querySelector('h1').focus({ preventScroll: true });
    }
  }
  office.show(next === 'escritorio' && !document.hidden);
}

function handleServerData(data) {
  server = data;
  if (data) renderCycle(get('cycle-summary'), data.runs);
  else get('cycle-summary').replaceChildren(node('p', 'empty-copy', 'Servidor da automação indisponível. Os fluxos manuais continuam funcionando neste navegador.'));
  renderOffice();
}

function renderOffice() {
  const agents = server?.status?.agents;
  const researching = working.sdr || agents?.sdr.state === 'researching';
  const building = working.builder || agents?.construtor.state === 'building';
  if (server) {
    const active = server.leads.filter(lead => !lead.discarded_at && lead.stage !== 'cancelled');
    get('lead-count-label').textContent = 'Empresas na fila';
    get('lead-count').textContent = active.length;
    get('priority-count').textContent = active.filter(lead => lead.score >= 70).length;
    get('site-count-label').textContent = 'Prévias prontas';
    get('site-count').textContent = active.filter(lead => lead.latest_preview).length;
  } else {
    get('lead-count-label').textContent = 'Empresas neste navegador';
    get('lead-count').textContent = db.leads.length;
    get('priority-count').textContent = db.leads.filter(lead => lead.analysis?.priority === 'Alta').length;
    get('site-count-label').textContent = 'Sites gerados neste navegador';
    get('site-count').textContent = db.projects.length;
  }
  // Só mostra "pesquisando" ou "construindo" quando há trabalho em execução.
  get('sdr-state').textContent = working.sdr ? 'Analisando' : agents ? agents.sdr.label : 'Disponível';
  get('builder-state').textContent = working.builder ? 'Gerando' : agents ? agents.construtor.label : 'Disponível';
  get('sdr-state').dataset.state = working.sdr ? 'researching' : agents?.sdr.state ?? '';
  get('builder-state').dataset.state = working.builder ? 'building' : agents?.construtor.state ?? '';
  get('sdr-detail').textContent = working.sdr ? 'Qualificação manual em andamento' : agents?.sdr.detail ?? '';
  get('builder-detail').textContent = working.builder ? 'Geração manual em andamento' : agents?.construtor.detail ?? '';
  get('office-state').textContent = researching ? 'SDR pesquisando' : building ? 'Construtor gerando prévias' : 'Sala disponível';
  office.update({ sdr: researching, builder: building });

  const list = get('activity-list');
  list.replaceChildren();
  if (!db.activity.length) {
    list.append(node('li', 'empty-copy', 'Ainda sem atividade. Cadastre uma empresa ou gere um site.'));
    return;
  }
  for (const entry of db.activity.slice(0, 5)) {
    const item = node('li');
    const time = node('time', '', dateFormat.format(entry.time));
    time.dateTime = new Date(entry.time).toISOString();
    item.append(node('span', '', entry.text), time);
    list.append(item);
  }
}

function priorityChip(analysis) {
  if (!analysis) return node('span', 'priority-chip', 'Nova');
  return node('span', 'priority-chip ' + analysis.priority.toLocaleLowerCase('pt-BR'), analysis.priority + ' · ' + analysis.score);
}

function searchable(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
}

function renderLeads() {
  const keyword = searchable(get('lead-filter').value.trim());
  const filtered = db.leads.filter(lead => searchable([lead.business, lead.segment, lead.city].join(' ')).includes(keyword));
  const list = get('lead-list');
  get('queue-count').textContent = db.leads.length;
  list.replaceChildren();

  if (!filtered.length) {
    const empty = keyword ? 'Nenhuma empresa corresponde à busca.' : 'Nenhuma empresa cadastrada.';
    list.append(node('p', 'empty-copy', empty));
  }

  for (const lead of filtered) {
    const entry = button('', 'list-entry', () => {
      selectedLeadId = lead.id;
      renderLeads();
      get('detail-title').focus({ preventScroll: true });
    });
    entry.setAttribute('aria-pressed', String(lead.id === selectedLeadId));
    const text = node('span');
    text.append(node('strong', '', lead.business), node('small', '', [lead.segment, lead.city].filter(Boolean).join(' · ')));
    entry.append(text, priorityChip(lead.analysis));
    list.append(entry);
  }
  renderDetail();
}

function renderDetail() {
  const pane = get('lead-detail');
  const lead = selectedLead();
  pane.replaceChildren();

  if (!lead) {
    const empty = node('div', 'detail-empty');
    const title = node('h2', '', 'Ficha da empresa');
    title.id = 'detail-title';
    empty.append(title, node('p', 'empty-copy', 'Selecione ou cadastre uma empresa para começar.'));
    empty.append(button('Cadastrar empresa', 'button secondary', () => openLead()));
    pane.append(empty);
    return;
  }

  const heading = node('div', 'panel-heading');
  const title = node('h2', '', lead.business);
  title.id = 'detail-title';
  title.tabIndex = -1;
  heading.append(title, priorityChip(lead.analysis));
  pane.append(heading, node('p', 'detail-subtitle', lead.segment + ' · ' + lead.city));

  const body = node('div', 'detail-body');
  if (lead.observation) body.append(node('p', 'observation', lead.observation));

  const actions = node('div', 'actions');
  const analyze = button(lead.analysis ? 'Atualizar análise' : 'Qualificar empresa', 'button primary', () => analyzeLead(lead));
  analyze.disabled = working.sdr;
  actions.append(
    analyze,
    button('Criar site', 'button secondary', () => useLeadInBuilder(lead)),
    button('Adicionar à fila automática', 'text-button', async () => {
      if (await automation.importLead(lead)) changeView('automacao');
    }),
    button('Editar dados', 'text-button', () => openLead(lead)),
  );
  body.append(actions);

  if (lead.analysis) {
    const analysis = node('div');
    analysis.append(node('h3', '', 'Análise dos dados informados'));
    const findings = node('ul', 'evidence');
    for (const finding of lead.analysis.findings) findings.append(node('li', '', finding));
    analysis.append(findings);
    if (lead.analysis.criteria) {
      const why = node('details', 'night-details');
      why.append(node('summary', '', 'Por que esta prioridade'));
      const criteria = node('ul', 'criteria');
      for (const item of lead.analysis.criteria) criteria.append(node('li', '', item.label + ' ' + item.points + '/' + item.max + ' · ' + item.reason));
      why.append(criteria);
      analysis.append(why);
    }

    const label = node('label', '', 'Mensagem para revisar');
    const draft = node('textarea');
    draft.rows = 4;
    draft.maxLength = 1500;
    draft.value = lead.draft ?? lead.analysis.message;
    draft.addEventListener('input', () => {
      lead.draft = draft.value;
      lead.draftEdited = true;
      persist();
    });
    label.append(draft);
    body.append(analysis, label, button('Copiar mensagem', 'button secondary', () => copyDraft(draft)));
  } else {
    body.append(node('p', 'empty-copy', 'Qualifique a empresa para ver a prioridade e gerar a mensagem.'));
  }

  pane.append(body);
}

function openLead(record) {
  editingLeadId = record?.id ?? null;
  leadForm.reset();
  clearValidity(leadForm);
  fill(leadForm, record ?? prefill);
  get('lead-dialog-title').textContent = record ? 'Editar empresa' : 'Nova empresa';
  get('example-lead').hidden = !!record;
  leadDialog.showModal();
}

function saveLead(event) {
  event.preventDefault();
  const values = collect(leadForm);
  if (!validateFields(leadForm, values, ['business', 'segment', 'city'])) return;
  values.phone = normalizePhone(values.phone);
  const existing = db.leads.find(lead => lead.id === editingLeadId);
  const changed = existing && Object.keys(values).some(key => values[key] !== existing[key]);
  const lead = { ...existing, ...values, id: existing?.id ?? newId() };

  if (changed) {
    lead.analysis = null;
    if (!lead.draftEdited) delete lead.draft;
  }
  if (existing) db.leads[db.leads.indexOf(existing)] = lead;
  else db.leads.unshift(lead);

  selectedLeadId = lead.id;
  get('lead-filter').value = '';
  log((existing ? 'Empresa atualizada · ' : 'Empresa cadastrada · ') + lead.business);
  const persisted = persist();
  leadDialog.close();
  changeView('sdr');
  renderLeads();
  renderOffice();
  if (persisted) notify(existing ? 'Empresa atualizada.' : 'Empresa cadastrada.');
}

function afterPaint() {
  if (document.hidden) return Promise.resolve();
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

async function analyzeLead(lead) {
  if (working.sdr) return;
  working.sdr = true;
  renderOffice();
  renderDetail();

  let persisted = false;
  try {
    await afterPaint();
    const latest = db.leads.find(record => record.id === lead.id);
    if (!latest) return;
    latest.analysis = qualify(latest);
    if (!latest.draftEdited) latest.draft = latest.analysis.message;
    log('SDR qualificou · ' + latest.business);
    persisted = persist();
  } finally {
    working.sdr = false;
    renderOffice();
    renderLeads();
  }
  if (persisted) notify('Análise e mensagem prontas para revisar.');
}

async function copyDraft(textarea) {
  const message = textarea.value.trim();
  if (!message) {
    notify('Escreva uma mensagem para copiar.');
    textarea.focus();
    return;
  }

  try {
    if (!navigator.clipboard) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(message);
    notify('Mensagem copiada.');
  } catch {
    textarea.focus();
    textarea.select();
    const copied = document.execCommand('copy');
    notify(copied ? 'Mensagem copiada.' : 'Mensagem selecionada. Use o comando de copiar do seu aparelho.');
  }
}

function formValues(input) {
  const project = normalizeProject(input);
  return {
    business: project.business,
    segment: project.segment,
    city: project.city,
    headline: project.headline,
    intro: project.intro,
    services: project.services.map(service => service.detail ? service.name + ' | ' + service.detail : service.name).join('\n'),
    serviceArea: project.serviceArea,
    pending: project.pending.join('\n'),
    phone: project.phone,
    phoneVerified: project.phoneVerified,
    layout: project.layout,
    palette: project.palette,
  };
}

function projectFromForm(values) {
  return normalizeProject({
    ...values,
    version: 3,
    phone: normalizePhone(values.phone),
    phoneVerified: builderForm.elements.phoneVerified.checked,
    leadId: serverPreview?.leadId ?? null,
  });
}

function syncPalette() {
  get('palette-field').hidden = builderForm.elements.layout.value !== 'geral';
}

function clearBuilder() {
  builderForm.reset();
  clearValidity(builderForm);
  selectedProjectId = null;
  projectLeadId = null;
  serverPreview = null;
  dirty = false;
  currentHtml = '';
  db.lastProject = null;
  syncPalette();
  renderPreview();
  renderProjects();
}

async function loadServerVersion(previewId) {
  const data = await api('/api/previews/' + previewId);
  builderForm.reset();
  clearValidity(builderForm);
  fill(builderForm, formValues(data.project));
  serverPreview = { ...serverPreview, leadId: data.leadId, previewId: data.id, version: data.version, status: data.status, published: data.published, publicUrl: data.publicUrl };
  dirty = false;
  syncPalette();
  currentHtml = renderSite(data.project);
  renderPreview();
}

async function refreshVersions() {
  if (!serverPreview) return;
  const { previews } = await api('/api/leads/' + serverPreview.leadId + '/previews');
  serverPreview.versions = previews;
  renderServerPreview();
}

function openBrief(brief) {
  clearBuilder();
  serverPreview = { leadId: brief.leadId, previewId: brief.previewId, version: brief.previewVersion, status: brief.previewStatus, business: brief.business, versions: [] };
  fill(builderForm, formValues(brief));
  syncPalette();
  currentHtml = renderSite(brief);
  renderPreview();
  changeView('construtor');
  loadServerVersion(brief.previewId).then(refreshVersions).catch(error => notify(error.message));
}

function renderServerPreview() {
  const box = get('server-preview');
  box.hidden = !serverPreview;
  get('generate-site').lastChild.textContent = serverPreview ? ' Salvar nova versão' : ' Gerar prévia';
  if (!serverPreview) return;
  const status = serverPreview.status === 'approved' ? 'Aprovada' : 'Aguardando revisão';
  get('server-preview-chip').textContent = status;
  get('server-preview-text').textContent = 'Vinculada à fila · ' + (serverPreview.business ?? '') + ' · versão ' + serverPreview.version + (dirty ? ' · alterações não salvas' : '');
  get('approve-preview').disabled = dirty || serverPreview.status === 'approved';
  const publish = get('publish-preview');
  publish.textContent = serverPreview.published ? 'Desativar link privado' : 'Ativar link privado';
  publish.disabled = dirty || (serverPreview.status !== 'approved' && !serverPreview.published) || !server?.settings?.previewHosting;
  publish.title = server?.settings?.previewHosting ? '' : 'Hospedagem de prévias não configurada no servidor.';
  const linkLine = get('public-link');
  linkLine.hidden = !serverPreview.publicUrl;
  linkLine.textContent = serverPreview.publicUrl ? 'Link privado (sem indexação): ' + serverPreview.publicUrl : '';
  const select = get('version-select');
  select.replaceChildren();
  for (const version of serverPreview.versions ?? []) {
    const label = 'Versão ' + version.version + (version.status === 'approved' ? ' · aprovada' : '') + (version.created_by === 'agent' ? ' · construtor' : ' · Jacque') + ' · ' + dateFormat.format(version.created_at);
    select.append(new Option(label, version.id));
  }
  select.value = serverPreview.previewId;
}

function renderValidation() {
  const list = get('validation-list');
  list.replaceChildren();
  if (!currentHtml) { list.hidden = true; return; }
  const values = collect(builderForm);
  const result = validateSite(currentHtml, projectFromForm(values));
  for (const error of result.errors) list.append(node('li', 'validation-error', error));
  for (const warning of result.warnings) list.append(node('li', 'validation-warning', warning));
  if (!result.errors.length && !result.warnings.length) list.append(node('li', 'validation-ok', 'Validação sem pendências: links, metadados, noindex e HTML conferidos.'));
  list.hidden = false;
}

function useLeadInBuilder(lead) {
  const existing = db.projects.find(project => project.leadId === lead.id);
  if (existing) {
    openProject(existing);
    return;
  }

  clearBuilder();
  projectLeadId = lead.id;
  fill(builderForm, {
    business: lead.business,
    segment: lead.segment,
    city: lead.city,
    phone: lead.phone,
  });
  changeView('construtor');
  notify('Dados da empresa carregados. Preencha os serviços para gerar o site.');
}

function renderPreview() {
  renderServerPreview();
  renderValidation();
  const hasPage = !!currentHtml;
  const preview = get('site-frame');
  get('export-actions').hidden = !hasPage;
  get('preview-empty').hidden = hasPage;
  preview.hidden = !hasPage;
  if (hasPage) {
    preview.srcdoc = currentHtml.replace('<head>', '<head><base href="about:srcdoc">');
  }
  else preview.removeAttribute('srcdoc');
}

function renderProjects() {
  const list = get('site-list');
  list.replaceChildren();
  if (!db.projects.length) {
    list.append(node('p', 'empty-copy', 'Nenhum site gerado.'));
    return;
  }
  for (const project of db.projects) {
    const entry = button('', 'list-entry', () => openProject(project));
    entry.setAttribute('aria-pressed', String(project.id === selectedProjectId));
    const details = node('span');
    details.append(node('strong', '', project.business), node('small', '', project.city));
    entry.append(details, node('span', 'state-chip', 'Abrir'));
    list.append(entry);
  }
}

function loadProject(project) {
  builderForm.reset();
  clearValidity(builderForm);
  serverPreview = null;
  dirty = false;
  selectedProjectId = project.id;
  projectLeadId = project.leadId;
  db.lastProject = project.id;
  fill(builderForm, formValues(project));
  syncPalette();
  currentHtml = renderSite(project);
  renderPreview();
}

function openProject(project) {
  loadProject(project);
  persist();
  changeView('construtor');
  renderProjects();
  get('builder-title').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

async function saveServerVersion(values) {
  working.builder = true;
  get('generate-site').disabled = true;
  renderOffice();
  try {
    const project = projectFromForm(values);
    const saved = await api('/api/leads/' + serverPreview.leadId + '/previews', { project });
    serverPreview = { ...serverPreview, previewId: saved.id, version: saved.version, status: 'draft', published: false, publicUrl: '' };
    dirty = false;
    currentHtml = renderSite(project);
    renderPreview();
    await refreshVersions();
    automation.refresh();
    notify('Versão ' + saved.version + ' salva. Revise e aprove quando estiver pronta.');
  } catch (error) {
    notify(error.message);
  } finally {
    working.builder = false;
    get('generate-site').disabled = false;
    renderOffice();
  }
}

async function generateSite(event) {
  event.preventDefault();
  if (working.builder) return;
  const values = collect(builderForm);
  if (!validateFields(builderForm, values, ['business', 'segment', 'city'])) return;
  if (serverPreview) {
    await saveServerVersion(values);
    return;
  }

  working.builder = true;
  get('generate-site').disabled = true;
  renderOffice();

  let persisted = false;
  try {
    const project = {
      ...projectFromForm(values),
      id: selectedProjectId ?? newId(),
      leadId: projectLeadId,
    };
    await afterPaint();
    currentHtml = renderSite(project);
    selectedProjectId = project.id;
    db.lastProject = project.id;
    db.projects = [project, ...db.projects.filter(item => item.id !== project.id)];
    log('Construtor gerou site · ' + project.business);
    persisted = persist();
    renderPreview();
    renderProjects();
    if (currentView === 'construtor' && matchMedia('(max-width: 660px)').matches) {
      get('preview-title').scrollIntoView({ block: 'start' });
    }
  } finally {
    working.builder = false;
    get('generate-site').disabled = false;
    renderOffice();
  }
  if (persisted) notify('Prévia gerada. Revise, veja no celular e exporte o pacote.');
}

function downloadSite() {
  if (!currentHtml) return;
  const file = new Blob([currentHtml], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = node('a');
  link.href = url;
  link.download = 'index.html';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

for (const form of [leadForm, builderForm]) {
  form.addEventListener('input', event => event.target.setCustomValidity?.(''));
}
builderForm.addEventListener('input', () => {
  if (serverPreview && !dirty) { dirty = true; renderServerPreview(); }
});
builderForm.addEventListener('change', event => { if (event.target.name === 'layout') syncPalette(); });
get('export-zip').addEventListener('click', async () => {
  try {
    if (serverPreview && !dirty) await download('/api/previews/' + serverPreview.previewId + '/export', undefined, 'previa.zip');
    else await download('/api/export', { project: projectFromForm(collect(builderForm)) }, 'previa.zip');
    notify('Pacote exportado. Exportar não coloca o site no ar.');
  } catch (error) {
    notify(error.details?.errors?.[0] ?? error.message);
  }
});
get('approve-preview').addEventListener('click', async () => {
  try {
    await api('/api/previews/' + serverPreview.previewId + '/approve', {});
    serverPreview.status = 'approved';
    await refreshVersions();
    automation.refresh();
    notify('Versão aprovada.');
  } catch (error) { notify(error.details?.errors?.[0] ?? error.message); }
});
get('publish-preview').addEventListener('click', async () => {
  try {
    const result = await api('/api/previews/' + serverPreview.previewId + '/publish', { publish: !serverPreview.published });
    serverPreview.published = result.published;
    serverPreview.publicUrl = result.publicUrl;
    await refreshVersions();
    automation.refresh();
    notify(result.published ? 'Link privado ativado.' : 'Link privado desativado.');
  } catch (error) { notify(error.message); }
});
get('version-select').addEventListener('change', event => {
  loadServerVersion(event.target.value).then(renderServerPreview).catch(error => notify(error.message));
});
get('restore-version').addEventListener('click', async () => {
  try {
    const restored = await api('/api/previews/' + get('version-select').value + '/restore', {});
    await loadServerVersion(restored.id);
    await refreshVersions();
    notify('Versão restaurada como versão ' + restored.version + '.');
  } catch (error) { notify(error.message); }
});
for (const trigger of document.querySelectorAll('[data-new-lead]')) {
  trigger.addEventListener('click', () => openLead());
}
get('close-lead').addEventListener('click', () => leadDialog.close());
leadForm.addEventListener('submit', saveLead);
get('lead-filter').addEventListener('input', renderLeads);
get('example-lead').addEventListener('click', () => fill(leadForm, {
  business: 'Horizonte Climatização (exemplo)',
  segment: 'Climatização',
  city: 'Natal, RN',
  website: 'missing',
  profile: 'improve',
  phone: '',
  observation: 'Dados de exemplo. A empresa apresenta os serviços no Google, com oportunidade de incluir um site com botão de orçamento.',
}));
get('maps-form').addEventListener('submit', event => {
  event.preventDefault();
  const { niche, area } = collect(event.currentTarget);
  if (!niche || !area) {
    notify('Preencha o nicho e a cidade para pesquisar.');
    return;
  }
  prefill = { segment: niche.slice(0, 75), city: area.slice(0, 75) };
  const url = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(niche + ' em ' + area);
  window.open(url, '_blank', 'noopener,noreferrer');
});
get('new-site').addEventListener('click', () => {
  clearBuilder();
  persist();
  builderForm.elements.business.focus();
});
get('site-example').addEventListener('click', () => {
  clearBuilder();
  fill(builderForm, {
    business: 'Horizonte Climatização',
    segment: 'Climatização',
    city: 'Natal, RN',
    intro: 'Instalação e manutenção de ar-condicionado para residências e empresas em Natal e região.',
    services: 'Instalação | Instalação de aparelhos split residenciais e comerciais.\nHigienização | Limpeza de filtros, serpentinas e bandejas.\nManutenção preventiva | Revisão de equipamentos e verificação do funcionamento.',
    phone: '',
    layout: 'climatizacao',
  });
  syncPalette();
  builderForm.elements.business.focus();
});
builderForm.addEventListener('submit', generateSite);
get('download-site').addEventListener('click', downloadSite);
get('toggle-phone').addEventListener('click', event => {
  const control = event.currentTarget;
  const isPhone = get('site-preview-area').classList.toggle('phone');
  control.setAttribute('aria-pressed', String(isPhone));
  control.textContent = isPhone ? 'Tela inteira' : 'Tela de celular';
});

addEventListener('hashchange', () => showView());
document.addEventListener('visibilitychange', () => office.show(currentView === 'escritorio' && !document.hidden));

const previousProject = db.projects.find(project => project.id === db.lastProject);
if (previousProject) loadProject(previousProject);
selectedLeadId = db.leads[0]?.id ?? null;
syncPalette();
renderOffice();
showView();
automation.refresh();
setInterval(() => {
  if (!document.hidden && ['escritorio', 'automacao'].includes(currentView)) automation.refresh();
}, 15_000);

