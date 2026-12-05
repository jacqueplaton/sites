import { timeZone } from './config.js';
import { ProviderError } from './providers.js';

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function localClock(date) {
  const parts = Object.fromEntries(clock.formatToParts(date).map(part => [part.type, part.value]));
  return { day: parts.year + '-' + parts.month + '-' + parts.day, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

function due(minute, schedule) {
  const [hour, minutes] = schedule.split(':').map(Number);
  const start = hour * 60 + minutes;
  return minute >= start && minute < start + 60;
}

function safeFailure(error) {
  return error instanceof ProviderError ? error.message : 'Falha interna. Consulte os logs do servidor.';
}

function projectFrom(lead, brief) {
  const intro = String(brief.intro ?? '').replace(/\s+/g, ' ').trim().slice(0, 280);
  const services = (Array.isArray(brief.services) ? brief.services : [])
    .filter(item => typeof item === 'string')
    .map(item => item.replace(/[\n\r|]/g, ' ').trim().slice(0, 95))
    .filter(Boolean)
    .slice(0, 5);
  if (!services.length || !intro) return null;
  return {
    business: lead.business,
    segment: lead.segment,
    city: lead.city,
    intro: 'Prévia conceitual para revisão. ' + intro,
    services: services.join('\n'),
    phone: '',
    theme: brief.theme,
  };
}

export function createEngine({ config, store, providers, report = console.error }) {
  let ticking = false;

  async function research(day) {
    const summary = { researched: 0, stored: 0, sites: 0, usage: [] };
    let status = 'ok';
    try {
      const result = await providers.research();
      summary.usage.push(result.usage);
      summary.researched = result.leads.length;
      const seen = new Set();
      for (const lead of result.leads) {
        try {
          seen.add(store.saveLead(lead, 'research').id);
        } catch {
          status = 'partial';
        }
      }
      summary.stored = seen.size;
      const candidates = store.candidates(config.minimumScore, config.maxProposals);
      if (candidates.length) {
        const built = await providers.build(candidates);
        summary.usage.push(built.usage);
        const draftIds = new Set();
        for (const site of built.sites) {
          const lead = candidates.find(item => item.id === site.leadId);
          if (!lead || draftIds.has(lead.id)) continue;
          const draft = projectFrom(lead, site);
          if (!draft) continue;
          store.saveProposal(lead.id, draft);
          draftIds.add(lead.id);
          summary.sites++;
        }
        if (summary.sites < candidates.length) status = 'partial';
      }
    } catch (error) {
      status = summary.stored ? 'partial' : 'failed';
      summary.error = safeFailure(error);
      report(summary.error);
    }
    store.finish('research', day, status, summary);
  }

  async function outreach(day) {
    const summary = { eligible: 0, attempted: 0, accepted: 0, rejected: 0, uncertain: 0 };
    let status = 'ok';
    try {
      const recipients = store.recipients(config.minimumScore);
      summary.eligible = recipients.length;
      for (const recipient of recipients) {
        if (summary.attempted >= config.maxSends) break;
        const id = store.reserve(recipient, day);
        if (!id) continue;
        summary.attempted++;
        try {
          const providerId = await providers.send(recipient, id);
          store.sent(id, providerId);
          summary.accepted++;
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

  return {
    async tick(date = new Date()) {
      if (ticking) return;
      ticking = true;
      try {
        const { day, minute } = localClock(date);
        const timestamp = date.getTime();
        store.unfinished(timestamp);
        if (config.discoveryEnabled && due(minute, config.researchTime) && store.claim('research', day, timestamp)) await research(day);
        if (config.outreachEnabled && due(minute, config.sendTime) && store.claim('outreach', day, timestamp)) await outreach(day);
      } finally {
        ticking = false;
      }
    },
  };
}

