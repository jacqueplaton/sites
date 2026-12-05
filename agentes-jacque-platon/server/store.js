import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function text(value, limit) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

export function publicUrl(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    if (!url.hostname.includes('.') || /(?:^|\.)localhost$/i.test(url.hostname)) return '';
    url.hash = '';
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href.length <= 600 ? url.href : '';
  } catch {
    return '';
  }
}

export function cleanLead(input, origin) {
  const business = text(input.business, 96);
  const segment = text(input.segment, 75);
  const city = text(input.city, 75);
  const evidence = text(input.evidence, 420);
  if (!business || !segment || !city || !evidence) {
    throw new Error('Informe empresa, segmento, cidade e a observação que sustenta a qualificação.');
  }
  const websiteStatus = ['not_found', 'improve', 'found', 'unknown'].includes(input.websiteStatus)
    ? input.websiteStatus : 'unknown';
  const source = publicUrl(input.source);
  if (origin === 'research' && !source) throw new Error('Uma empresa pesquisada precisa de fonte pública.');
  const ranks = { not_found: 78, improve: 73, found: 48, unknown: 30 };
  return { business, segment, city, evidence, source, websiteStatus, score: ranks[websiteStatus], origin };
}

function leadKey(lead) {
  const normalize = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();
  return createHash('sha256').update(normalize(lead.business) + '|' + normalize(lead.city)).digest('hex');
}

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(
    'CREATE TABLE IF NOT EXISTS leads ('
    + 'id TEXT PRIMARY KEY, identity_key TEXT NOT NULL UNIQUE, business TEXT NOT NULL, segment TEXT NOT NULL, city TEXT NOT NULL, '
    + 'evidence TEXT NOT NULL, source TEXT NOT NULL, website_status TEXT NOT NULL, score INTEGER NOT NULL, origin TEXT NOT NULL, '
    + 'updated_at INTEGER NOT NULL, proposal TEXT);'
    + 'CREATE TABLE IF NOT EXISTS permissions ('
    + 'phone TEXT PRIMARY KEY, lead_id TEXT REFERENCES leads(id), evidence TEXT NOT NULL DEFAULT \'\', '
    + 'consent_at INTEGER, withdrawn_at INTEGER);'
    + 'CREATE TABLE IF NOT EXISTS deliveries ('
    + 'id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE REFERENCES permissions(phone), lead_id TEXT NOT NULL UNIQUE REFERENCES leads(id), '
    + 'day TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT UNIQUE, result TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);'
    + 'CREATE TABLE IF NOT EXISTS runs ('
    + 'kind TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER, summary TEXT, '
    + 'PRIMARY KEY (kind, day));'
  );

  function saveLead(input, origin, now = Date.now()) {
    const lead = cleanLead(input, origin);
    const identity = leadKey(lead);
    db.prepare(
      'INSERT INTO leads (id,identity_key,business,segment,city,evidence,source,website_status,score,origin,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) '
      + 'ON CONFLICT (identity_key) DO UPDATE SET business=excluded.business,segment=excluded.segment,city=excluded.city,'
      + 'evidence=excluded.evidence,source=excluded.source,website_status=excluded.website_status,score=excluded.score,origin=excluded.origin,updated_at=excluded.updated_at '
      + 'WHERE leads.origin != \'manual\' OR excluded.origin = \'manual\''
    ).run(randomUUID(), identity, lead.business, lead.segment, lead.city, lead.evidence, lead.source, lead.websiteStatus, lead.score, origin, now);
    return db.prepare('SELECT * FROM leads WHERE identity_key=?').get(identity);
  }

  function giveConsent({ phone, leadId, evidence, consentAt }, now = Date.now()) {
    if (!db.prepare('SELECT id FROM leads WHERE id=?').get(leadId)) throw new Error('Escolha uma empresa cadastrada.');
    const reference = text(evidence, 360);
    if (reference.length < 8 || !Number.isSafeInteger(consentAt) || consentAt <= 0 || consentAt > now) {
      throw new Error('Preencha a data e a referência de uma autorização válida para mensagens comerciais.');
    }
    const previous = db.prepare('SELECT * FROM permissions WHERE phone=?').get(phone);
    if (previous?.withdrawn_at && consentAt <= previous.withdrawn_at) {
      throw new Error('Este contato cancelou a autorização. Registre um consentimento posterior ao cancelamento.');
    }
    db.prepare(
      'INSERT INTO permissions(phone,lead_id,evidence,consent_at,withdrawn_at) VALUES(?,?,?,?,NULL) '
      + 'ON CONFLICT(phone) DO UPDATE SET lead_id=excluded.lead_id,evidence=excluded.evidence,consent_at=excluded.consent_at,withdrawn_at=NULL'
    ).run(phone, leadId, reference, consentAt);
  }

  function withdraw(phone, at = Date.now()) {
    db.prepare(
      'INSERT INTO permissions(phone,withdrawn_at) VALUES (?, ?) '
      + 'ON CONFLICT(phone) DO UPDATE SET withdrawn_at=excluded.withdrawn_at '
      + 'WHERE (permissions.consent_at IS NULL OR excluded.withdrawn_at >= permissions.consent_at) '
      + 'AND (permissions.withdrawn_at IS NULL OR excluded.withdrawn_at > permissions.withdrawn_at)'
    ).run(phone, at);
  }

  const allowed = 'p.consent_at IS NOT NULL AND p.consent_at <= ? AND p.withdrawn_at IS NULL';
  return {
    close: () => db.close(),
    saveLead,
    giveConsent,
    withdraw,
    lead(id) {
      return db.prepare('SELECT * FROM leads WHERE id=?').get(id);
    },
    dashboard() {
      return {
        leads: db.prepare(
          'SELECT l.id,l.business,l.segment,l.city,l.evidence,l.source,l.score,l.proposal IS NOT NULL AS has_proposal, '
          + 'EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND ' + allowed + ') AS authorized, '
          + '(SELECT status FROM deliveries d WHERE d.lead_id=l.id) AS delivery '
          + 'FROM leads l ORDER BY l.score DESC,l.updated_at DESC LIMIT 120'
        ).all(Date.now()),
        consents: db.prepare('SELECT p.phone,p.lead_id,l.business,p.consent_at,p.withdrawn_at FROM permissions p LEFT JOIN leads l ON l.id=p.lead_id ORDER BY max(coalesce(p.consent_at,0),coalesce(p.withdrawn_at,0)) DESC LIMIT 120').all(),
        runs: db.prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 20').all().map(run => ({
          ...run, summary: run.summary ? JSON.parse(run.summary) : {},
        })),
      };
    },
    claim(kind, day, now) {
      return db.prepare('INSERT OR IGNORE INTO runs(kind,day,status,started_at) VALUES(?,?,\'running\',?)').run(kind, day, now).changes === 1;
    },
    finish(kind, day, status, summary, now = Date.now()) {
      db.prepare('UPDATE runs SET status=?,summary=?,finished_at=? WHERE kind=? AND day=?').run(status, JSON.stringify(summary), now, kind, day);
    },
    unfinished(now = Date.now()) {
      const cutoff = now - 30 * 60_000;
      db.prepare('UPDATE runs SET status=\'interrupted\',finished_at=? WHERE status=\'running\' AND started_at<?').run(now, cutoff);
      db.prepare('UPDATE deliveries SET status=\'uncertain\',updated_at=? WHERE status=\'sending\' AND created_at<?').run(now, cutoff);
    },
    candidates(minScore, limit) {
      return db.prepare(
        'SELECT l.* FROM leads l WHERE l.score>=? AND l.proposal IS NULL '
        + 'ORDER BY EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND ' + allowed + ') DESC,l.score DESC,l.updated_at DESC LIMIT ?'
      ).all(minScore, Date.now(), limit);
    },
    saveProposal(leadId, project) {
      db.prepare('UPDATE leads SET proposal=? WHERE id=?').run(JSON.stringify(project), leadId);
    },
    recipients(minScore) {
      return db.prepare(
        'SELECT l.id AS lead_id,l.business,l.score,p.phone FROM leads l JOIN permissions p ON p.lead_id=l.id '
        + 'WHERE l.score>=? AND ' + allowed + ' AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.phone=p.phone OR d.lead_id=l.id) '
        + 'ORDER BY l.score DESC,p.consent_at DESC LIMIT 150'
      ).all(minScore, Date.now());
    },
    reserve(recipient, day, now = Date.now()) {
      const id = randomUUID();
      const changed = db.prepare(
        'INSERT OR IGNORE INTO deliveries(id,phone,lead_id,day,status,created_at,updated_at) '
        + 'SELECT ?,p.phone,p.lead_id,?,\'sending\',?,? FROM permissions p WHERE p.phone=? AND p.lead_id=? AND ' + allowed
      ).run(id, day, now, now, recipient.phone, recipient.lead_id, now).changes;
      return changed ? id : null;
    },
    sent(id, providerId, now = Date.now()) {
      db.prepare('UPDATE deliveries SET provider_id=coalesce(provider_id,?),status=CASE WHEN status=\'sending\' THEN \'accepted\' ELSE status END,updated_at=? WHERE id=?')
        .run(providerId, now, id);
    },
    sendError(id, status, detail, now = Date.now()) {
      db.prepare('UPDATE deliveries SET status=?,result=?,updated_at=? WHERE id=? AND status=\'sending\'').run(status, detail, now, id);
    },
    webhookStatus(providerId, status, callbackId, now = Date.now()) {
      if (!['sent', 'delivered', 'read', 'failed'].includes(status)) return;
      const existing = db.prepare('SELECT id,status FROM deliveries WHERE provider_id=? OR id=?').get(providerId, callbackId);
      if (!existing) return;
      const order = { sending: 0, accepted: 1, uncertain: 1, rejected: 1, failed: 2, sent: 2, delivered: 3, read: 4 };
      if (order[existing.status] > order[status]) return;
      db.prepare('UPDATE deliveries SET provider_id=coalesce(provider_id,?),status=?,updated_at=? WHERE id=?').run(providerId, status, now, existing.id);
    },
  };
}

