// Fachada usada pelo SDR manual e pelo construtor no navegador e pelo servidor.
// As regras ficam em sdr-rules.js (qualificação) e site.js (renderização).
import { DEFAULT_CONTEXT, PROFILE_STATUS, WEBSITE_STATUS, draftMessage, scoreLead } from './sdr-rules.js';
import { PALETTES, normalizePhone, parseServices, renderSite } from './site.js';

export { normalizePhone, parseServices } from './site.js';
export const themes = PALETTES;

// Valores do formulário manual → estados usados pelas regras compartilhadas.
const WEBSITE_FROM_FORM = { missing: 'not_found', improve: 'improve', good: 'found', unknown: 'unknown' };
const PROFILE_FROM_FORM = { missing: 'not_found', improve: 'improve', good: 'found', unknown: 'unknown' };

export function qualify(lead, context = DEFAULT_CONTEXT) {
  const subject = {
    business: lead.business,
    segment: lead.segment,
    city: lead.city,
    websiteStatus: WEBSITE_FROM_FORM[lead.website] ?? 'unknown',
    profileStatus: PROFILE_FROM_FORM[lead.profile] ?? 'unknown',
    facts: lead.observation ? [lead.observation] : [],
    evidence: lead.observation ?? '',
  };
  const { score, priority, criteria } = scoreLead(subject, context);
  const findings = [
    WEBSITE_STATUS[subject.websiteStatus],
    PROFILE_STATUS[subject.profileStatus],
    lead.phone ? 'WhatsApp comercial informado (não é autorização para mensagens)' : 'WhatsApp comercial a confirmar',
  ];
  return { score, priority, findings, criteria, message: draftMessage(subject) };
}

export function buildHtml(project) {
  return renderSite(project);
}
