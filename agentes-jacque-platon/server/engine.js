import { timeZone } from './config.js';
import { ProviderError } from './providers.js';
import { assembleProject, localBrief } from './agents/construtor.js';
import { estimateCost } from './usage.js';

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const hourLabel = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });

export function localClock(date) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(part => [part.type, part.value]));
  return { day: parts.year + '-' + parts.month + '-' + parts.day, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

// A janela começa no horário configurado e dura N horas, sem atravessar a meia-noite.
export function windowState(minute, schedule, hours = 1) {
  const [hour, minutes] = schedule.split(':').map(Number);
  const start = hour * 60 + minutes;
  const end = Math.min(start + hours * 60, 24 * 60);
  if (minute < start) return 'before';
  return minute < end ? 'open' : 'after';
}

function safeFailure(error) {
  return error instanceof ProviderError ? error.message : 'Falha interna. Consulte os logs do servidor.';
}

export const AGENT_LABELS = {
  disabled: 'Desativado',
  waiting: 'Aguardando horário',
  researching: 'Pesquisando',
  building: 'Construindo',
  done: 'Concluído',
  error: 'Erro',
};

export function createEngine({ config, store, providers, demoProviders = null, siteChecker = null, report = console.error }) {
  const activity = { sdr: null, builder: null };
  let lock = null;
  let ticking = false;

  const paused = routine => store.setting('paused.' + routine, false) === true;
  const configured = routine => routine === 'discovery' ? !!config.discoveryEnabled : !!config.outreachEnabled;
  const effective = routine => configured(routine) && !paused(routine);

  async function exclusive(task) {
    if (lock) throw new Error('Há uma rotina em andamento. Aguarde a conclusão.');
    lock = task().finally(() => { lock = null; });
    return lock;
  }

  function logUsage(usage, { day, runKind, operation, demo }) {
    if (!usage || demo) return;
    const provider = usage.provider ?? 'OpenAI';
    const entry = {
      day, runKind, operation, provider,
      model: usage.model ?? '',
      input: usage.input ?? 0,
      output: usage.output ?? 0,
      searches: usage.searches ?? 0,
      messages: usage.messages ?? 0,
      requests: usage.requests ?? 1,
    };
    const cost = estimateCost(entry, config.prices);
    store.logUsage({ ...entry, cost, currency: cost === null ? '' : config.prices?.currency });
  }

  async function buildPreviews({ day = '', runKind = 'manual', demo = false, leadIds = null, limit = config.maxProposals } = {}) {
    const summary = { sites: 0, failed: 0 };
    const candidates = leadIds
      ? leadIds.map(id => ({ ...store.lead(id), ...store.leadData(id) })).filter(lead => lead.id)
      : limit > 0 ? store.candidates(config.minimumScore, limit, { demo }) : [];
    if (!candidates.length) return summary;
    activity.builder = { since: Date.now(), demo };
    try {
      const useModel = !demo && !!config.openaiKey && !candidates.some(lead => lead.demo);
      let built;
      try {
        if (useModel) built = await providers.build(candidates);
        else if (demo && demoProviders) built = await demoProviders.build(candidates);
        else if (providers.buildLocal) built = await providers.buildLocal(candidates);
        else built = { sites: candidates.map(localBrief), generator: 'modelo local' };
      } catch (error) {
        summary.error = safeFailure(error);
        summary.failed = candidates.length;
        for (const lead of candidates) store.previewFailed(lead.id, summary.error);
        report(summary.error);
        return summary;
      }
      logUsage(built.usage, { day, runKind, operation: 'construtor', demo });
      const generator = built.generator ?? (useModel ? 'openai:' + config.builderModel : 'modelo local');
      const done = new Set();
      for (const site of Array.isArray(built.sites) ? built.sites : []) {
        const lead = candidates.find(item => item.id === site?.leadId);
        if (!lead || done.has(lead.id)) continue;
        const project = assembleProject(lead, site, generator);
        if (!project) continue;
        store.savePreview(lead.id, project, { createdBy: 'agent', generator });
        done.add(lead.id);
        summary.sites++;
      }
      for (const lead of candidates) {
        if (done.has(lead.id)) continue;
        summary.failed++;
        store.previewFailed(lead.id, 'O construtor não devolveu conteúdo válido para esta empresa.');
      }
      return summary;
    } finally {
      activity.builder = null;
    }
  }

  async function research(day, mode = 'scheduled', now = Date.now()) {
    const demo = mode === 'demo';
    const kind = demo ? 'research-demo' : 'research';
    const source = demo ? demoProviders : providers;
    const summary = { mode, researched: 0, stored: 0, created: 0, merged: 0, invalid: 0, ungrounded: 0, checked: 0, qualified: 0, sites: 0, previewFailures: 0, usage: [] };
    let status = 'ok';
    activity.sdr = { since: Date.now(), demo };
    try {
      const result = await source.research();
      if (result.usage) summary.usage.push(result.usage);
      logUsage(result.usage, { day, runKind: kind, operation: 'pesquisa', demo });
      summary.researched = result.leads.length;
      summary.ungrounded = result.discarded ?? 0;
      const ids = new Set();
      for (const lead of result.leads) {
        try {
          const saved = store.saveLead(lead, demo ? 'demo' : 'research', now);
          if (saved.merged) summary.merged++;
          else summary.created++;
          ids.add(saved.id);
        } catch {
          summary.invalid++;
          status = 'partial';
        }
      }
      summary.stored = ids.size;
      for (const id of ids) {
        const lead = store.leadData(id);
        const stale = !lead.siteCheck || now - lead.siteCheck.checkedAt > 7 * 86_400_000;
        if (!demo && siteChecker && config.siteCheck !== false && lead.websiteUrl && stale) {
          store.setSiteCheck(id, await siteChecker(lead.websiteUrl, { now }), now);
          summary.checked++;
        }
        store.qualify(id, now);
        summary.qualified++;
      }
    } catch (error) {
      status = summary.stored ? 'partial' : 'failed';
      summary.error = safeFailure(error);
      report(summary.error);
    } finally {
      activity.sdr = null;
    }
    const built = await buildPreviews({ day, runKind: kind, demo });
    summary.sites = built.sites;
    summary.previewFailures = built.failed;
    if (built.error) summary.buildError = built.error;
    if (built.failed && status === 'ok') status = 'partial';
    if (built.usage) summary.usage.push(built.usage);
    store.finish(kind, day, status, summary);
    return { status, summary };
  }

  async function outreach(day, now = Date.now()) {
    const summary = { eligible: 0, attempted: 0, accepted: 0, rejected: 0, uncertain: 0 };
    let status = 'ok';
    try {
      const recipients = store.recipients(config.minimumScore);
      summary.eligible = recipients.length;
      for (const recipient of recipients) {
        if (summary.attempted >= config.maxSends) break;
        // A reserva no banco acontece antes da chamada à Meta.
        const id = store.reserve(recipient, day);
        if (!id) continue;
        summary.attempted++;
        try {
          const providerId = await providers.send(recipient, id);
          store.sent(id, providerId);
          summary.accepted++;
          logUsage({ provider: 'WhatsApp', messages: 1 }, { day, runKind: 'outreach', operation: 'template' });
        } catch (error) {
          const rejected = error instanceof ProviderError && error.rejected;
          const outcome = rejected ? 'rejected' : 'uncertain';
          store.sendError(id, outcome, safeFailure(error));
          summary[outcome]++;
          summary.error = safeFailure(error);
          status = 'partial';
          if ([401, 403, 429].includes(error.status) || ['132000', '132001', '132012'].includes(error.code)) break;
        }
      }
    } catch (error) {
      status = 'failed';
      summary.error = safeFailure(error);
      report(summary.error);
    }
    store.finish('outreach', day, status, summary);
  }

  function agentState(name, now) {
    const { day, minute } = localClock(new Date(now));
    const demoRun = store.lastRun('research-demo');
    const recentDemo = demoRun && demoRun.status !== 'running' && now - (demoRun.finished_at ?? 0) < 15 * 60_000 ? demoRun : null;
    const routine = 'discovery';
    const at = config.researchTime;
    if (name === 'sdr' && activity.sdr) return { state: 'researching', detail: activity.sdr.demo ? 'Pesquisa de teste com dados fictícios' : 'Pesquisa pública em andamento' };
    if (name === 'construtor' && activity.builder) return { state: 'building', detail: activity.builder.demo ? 'Prévias de teste' : 'Gerando prévias' };
    if (recentDemo) {
      const failed = name === 'construtor' && recentDemo.summary.buildError;
      return { state: failed ? 'error' : 'done', detail: 'Pesquisa de teste concluída às ' + hourLabel.format(recentDemo.finished_at) };
    }
    if (!effective(routine)) {
      const why = configured(routine) ? 'Pausado no painel' : 'Rotina desativada na configuração do servidor';
      return { state: 'disabled', detail: name === 'construtor' ? why + '; geração manual disponível' : why };
    }
    const run = store.run('research', day);
    if (!run) {
      const window = windowState(minute, at, config.researchWindowHours ?? 1);
      return { state: 'waiting', detail: window === 'before' ? 'Próxima execução hoje às ' + at : 'Próxima execução amanhã às ' + at };
    }
    if (run.status === 'running') return { state: 'waiting', detail: 'Execução registrada em andamento' };
    if (['failed', 'interrupted', 'missed'].includes(run.status)) {
      return { state: 'error', detail: run.summary?.error || (run.status === 'interrupted' ? 'Execução interrompida' : 'Falha na execução') };
    }
    if (name === 'construtor' && run.summary?.buildError) return { state: 'error', detail: run.summary.buildError };
    const counts = name === 'sdr'
      ? (run.summary?.stored ?? 0) + ' empresas na fila'
      : (run.summary?.sites ?? 0) + ' prévias geradas';
    return { state: 'done', detail: 'Concluído às ' + hourLabel.format(run.finished_at ?? run.started_at) + ' · ' + counts };
  }

  return {
    activity,
    get busy() { return !!lock; },
    status(now = Date.now()) {
      const agents = {};
      for (const name of ['sdr', 'construtor']) {
        const value = agentState(name, now);
        agents[name] = { ...value, label: AGENT_LABELS[value.state] };
      }
      return {
        agents,
        routines: {
          discovery: { configured: configured('discovery'), paused: paused('discovery'), active: effective('discovery') },
          outreach: { configured: configured('outreach'), paused: paused('outreach'), active: effective('outreach') },
        },
        busy: !!lock,
      };
    },
    setPaused(routine, value) {
      if (!['discovery', 'outreach'].includes(routine)) throw new Error('Rotina desconhecida.');
      if (!value && !configured(routine)) {
        throw new Error(routine === 'discovery'
          ? 'A pesquisa está desativada na configuração do servidor (OFFICE_DISCOVERY_ENABLED).'
          : 'Os envios estão desativados na configuração do servidor (OFFICE_OUTREACH_ENABLED).');
      }
      store.setSetting('paused.' + routine, !!value);
    },
    async runDemo(date = new Date()) {
      if (!demoProviders) throw new Error('Modo de teste indisponível.');
      return exclusive(async () => {
        const now = date.getTime();
        const key = localClock(date).day + ' ' + date.toISOString().slice(11, 23);
        store.claim('research-demo', key, now, 'demo');
        return research(key, 'demo', now);
      });
    },
    async buildNow(leadId) {
      return exclusive(async () => {
        const lead = store.leadData(leadId);
        if (!lead) throw new Error('Empresa não encontrada.');
        return buildPreviews({ leadIds: [leadId], demo: lead.demo, runKind: 'manual', day: localClock(new Date()).day });
      });
    },
    async tick(date = new Date()) {
      if (ticking || lock) return;
      ticking = true;
      try {
        await exclusive(async () => {
          const { day, minute } = localClock(date);
          const timestamp = date.getTime();
          store.unfinished(timestamp);
          if (effective('discovery')) {
            const window = windowState(minute, config.researchTime, config.researchWindowHours ?? 1);
            if (window === 'open' && store.claim('research', day, timestamp)) await research(day, 'scheduled', timestamp);
            else if (window === 'after') store.markMissed('research', day, timestamp);
          }
          if (effective('outreach')) {
            const window = windowState(minute, config.sendTime, config.sendWindowHours ?? 1);
            if (window === 'open' && store.claim('outreach', day, timestamp)) await outreach(day, timestamp);
            else if (window === 'after') store.markMissed('outreach', day, timestamp);
          }
        });
      } finally {
        ticking = false;
      }
    },
  };
}
