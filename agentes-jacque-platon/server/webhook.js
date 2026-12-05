import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizePhone } from '../public/domain.js';

export function authentic(body, signature, secret) {
  if (!secret || typeof signature !== 'string' || !/^sha256=[a-fA-F0-9]{64}$/.test(signature)) return false;
  const actual = Buffer.from(signature.slice(7), 'hex');
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(actual, expected);
}

const list = value => Array.isArray(value) ? value : [];

function askedToStop(message) {
  const contents = [
    message.text?.body,
    message.button?.text,
    message.button?.payload,
    message.interactive?.button_reply?.id,
    message.interactive?.button_reply?.title,
    message.interactive?.list_reply?.id,
  ];
  return contents.some(content => {
    if (typeof content !== 'string') return false;
    const normalized = content.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{Letter}\d]+/gu, ' ').trim();
    return /^(sair|stop|pare|parar|cancelar|opt out|optout|descadastrar)( por favor)?$/.test(normalized)
      || /\b(nao (quero|desejo) (mais )?receber|pare de (me )?enviar|me (retire|tire) (da lista|do cadastro)|descadastrar meu numero)\b/.test(normalized);
  });
}

export function applyEvent(event, config, store, now = Date.now()) {
  if (event?.object !== 'whatsapp_business_account') return;
  for (const entry of list(event.entry)) {
    for (const change of list(entry?.changes)) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== config.phoneNumberId) continue;
      for (const message of list(value.messages)) {
        if (!message) continue;
        const phone = normalizePhone(message.from);
        if (!phone) continue;
        const milliseconds = Number(message.timestamp) * 1000;
        const at = Number.isSafeInteger(milliseconds) && milliseconds > 0 && milliseconds <= now ? milliseconds : now;
        // Qualquer mensagem recebida conta como resposta; o conteúdo não é guardado.
        store.reply?.(phone, at);
        if (askedToStop(message)) store.withdraw(phone, at);
      }
      for (const status of list(value.statuses)) {
        if (typeof status?.id !== 'string') continue;
        const correlation = typeof status.biz_opaque_callback_data === 'string' ? status.biz_opaque_callback_data : '';
        store.webhookStatus(status.id, status.status, correlation, now);
      }
    }
  }
}

