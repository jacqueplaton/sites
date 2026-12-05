// Etapas do funil, status técnicos e status comercial.
// Compartilhado pelo servidor (persistência) e pelo painel (rótulos).
// A etapa descreve onde o lead está no fluxo do escritório; o status técnico
// descreve o que a Meta informou sobre a mensagem; o status comercial é
// definido pela Jacque. Uma entrega não é uma venda.

export const STAGES = {
  researched: 'Pesquisado',
  qualified: 'Qualificado',
  preview_pending: 'Prévia pendente',
  preview_ready: 'Prévia pronta',
  awaiting_consent: 'Aguardando autorização',
  eligible: 'Apto para envio',
  send_accepted: 'Envio aceito',
  delivered: 'Entregue',
  replied: 'Respondeu',
  review: 'Envio a revisar',
  cancelled: 'Cancelado',
  failed: 'Falhou',
};

export const STAGE_ORDER = Object.keys(STAGES);

export const DELIVERY = {
  sending: 'Processando envio',
  accepted: 'Aceito pela API da Meta',
  sent: 'Enviado pela Meta',
  delivered: 'Entregue no aparelho',
  read: 'Lido',
  rejected: 'Recusado pela Meta',
  failed: 'Falha de entrega',
  uncertain: 'Sem confirmação: verificar antes de qualquer nova tentativa',
};

export const COMMERCIAL = {
  open: 'Em aberto',
  talking: 'Em conversa',
  proposal: 'Proposta enviada',
  won: 'Fechou serviço',
  lost: 'Não avançou',
};

export const ELIGIBILITY = {
  eligible: 'Apto para envio automático',
  no_consent: 'Sem autorização registrada',
  withdrawn: 'Autorização cancelada',
  contacted: 'Já recebeu mensagem',
  below_score: 'Abaixo da pontuação mínima',
  needs_published_preview: 'Template exige prévia publicada',
  discarded: 'Descartado',
  demo: 'Demonstração: nunca recebe mensagens',
};

// Deriva a etapa a partir dos fatos persistidos. Pura, para ser testável.
export function deriveStage(facts) {
  if (facts.discarded || facts.withdrawn) return 'cancelled';
  if (facts.replied) return 'replied';
  switch (facts.delivery) {
    case 'delivered': case 'read': return 'delivered';
    case 'accepted': case 'sent': return 'send_accepted';
    case 'failed': case 'rejected': return 'failed';
    case 'uncertain': return 'review';
    case 'sending': return 'eligible';
    default: break;
  }
  if (facts.consent && facts.scoreOk && !facts.demo) return 'eligible';
  if (facts.preview === 'approved') return 'awaiting_consent';
  if (facts.preview === 'draft') return 'preview_ready';
  if (facts.preview === 'pending') return 'preview_pending';
  if (facts.qualified) return 'qualified';
  return 'researched';
}
