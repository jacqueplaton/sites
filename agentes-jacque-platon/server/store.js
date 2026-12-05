import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CONTEXT, draftMessage, plain, scoreLead } from '../public/sdr-rules.js';
import { deriveStage } from '../public/stages.js';

export const SCHEMA_VERSION = 2;

function text(value, limit) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

function parse(value, fallback) {
  if (typeof value !== 'string' || !value) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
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

// Plataformas compartilhadas: o domínio sozinho não identifica uma empresa.
const PATH_PLATFORMS = new Set(['instagram.com', 'facebook.com', 'm.facebook.com', 'linktr.ee', 'sites.google.com', 'wixsite.com', 'tiktok.com', 'youtube.com', 'linkedin.com']);
const DIRECTORIES = /(^|\.)(google\.[a-z.]+|goo\.gl|wa\.me|whatsapp\.com|doctoralia\.com\.br|guiamais\.com\.br|apontador\.com\.br|yelp\.com|tripadvisor\.[a-z.]+|ifood\.com\.br|getninjas\.com\.br|cnpj\.biz|econodata\.com\.br|casadosdados\.com\.br)$/;

function siteIdentifier(value) {
  const href = publicUrl(value);
  if (!href) return '';
  const url = new URL(href);
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const first = url.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
  if (host === 'instagram.com' && first) return 'ig:' + first.replace(/^@/, '');
  if (PATH_PLATFORMS.has(host) || host.endsWith('.wixsite.com')) return first ? 'site:' + host + '/' + first : '';
  if (DIRECTORIES.test(host)) return '';
  return 'site:' + host;
}

function profileIdentifier(value) {
  const href = publicUrl(value);
  if (!href) return '';
  const url = new URL(href);
  const cid = url.searchParams.get('cid');
  if (cid && /^\d{5,25}$/.test(cid)) return 'gmaps:cid:' + cid;
  const place = url.searchParams.get('query_place_id') || url.searchParams.get('place_id');
  if (place && /^[\w-]{10,80}$/.test(place)) return 'gmaps:place:' + place;
  const host = url.hostname.toLowerCase();
  if (/(^|\.)google\.|goo\.gl$|g\.page$/.test(host)) return 'gmaps:url:' + host + url.pathname.toLowerCase().replace(/\/+$/, '');
  return '';
}

export function identifiersOf(lead) {
  const keys = [];
  const cnpj = String(lead.cnpj ?? '').replace(/\D/g, '');
  if (cnpj.length === 14 && !/^(\d)\1+$/.test(cnpj)) keys.push('cnpj:' + cnpj);
  const profile = profileIdentifier(lead.profileUrl);
  if (profile) keys.push(profile);
  const site = siteIdentifier(lead.websiteUrl);
  if (site) keys.push(site);
  const handle = String(lead.instagram ?? '').trim().toLowerCase().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').split(/[/?#]/)[0];
  if (/^[a-z0-9._]{2,30}$/.test(handle)) keys.push('ig:' + handle);
  const prefix = lead.demo ? 'demo:' : '';
  return Array.from(new Set(keys)).map(key => prefix + key);
}

const LEGAL_SUFFIX = /\b(ltda|me|epp|eireli|s a|sa|mei|cia)\b/g;

export function nameKey(lead) {
  const name = plain(lead.business).replace(LEGAL_SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  const city = plain(String(lead.city ?? '').split(',')[0]);
  return (lead.demo ? 'demo|' : '') + createHash('sha256').update(name + '|' + city).digest('hex');
}

function kindOf(key) {
  return key.replace(/^demo:/, '').split(':')[0];
}

const STATUSES = ['not_found', 'improve', 'found', 'unknown'];

export function cleanLead(input, origin) {
  const business = text(input.business, 96);
  const segment = text(input.segment, 75);
  const city = text(input.city, 75);
  const evidence = text(input.evidence, 420);
  if (!business || !segment || !city || !evidence) {
    throw new Error('Informe empresa, segmento, cidade e a observação que sustenta a qualificação.');
  }
  const source = publicUrl(input.source);
  if (origin === 'research' && !source) throw new Error('Uma empresa pesquisada precisa de fonte pública.');
  const facts = (Array.isArray(input.facts) ? input.facts : []).flatMap(fact => {
    const value = text(typeof fact === 'string' ? fact : fact?.text, 240);
    if (!value) return [];
    return [{ text: value, source: publicUrl(fact?.source) || '', checkedAt: Number.isSafeInteger(fact?.checkedAt) ? fact.checkedAt : undefined }];
  }).slice(0, 12);
  const services = (Array.isArray(input.services) ? input.services : [])
    .map(item => text(item, 95).replace(/[|]/g, ' ')).filter(Boolean).slice(0, 8);
  return {
    business, segment, city, evidence, source, origin,
    websiteStatus: STATUSES.includes(input.websiteStatus) ? input.websiteStatus : 'unknown',
    profileStatus: STATUSES.includes(input.profileStatus) ? input.profileStatus : 'unknown',
    websiteUrl: publicUrl(input.websiteUrl),
    profileUrl: publicUrl(input.profileUrl),
    cnpj: String(input.cnpj ?? '').replace(/\D/g, '').length === 14 ? String(input.cnpj).replace(/\D/g, '') : '',
    instagram: text(input.instagram, 80),
    serviceArea: text(input.serviceArea, 160),
    services,
    facts,
    demo: origin === 'demo',
  };
}

const BASE_SCHEMA = 'CREATE TABLE IF NOT EXISTS leads ('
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
  + 'PRIMARY KEY (kind, day));';

// Migração 2 (versão 3.0.0): só acrescenta colunas e tabelas; nenhum dado é apagado.
const MIGRATION_2 = [
  'ALTER TABLE leads ADD COLUMN name_key TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN profile_status TEXT NOT NULL DEFAULT \'unknown\'',
  'ALTER TABLE leads ADD COLUMN service_area TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN website_url TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN profile_url TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN cnpj TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN instagram TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN services TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE leads ADD COLUMN facts TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE leads ADD COLUMN site_check TEXT',
  'ALTER TABLE leads ADD COLUMN criteria TEXT NOT NULL DEFAULT \'[]\'',
  'ALTER TABLE leads ADD COLUMN researched_at INTEGER',
  'ALTER TABLE leads ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE leads ADD COLUMN qualified_at INTEGER',
  'ALTER TABLE leads ADD COLUMN stage TEXT NOT NULL DEFAULT \'researched\'',
  'ALTER TABLE leads ADD COLUMN commercial_status TEXT NOT NULL DEFAULT \'open\'',
  'ALTER TABLE leads ADD COLUMN draft TEXT NOT NULL DEFAULT \'\'',
  'ALTER TABLE leads ADD COLUMN draft_edited INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE leads ADD COLUMN preview_requested_at INTEGER',
  'ALTER TABLE leads ADD COLUMN preview_error TEXT',
  'ALTER TABLE leads ADD COLUMN discarded_at INTEGER',
  'ALTER TABLE leads ADD COLUMN demo INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE permissions ADD COLUMN registered_at INTEGER',
  'ALTER TABLE deliveries ADD COLUMN replied_at INTEGER',
  'ALTER TABLE runs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1',
  'ALTER TABLE runs ADD COLUMN mode TEXT NOT NULL DEFAULT \'scheduled\'',
  'CREATE INDEX IF NOT EXISTS leads_name_key ON leads(name_key)',
  'CREATE TABLE IF NOT EXISTS lead_identifiers (key TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS previews (id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), version INTEGER NOT NULL, '
    + 'project TEXT NOT NULL, status TEXT NOT NULL DEFAULT \'draft\', created_by TEXT NOT NULL, note TEXT NOT NULL DEFAULT \'\', '
    + 'generator TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, approved_at INTEGER, public_token TEXT UNIQUE, published_at INTEGER, '
    + 'UNIQUE (lead_id, version))',
  'CREATE TABLE IF NOT EXISTS lead_events (id INTEGER PRIMARY KEY AUTOINCREMENT, lead_id TEXT NOT NULL REFERENCES leads(id), at INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL DEFAULT \'\')',
  'CREATE INDEX IF NOT EXISTS lead_events_lead ON lead_events(lead_id, at)',
  'CREATE TABLE IF NOT EXISTS usage_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, day TEXT NOT NULL, run_kind TEXT NOT NULL, '
    + 'provider TEXT NOT NULL, operation TEXT NOT NULL, model TEXT NOT NULL DEFAULT \'\', input_tokens INTEGER NOT NULL DEFAULT 0, '
    + 'output_tokens INTEGER NOT NULL DEFAULT 0, search_calls INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 1, '
    + 'messages INTEGER NOT NULL DEFAULT 0, cost REAL, currency TEXT NOT NULL DEFAULT \'\', demo INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)',
];

function migrate(db, context) {
  db.exec(BASE_SCHEMA);
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current >= SCHEMA_VERSION) return false;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const statement of MIGRATION_2) db.exec(statement);
    // Dados herdados: a chave antiga (nome + cidade) vira a chave de nome,
    // e cada prévia antiga vira a versão 1 do histórico.
    db.exec('UPDATE leads SET name_key=identity_key, created_at=updated_at, '
      + 'researched_at=CASE WHEN origin=\'research\' THEN updated_at END, qualified_at=updated_at');
    const rows = db.prepare('SELECT * FROM leads').all();
    for (const row of rows) {
      const scored = scoreLead({ ...rowToLead(row) }, context);
      db.prepare('UPDATE leads SET score=?, criteria=? WHERE id=?').run(scored.score, JSON.stringify(scored.criteria), row.id);
      if (row.proposal) {
        db.prepare('INSERT INTO previews(id,lead_id,version,project,status,created_by,note,generator,created_at) VALUES (?,?,?,?,\'draft\',\'agent\',?,?,?)')
          .run(randomUUID(), row.id, 1, row.proposal, 'Migrada da versão 2.1.0', 'openai', row.updated_at);
      }
    }
    db.exec('PRAGMA user_version = ' + SCHEMA_VERSION);
    db.exec('COMMIT');
    return rows.length > 0;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function rowToLead(row) {
  return {
    id: row.id,
    business: row.business,
    segment: row.segment,
    city: row.city,
    evidence: row.evidence,
    source: row.source,
    websiteStatus: row.website_status,
    profileStatus: row.profile_status ?? 'unknown',
    websiteUrl: row.website_url ?? '',
    profileUrl: row.profile_url ?? '',
    cnpj: row.cnpj ?? '',
    instagram: row.instagram ?? '',
    serviceArea: row.service_area ?? '',
    services: parse(row.services, []),
    facts: parse(row.facts, []),
    siteCheck: parse(row.site_check, null),
    demo: !!row.demo,
  };
}

export function openStore(path, options = {}) {
  const context = { ...DEFAULT_CONTEXT, ...(options.context ?? {}) };
  const minimumScore = options.minimumScore ?? context.minimumScore ?? 70;
  const requirePublished = !!options.requirePublished;
  const previewBase = options.previewBase ?? '';
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  const migrated = migrate(db, context);

  const allowed = 'p.consent_at IS NOT NULL AND p.consent_at <= ? AND p.withdrawn_at IS NULL';

  function event(leadId, kind, detail = '', now = Date.now()) {
    db.prepare('INSERT INTO lead_events(lead_id,at,kind,detail) VALUES (?,?,?,?)').run(leadId, now, kind, String(detail).slice(0, 300));
  }

  function facts(id, now = Date.now()) {
    const row = db.prepare(
      'SELECT l.id,l.score,l.qualified_at,l.preview_requested_at,l.discarded_at,l.demo,'
      + 'EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND ' + allowed + ') AS consent,'
      + 'EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND p.withdrawn_at IS NOT NULL) AS withdrawn,'
      + '(SELECT status FROM deliveries d WHERE d.lead_id=l.id) AS delivery,'
      + '(SELECT replied_at FROM deliveries d WHERE d.lead_id=l.id) AS replied_at,'
      + 'EXISTS(SELECT 1 FROM previews v WHERE v.lead_id=l.id AND v.status=\'approved\') AS approved,'
      + 'EXISTS(SELECT 1 FROM previews v WHERE v.lead_id=l.id) AS has_preview,'
      + 'EXISTS(SELECT 1 FROM previews v WHERE v.lead_id=l.id AND v.public_token IS NOT NULL) AS published '
      + 'FROM leads l WHERE l.id=?'
    ).get(now, id);
    if (!row) return null;
    return {
      discarded: !!row.discarded_at,
      withdrawn: !!row.withdrawn,
      replied: !!row.replied_at,
      delivery: row.delivery ?? '',
      consent: !!row.consent,
      scoreOk: row.score >= minimumScore,
      demo: !!row.demo,
      preview: row.preview_requested_at ? 'pending' : row.approved ? 'approved' : row.has_preview ? 'draft' : 'none',
      qualified: !!row.qualified_at,
      published: !!row.published,
    };
  }

  function syncStage(id, now = Date.now()) {
    const current = db.prepare('SELECT stage FROM leads WHERE id=?').get(id);
    const state = facts(id, now);
    if (!current || !state) return null;
    const stage = deriveStage(state);
    if (stage !== current.stage) {
      db.prepare('UPDATE leads SET stage=? WHERE id=?').run(stage, id);
      event(id, 'stage', stage, now);
    }
    return stage;
  }

  function eligibility(row, state) {
    if (row.demo) return 'demo';
    if (state.discarded) return 'discarded';
    if (state.withdrawn) return 'withdrawn';
    if (state.delivery) return 'contacted';
    if (!state.consent) return 'no_consent';
    if (!state.scoreOk) return 'below_score';
    if (requirePublished && !state.published) return 'needs_published_preview';
    return 'eligible';
  }

  function findMatch(lead, keys) {
    if (keys.length) {
      const placeholders = keys.map(() => '?').join(',');
      const hit = db.prepare('SELECT lead_id FROM lead_identifiers WHERE key IN (' + placeholders + ') ORDER BY created_at LIMIT 1').get(...keys);
      if (hit) return hit.lead_id;
    }
    const kinds = new Map(keys.map(key => [kindOf(key), key]));
    for (const row of db.prepare('SELECT id FROM leads WHERE name_key=? ORDER BY created_at').all(nameKey(lead))) {
      const existing = db.prepare('SELECT key FROM lead_identifiers WHERE lead_id=?').all(row.id).map(item => item.key);
      // Mesmo nome, mas CNPJ, perfil ou site diferentes: empresas distintas.
      const conflict = existing.some(key => kinds.has(kindOf(key)) && kinds.get(kindOf(key)) !== key);
      if (!conflict) return row.id;
    }
    return null;
  }

  function mergeList(current, incoming, keyOf, limit) {
    const seen = new Set(current.map(keyOf));
    return [...current, ...incoming.filter(item => !seen.has(keyOf(item)))].slice(0, limit);
  }

  function score(lead) {
    return scoreLead(lead, context);
  }

  function saveLead(input, origin, now = Date.now()) {
    const lead = cleanLead(input, origin);
    const keys = identifiersOf(lead);
    db.exec('BEGIN IMMEDIATE');
    try {
      const matchId = findMatch(lead, keys);
      let id = matchId;
      if (!matchId) {
        id = randomUUID();
        const scored = score(lead);
        db.prepare(
          'INSERT INTO leads (id,identity_key,name_key,business,segment,city,evidence,source,website_status,profile_status,website_url,profile_url,'
          + 'cnpj,instagram,service_area,services,facts,score,criteria,origin,updated_at,created_at,researched_at,demo) '
          + 'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
        ).run(id, 'lead:' + id, nameKey(lead), lead.business, lead.segment, lead.city, lead.evidence, lead.source, lead.websiteStatus,
          lead.profileStatus, lead.websiteUrl, lead.profileUrl, lead.cnpj, lead.instagram, lead.serviceArea, JSON.stringify(lead.services),
          JSON.stringify(lead.facts), scored.score, JSON.stringify(scored.criteria), origin, now, now,
          origin === 'manual' ? null : now, lead.demo ? 1 : 0);
        event(id, 'stage', 'researched', now);
        event(id, 'created', origin === 'research' ? 'Encontrado na pesquisa' : origin === 'demo' ? 'Criado pela pesquisa de teste' : 'Cadastrado manualmente', now);
      } else {
        const row = db.prepare('SELECT * FROM leads WHERE id=?').get(matchId);
        const previous = rowToLead(row);
        // Pesquisa automática não sobrescreve cadastro manual; apenas completa lacunas.
        const keepManual = row.origin === 'manual' && origin !== 'manual';
        const pick = (field, value) => (keepManual ? previous[field] || value : value || previous[field]);
        const merged = {
          ...previous,
          // O nome do primeiro registro é mantido; grafias alternativas não o substituem.
          business: previous.business || lead.business,
          segment: keepManual ? previous.segment : lead.segment,
          city: keepManual ? previous.city : lead.city,
          evidence: keepManual ? previous.evidence : lead.evidence,
          source: pick('source', lead.source),
          websiteStatus: keepManual && previous.websiteStatus !== 'unknown' ? previous.websiteStatus : lead.websiteStatus,
          profileStatus: keepManual && previous.profileStatus !== 'unknown' ? previous.profileStatus : lead.profileStatus,
          websiteUrl: pick('websiteUrl', lead.websiteUrl),
          profileUrl: pick('profileUrl', lead.profileUrl),
          cnpj: pick('cnpj', lead.cnpj),
          instagram: pick('instagram', lead.instagram),
          serviceArea: pick('serviceArea', lead.serviceArea),
          services: mergeList(previous.services, lead.services, item => item.toLowerCase(), 8),
          facts: mergeList(previous.facts, lead.facts, item => item.text.toLowerCase(), 12),
        };
        const scored = score({ ...merged, siteCheck: previous.siteCheck });
        db.prepare(
          'UPDATE leads SET business=?,segment=?,city=?,evidence=?,source=?,website_status=?,profile_status=?,website_url=?,profile_url=?,cnpj=?,'
          + 'instagram=?,service_area=?,services=?,facts=?,score=?,criteria=?,origin=?,updated_at=?,researched_at=coalesce(?,researched_at) WHERE id=?'
        ).run(merged.business, merged.segment, merged.city, merged.evidence, merged.source, merged.websiteStatus, merged.profileStatus,
          merged.websiteUrl, merged.profileUrl, merged.cnpj, merged.instagram, merged.serviceArea, JSON.stringify(merged.services),
          JSON.stringify(merged.facts), scored.score, JSON.stringify(scored.criteria), keepManual ? 'manual' : origin, now,
          origin === 'manual' ? null : now, matchId);
        event(matchId, 'merged', 'Dados combinados com um registro existente (' + (origin === 'research' ? 'pesquisa' : origin) + ')', now);
      }
      for (const key of keys) db.prepare('INSERT OR IGNORE INTO lead_identifiers(key,lead_id,created_at) VALUES (?,?,?)').run(key, id, now);
      db.exec('COMMIT');
      syncStage(id, now);
      const saved = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
      return { ...saved, merged: !!matchId };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function refreshDraft(id) {
    const row = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
    if (!row || row.draft_edited) return;
    const published = db.prepare('SELECT public_token FROM previews WHERE lead_id=? AND public_token IS NOT NULL LIMIT 1').get(id);
    const hasPreview = !!db.prepare('SELECT 1 FROM previews WHERE lead_id=? AND status=\'approved\'').get(id);
    const draft = draftMessage(rowToLead(row), {
      hasPreview,
      previewUrl: published && previewBase ? previewBase + '/p/' + published.public_token : '',
    });
    db.prepare('UPDATE leads SET draft=? WHERE id=?').run(draft, id);
  }

  function qualify(id, now = Date.now()) {
    const row = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
    if (!row) return null;
    const lead = rowToLead(row);
    const scored = score(lead);
    db.prepare('UPDATE leads SET score=?,criteria=?,qualified_at=? WHERE id=?').run(scored.score, JSON.stringify(scored.criteria), now, id);
    refreshDraft(id);
    syncStage(id, now);
    return scored;
  }

  function setSiteCheck(id, check, now = Date.now()) {
    const row = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
    if (!row) return;
    const lead = rowToLead(row);
    const notes = (check.notes ?? []).map(note => ({ text: note, source: check.finalUrl || check.url, checkedAt: check.checkedAt }));
    const factsList = mergeList(lead.facts.filter(fact => !fact.checkedAt), notes, item => item.text.toLowerCase(), 12);
    let status = lead.websiteStatus;
    if (check.ok && check.issues > 0) status = 'improve';
    else if (check.ok && lead.websiteStatus !== 'improve') status = 'found';
    db.prepare('UPDATE leads SET site_check=?,facts=?,website_status=?,updated_at=? WHERE id=?')
      .run(JSON.stringify(check), JSON.stringify(factsList), status, now, id);
    event(id, 'site_check', check.ok ? 'Site verificado automaticamente' : 'Site não respondeu à verificação', now);
  }

  function nextVersion(leadId) {
    return (db.prepare('SELECT max(version) AS version FROM previews WHERE lead_id=?').get(leadId)?.version ?? 0) + 1;
  }

  function savePreview(leadId, project, { createdBy = 'agent', note = '', generator = '' } = {}, now = Date.now()) {
    if (!db.prepare('SELECT id FROM leads WHERE id=?').get(leadId)) throw new Error('Empresa não encontrada.');
    const id = randomUUID();
    const version = nextVersion(leadId);
    const json = JSON.stringify({ ...project, leadId });
    db.prepare('INSERT INTO previews(id,lead_id,version,project,status,created_by,note,generator,created_at) VALUES (?,?,?,?,\'draft\',?,?,?,?)')
      .run(id, leadId, version, json, createdBy, text(note, 200), text(generator, 60), now);
    db.prepare('UPDATE leads SET proposal=?,preview_requested_at=NULL,preview_error=NULL WHERE id=?').run(json, leadId);
    event(leadId, 'preview', 'Versão ' + version + (createdBy === 'agent' ? ' gerada pelo construtor' : ' salva por Jacque'), now);
    refreshDraft(leadId);
    syncStage(leadId, now);
    return { id, version };
  }

  // Após migrar dados antigos, calcula a etapa de cada empresa a partir do histórico existente.
  if (migrated) for (const row of db.prepare('SELECT id FROM leads').all()) syncStage(row.id);

  function preview(id) {
    const row = db.prepare('SELECT * FROM previews WHERE id=?').get(id);
    return row ? { ...row, project: parse(row.project, {}) } : null;
  }

  return {
    close: () => db.close(),
    db,
    saveLead,
    qualify,
    setSiteCheck,
    syncStage,
    refreshDraft,
    lead(id) {
      return db.prepare('SELECT * FROM leads WHERE id=?').get(id);
    },
    leadData(id) {
      const row = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
      return row ? rowToLead(row) : null;
    },
    giveConsent({ phone, leadId, evidence, consentAt }, now = Date.now()) {
      const lead = db.prepare('SELECT id,demo FROM leads WHERE id=?').get(leadId);
      if (!lead) throw new Error('Escolha uma empresa cadastrada.');
      if (lead.demo) throw new Error('Empresas de demonstração não recebem autorização nem mensagens.');
      const reference = text(evidence, 360);
      if (reference.length < 8 || !Number.isSafeInteger(consentAt) || consentAt <= 0 || consentAt > now) {
        throw new Error('Preencha a data e a referência de uma autorização válida para mensagens comerciais.');
      }
      const previous = db.prepare('SELECT * FROM permissions WHERE phone=?').get(phone);
      if (previous?.withdrawn_at && consentAt <= previous.withdrawn_at) {
        throw new Error('Este contato cancelou a autorização. Registre um consentimento posterior ao cancelamento.');
      }
      db.prepare(
        'INSERT INTO permissions(phone,lead_id,evidence,consent_at,withdrawn_at,registered_at) VALUES(?,?,?,?,NULL,?) '
        + 'ON CONFLICT(phone) DO UPDATE SET lead_id=excluded.lead_id,evidence=excluded.evidence,consent_at=excluded.consent_at,withdrawn_at=NULL,registered_at=excluded.registered_at'
      ).run(phone, leadId, reference, consentAt, now);
      event(leadId, 'consent', 'Autorização registrada · final ' + phone.slice(-4), now);
      if (previous?.lead_id && previous.lead_id !== leadId) syncStage(previous.lead_id, now);
      syncStage(leadId, now);
    },
    withdraw(phone, at = Date.now()) {
      db.prepare(
        'INSERT INTO permissions(phone,withdrawn_at,registered_at) VALUES (?, ?, ?) '
        + 'ON CONFLICT(phone) DO UPDATE SET withdrawn_at=excluded.withdrawn_at '
        + 'WHERE (permissions.consent_at IS NULL OR excluded.withdrawn_at >= permissions.consent_at) '
        + 'AND (permissions.withdrawn_at IS NULL OR excluded.withdrawn_at > permissions.withdrawn_at)'
      ).run(phone, at, Date.now());
      const leadId = db.prepare('SELECT lead_id FROM permissions WHERE phone=?').get(phone)?.lead_id;
      if (leadId) {
        event(leadId, 'withdrawn', 'Cancelamento registrado · final ' + phone.slice(-4), at);
        syncStage(leadId);
      }
    },
    reply(phone, at = Date.now()) {
      const delivery = db.prepare('SELECT id,lead_id FROM deliveries WHERE phone=? AND replied_at IS NULL').get(phone);
      if (!delivery) return false;
      db.prepare('UPDATE deliveries SET replied_at=? WHERE id=?').run(at, delivery.id);
      event(delivery.lead_id, 'reply', 'O contato respondeu pelo WhatsApp', at);
      syncStage(delivery.lead_id);
      return true;
    },
    dashboard(now = Date.now()) {
      const rows = db.prepare(
        'SELECT l.*, l.proposal IS NOT NULL AS has_proposal, '
        + 'EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND ' + allowed + ') AS authorized, '
        + '(SELECT status FROM deliveries d WHERE d.lead_id=l.id) AS delivery, '
        + '(SELECT replied_at FROM deliveries d WHERE d.lead_id=l.id) AS replied_at, '
        + '(SELECT json_object(\'id\',v.id,\'version\',v.version,\'status\',v.status,\'published\',v.public_token IS NOT NULL) '
        + ' FROM previews v WHERE v.lead_id=l.id ORDER BY v.version DESC LIMIT 1) AS latest_preview, '
        + '(SELECT count(*) FROM previews v WHERE v.lead_id=l.id) AS preview_count '
        + 'FROM leads l ORDER BY l.discarded_at IS NOT NULL, l.score DESC, l.updated_at DESC LIMIT 150'
      ).all(now);
      const leads = rows.map(row => {
        const state = facts(row.id, now);
        return {
          id: row.id,
          business: row.business,
          segment: row.segment,
          city: row.city,
          evidence: row.evidence,
          source: row.source,
          score: row.score,
          criteria: parse(row.criteria, []),
          website_status: row.website_status,
          profile_status: row.profile_status,
          website_url: row.website_url,
          profile_url: row.profile_url,
          service_area: row.service_area,
          services: parse(row.services, []),
          facts: parse(row.facts, []),
          site_check: parse(row.site_check, null),
          origin: row.origin,
          demo: row.demo,
          researched_at: row.researched_at,
          updated_at: row.updated_at,
          stage: row.stage,
          commercial_status: row.commercial_status,
          draft: row.draft,
          draft_edited: row.draft_edited,
          preview_error: row.preview_error,
          preview_requested_at: row.preview_requested_at,
          discarded_at: row.discarded_at,
          has_proposal: row.has_proposal,
          authorized: row.authorized,
          delivery: row.delivery,
          replied_at: row.replied_at,
          latest_preview: parse(row.latest_preview, null),
          preview_count: row.preview_count,
          eligibility: eligibility(row, state),
        };
      });
      return {
        leads,
        consents: db.prepare('SELECT p.phone,p.lead_id,l.business,p.consent_at,p.withdrawn_at,p.evidence,p.registered_at FROM permissions p LEFT JOIN leads l ON l.id=p.lead_id ORDER BY max(coalesce(p.consent_at,0),coalesce(p.withdrawn_at,0)) DESC LIMIT 120').all(),
        runs: db.prepare('SELECT * FROM runs ORDER BY started_at DESC LIMIT 20').all().map(run => ({
          ...run, summary: run.summary ? parse(run.summary, {}) : {},
        })),
        events: db.prepare('SELECT e.*, l.business FROM lead_events e JOIN leads l ON l.id=e.lead_id ORDER BY e.at DESC, e.id DESC LIMIT 40').all(),
      };
    },
    events(leadId) {
      return db.prepare('SELECT * FROM lead_events WHERE lead_id=? ORDER BY at DESC, id DESC LIMIT 60').all(leadId);
    },

    // Execuções agendadas: uma por tipo e dia, reservadas no banco.
    claim(kind, day, now, mode = 'scheduled') {
      return db.prepare(
        'INSERT INTO runs(kind,day,status,started_at,mode) VALUES(?,?,\'running\',?,?) '
        + 'ON CONFLICT(kind,day) DO UPDATE SET status=\'running\',started_at=excluded.started_at,finished_at=NULL,attempts=runs.attempts+1 '
        + 'WHERE runs.status=\'interrupted\' AND runs.attempts<2'
      ).run(kind, day, now, mode).changes === 1;
    },
    finish(kind, day, status, summary, now = Date.now()) {
      db.prepare('UPDATE runs SET status=?,summary=?,finished_at=? WHERE kind=? AND day=?').run(status, JSON.stringify(summary), now, kind, day);
    },
    markMissed(kind, day, now = Date.now()) {
      return db.prepare('INSERT OR IGNORE INTO runs(kind,day,status,started_at,finished_at,summary) VALUES (?,?,\'missed\',?,?,?)')
        .run(kind, day, now, now, JSON.stringify({ error: 'A janela programada passou sem execução: o servidor estava desligado ou a rotina foi ativada depois do horário.' })).changes === 1;
    },
    run(kind, day) {
      const row = db.prepare('SELECT * FROM runs WHERE kind=? AND day=?').get(kind, day);
      return row ? { ...row, summary: parse(row.summary, {}) } : null;
    },
    lastRun(kind) {
      const row = db.prepare('SELECT * FROM runs WHERE kind=? ORDER BY started_at DESC LIMIT 1').get(kind);
      return row ? { ...row, summary: parse(row.summary, {}) } : null;
    },
    // Na inicialização nada está em execução: o que ficou "running" foi interrompido.
    interruptRunning(now = Date.now()) {
      db.prepare('UPDATE runs SET status=\'interrupted\',finished_at=? WHERE status=\'running\'').run(now);
      for (const row of db.prepare('SELECT lead_id FROM deliveries WHERE status=\'sending\'').all()) {
        db.prepare('UPDATE deliveries SET status=\'uncertain\',result=\'Servidor reiniciado durante o envio\',updated_at=? WHERE lead_id=? AND status=\'sending\'').run(now, row.lead_id);
        syncStage(row.lead_id, now);
      }
    },
    unfinished(now = Date.now()) {
      const cutoff = now - 30 * 60_000;
      db.prepare('UPDATE runs SET status=\'interrupted\',finished_at=? WHERE status=\'running\' AND started_at<?').run(now, cutoff);
      for (const row of db.prepare('SELECT lead_id FROM deliveries WHERE status=\'sending\' AND created_at<?').all(cutoff)) {
        db.prepare('UPDATE deliveries SET status=\'uncertain\',updated_at=? WHERE lead_id=? AND status=\'sending\'').run(now, row.lead_id);
        syncStage(row.lead_id, now);
      }
    },

    // Prévias: candidatos, versões, aprovação e publicação.
    candidates(minScore, limit, { demo = false } = {}) {
      return db.prepare(
        'SELECT l.* FROM leads l WHERE l.discarded_at IS NULL AND l.demo=? AND ('
        + ' l.preview_requested_at IS NOT NULL OR (l.score>=? AND NOT EXISTS (SELECT 1 FROM previews v WHERE v.lead_id=l.id) AND l.preview_error IS NULL)) '
        + 'ORDER BY l.preview_requested_at IS NULL, l.preview_requested_at, '
        + 'EXISTS(SELECT 1 FROM permissions p WHERE p.lead_id=l.id AND ' + allowed + ') DESC,l.score DESC,l.updated_at DESC LIMIT ?'
      ).all(demo ? 1 : 0, minScore, Date.now(), limit).map(row => ({ ...row, ...rowToLead(row) }));
    },
    requestPreview(leadId, now = Date.now()) {
      const changed = db.prepare('UPDATE leads SET preview_requested_at=?,preview_error=NULL WHERE id=? AND discarded_at IS NULL').run(now, leadId).changes;
      if (changed) { event(leadId, 'preview_request', 'Prévia solicitada', now); syncStage(leadId, now); }
      return changed === 1;
    },
    previewFailed(leadId, reason, now = Date.now()) {
      db.prepare('UPDATE leads SET preview_error=?,preview_requested_at=NULL WHERE id=?').run(text(reason, 200), leadId);
      event(leadId, 'preview_error', reason, now);
      syncStage(leadId, now);
    },
    saveProposal(leadId, project) {
      return savePreview(leadId, project, { createdBy: 'agent' });
    },
    savePreview,
    preview,
    previews(leadId) {
      return db.prepare('SELECT id,version,status,created_by,note,generator,created_at,approved_at,public_token IS NOT NULL AS published FROM previews WHERE lead_id=? ORDER BY version DESC').all(leadId);
    },
    latestPreview(leadId) {
      const row = db.prepare('SELECT id FROM previews WHERE lead_id=? ORDER BY version DESC LIMIT 1').get(leadId);
      return row ? preview(row.id) : null;
    },
    restorePreview(id, now = Date.now()) {
      const source = preview(id);
      if (!source) throw new Error('Versão não encontrada.');
      return savePreview(source.lead_id, source.project, { createdBy: 'jacque', note: 'Restaurada da versão ' + source.version }, now);
    },
    approvePreview(id, now = Date.now()) {
      const target = preview(id);
      if (!target) throw new Error('Versão não encontrada.');
      db.prepare('UPDATE previews SET status=\'draft\',approved_at=NULL,public_token=NULL,published_at=NULL WHERE lead_id=? AND id<>? AND status=\'approved\'').run(target.lead_id, id);
      db.prepare('UPDATE previews SET status=\'approved\',approved_at=? WHERE id=?').run(now, id);
      event(target.lead_id, 'approved', 'Versão ' + target.version + ' aprovada', now);
      refreshDraft(target.lead_id);
      syncStage(target.lead_id, now);
    },
    publishPreview(id, publish, now = Date.now()) {
      const target = preview(id);
      if (!target) throw new Error('Versão não encontrada.');
      if (publish && target.status !== 'approved') throw new Error('Aprove a versão antes de publicar o link.');
      const token = publish ? target.public_token || randomBytes(18).toString('base64url') : null;
      db.prepare('UPDATE previews SET public_token=?,published_at=? WHERE id=?').run(token, publish ? now : null, id);
      event(target.lead_id, publish ? 'published' : 'unpublished', publish ? 'Link privado da prévia ativado' : 'Link da prévia desativado', now);
      refreshDraft(target.lead_id);
      syncStage(target.lead_id, now);
      return token;
    },
    previewByToken(token) {
      if (typeof token !== 'string' || !/^[\w-]{20,40}$/.test(token)) return null;
      const row = db.prepare('SELECT id FROM previews WHERE public_token=? AND status=\'approved\'').get(token);
      return row ? preview(row.id) : null;
    },

    // Decisões da Jacque no painel.
    setDraft(leadId, draft, now = Date.now()) {
      const value = String(draft ?? '').slice(0, 1500);
      const changed = db.prepare('UPDATE leads SET draft=?,draft_edited=? WHERE id=?').run(value, value.trim() ? 1 : 0, leadId).changes;
      if (!value.trim()) refreshDraft(leadId);
      if (changed) event(leadId, 'draft', 'Rascunho editado', now);
      return changed === 1;
    },
    setCommercial(leadId, status, now = Date.now()) {
      const changed = db.prepare('UPDATE leads SET commercial_status=? WHERE id=?').run(status, leadId).changes;
      if (changed) event(leadId, 'commercial', status, now);
      return changed === 1;
    },
    discard(leadId, discarded, now = Date.now()) {
      const changed = db.prepare('UPDATE leads SET discarded_at=? WHERE id=?').run(discarded ? now : null, leadId).changes;
      if (changed) { event(leadId, discarded ? 'discarded' : 'restored', discarded ? 'Descartado por Jacque' : 'Reativado por Jacque', now); syncStage(leadId, now); }
      return changed === 1;
    },
    removeDemo() {
      const ids = db.prepare('SELECT id FROM leads WHERE demo=1').all().map(row => row.id);
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const id of ids) {
          db.prepare('DELETE FROM lead_events WHERE lead_id=?').run(id);
          db.prepare('DELETE FROM previews WHERE lead_id=?').run(id);
          db.prepare('DELETE FROM lead_identifiers WHERE lead_id=?').run(id);
          db.prepare('DELETE FROM leads WHERE id=? AND demo=1').run(id);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return ids.length;
    },

    // Envios: só contatos autorizados, nunca demonstração nem descartados.
    recipients(minScore) {
      return db.prepare(
        'SELECT l.id AS lead_id,l.business,l.score,p.phone,'
        + '(SELECT v.public_token FROM previews v WHERE v.lead_id=l.id AND v.status=\'approved\' AND v.public_token IS NOT NULL LIMIT 1) AS preview_token '
        + 'FROM leads l JOIN permissions p ON p.lead_id=l.id '
        + 'WHERE l.score>=? AND l.demo=0 AND l.discarded_at IS NULL AND ' + allowed + ' AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.phone=p.phone OR d.lead_id=l.id) '
        + 'ORDER BY l.score DESC,p.consent_at DESC LIMIT 150'
      ).all(minScore, Date.now()).filter(row => !requirePublished || row.preview_token);
    },
    reserve(recipient, day, now = Date.now()) {
      const id = randomUUID();
      const changed = db.prepare(
        'INSERT OR IGNORE INTO deliveries(id,phone,lead_id,day,status,created_at,updated_at) '
        + 'SELECT ?,p.phone,p.lead_id,?,\'sending\',?,? FROM permissions p WHERE p.phone=? AND p.lead_id=? AND ' + allowed
      ).run(id, day, now, now, recipient.phone, recipient.lead_id, now).changes;
      if (changed) syncStage(recipient.lead_id, now);
      return changed ? id : null;
    },
    sent(id, providerId, now = Date.now()) {
      db.prepare('UPDATE deliveries SET provider_id=coalesce(provider_id,?),status=CASE WHEN status=\'sending\' THEN \'accepted\' ELSE status END,updated_at=? WHERE id=?')
        .run(providerId, now, id);
      const leadId = db.prepare('SELECT lead_id FROM deliveries WHERE id=?').get(id)?.lead_id;
      if (leadId) syncStage(leadId, now);
    },
    sendError(id, status, detail, now = Date.now()) {
      db.prepare('UPDATE deliveries SET status=?,result=?,updated_at=? WHERE id=? AND status=\'sending\'').run(status, detail, now, id);
      const leadId = db.prepare('SELECT lead_id FROM deliveries WHERE id=?').get(id)?.lead_id;
      if (leadId) syncStage(leadId, now);
    },
    webhookStatus(providerId, status, callbackId, now = Date.now()) {
      if (!['sent', 'delivered', 'read', 'failed'].includes(status)) return;
      const existing = db.prepare('SELECT id,status,lead_id FROM deliveries WHERE provider_id=? OR id=?').get(providerId, callbackId);
      if (!existing) return;
      const order = { sending: 0, accepted: 1, uncertain: 1, rejected: 1, failed: 2, sent: 2, delivered: 3, read: 4 };
      if (order[existing.status] > order[status]) return;
      db.prepare('UPDATE deliveries SET provider_id=coalesce(provider_id,?),status=?,updated_at=? WHERE id=?').run(providerId, status, now, existing.id);
      syncStage(existing.lead_id, now);
    },

    // Consumo registrado por chamada.
    logUsage(entry, now = Date.now()) {
      db.prepare('INSERT INTO usage_log(at,day,run_kind,provider,operation,model,input_tokens,output_tokens,search_calls,requests,messages,cost,currency,demo) '
        + 'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(now, entry.day ?? '', entry.runKind ?? 'manual', entry.provider, entry.operation, entry.model ?? '',
        entry.input ?? 0, entry.output ?? 0, entry.searches ?? 0, entry.requests ?? 1, entry.messages ?? 0,
        Number.isFinite(entry.cost) ? entry.cost : null, entry.currency ?? '', entry.demo ? 1 : 0);
    },
    usageSummary(since) {
      const row = db.prepare('SELECT count(*) AS entries, coalesce(sum(input_tokens),0) AS input, coalesce(sum(output_tokens),0) AS output, '
        + 'coalesce(sum(search_calls),0) AS searches, coalesce(sum(requests),0) AS requests, coalesce(sum(messages),0) AS messages, '
        + 'sum(cost) AS cost, sum(CASE WHEN cost IS NULL THEN 1 ELSE 0 END) AS unknown_cost, max(currency) AS currency '
        + 'FROM usage_log WHERE at>=? AND demo=0').get(since);
      return { ...row, cost: row.unknown_cost > 0 || !row.entries ? null : row.cost };
    },

    // Controles persistentes do painel.
    setting(key, fallback = null) {
      const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
      return row ? parse(row.value, fallback) : fallback;
    },
    setSetting(key, value, now = Date.now()) {
      db.prepare('INSERT INTO settings(key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
        .run(key, JSON.stringify(value), now);
    },
  };
}
