// Verificação objetiva da página inicial de um site encontrado pelo SDR.
// Mede apenas o que consegue observar em uma requisição: resposta HTTP, uso
// de https, meta viewport, título, descrição e links de WhatsApp/telefone.
// Não avalia velocidade nem SEO; o tempo de resposta é de uma única requisição.
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { publicUrl } from '../store.js';

const MAX_BYTES = 600_000;

function privateAddress(address) {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const value = address.toLowerCase();
  return value === '::1' || value === '::' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')
    || value.startsWith('::ffff:') && privateAddress(value.slice(7));
}

async function safeTarget(href, lookup) {
  const url = new URL(href);
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) throw new Error('endereço IP direto não é verificado');
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('porta não permitida');
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(item => privateAddress(item.address))) throw new Error('endereço de rede interno');
  return url;
}

async function readLimited(response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).subarray(0, MAX_BYTES).toString('utf8');
}

export async function checkWebsite(address, { fetcher = globalThis.fetch, lookup = dnsLookup, now = Date.now(), timeoutMs = 8000 } = {}) {
  const result = { url: publicUrl(address), checkedAt: now, ok: false, issues: 0, notes: [] };
  if (!result.url) return { ...result, error: 'URL inválida' };
  let current = result.url;
  try {
    let response;
    const started = performance.now();
    for (let hop = 0; hop < 4; hop++) {
      const target = await safeTarget(current, lookup);
      response = await fetcher(target.href, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': 'EscritorioJacquePlaton/3.0 (verificacao de presenca digital)', Accept: 'text/html' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
        current = new URL(response.headers.get('location'), target).href;
        continue;
      }
      break;
    }
    const html = (await readLimited(response)).toLowerCase();
    const responseMs = Math.round(performance.now() - started);
    const finalUrl = new URL(current);
    const findings = {
      viewport: /<meta[^>]+name=["']?viewport/.test(html),
      title: /<title[^>]*>\s*[^<\s]/.test(html),
      description: /<meta[^>]+name=["']?description["']?[^>]+content=["'][^"']{10,}/.test(html) || /<meta[^>]+content=["'][^"']{10,}["'][^>]+name=["']?description/.test(html),
      whatsapp: /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\//.test(html),
      tel: /href=["']tel:/.test(html),
    };
    const day = new Date(now).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const notes = [];
    if (response.status >= 400) notes.push('A página inicial respondeu com erro HTTP ' + response.status + ' na verificação de ' + day + '.');
    if (finalUrl.protocol !== 'https:') notes.push('O site não usa conexão segura (https) na verificação de ' + day + '.');
    if (!findings.viewport) notes.push('A página inicial não declara meta viewport para celulares (verificação de ' + day + ').');
    if (!findings.whatsapp && !findings.tel) notes.push('Não há link de WhatsApp ou telefone na página inicial (verificação de ' + day + ').');
    if (!findings.title) notes.push('A página inicial não tem título definido (verificação de ' + day + ').');
    return {
      ...result,
      ok: response.status < 400,
      status: response.status,
      finalUrl: finalUrl.href,
      https: finalUrl.protocol === 'https:',
      responseMs,
      findings,
      issues: notes.length,
      notes,
    };
  } catch (error) {
    return { ...result, error: String(error?.message || 'falha na verificação').slice(0, 120) };
  }
}
