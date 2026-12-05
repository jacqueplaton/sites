// Estimativa de custo com preços configuráveis. Sem preço informado, o custo
// fica desconhecido (null) em vez de virar zero.
export function estimateCost(entry, prices = {}) {
  if (!prices.currency) return null;
  if (entry.provider === 'WhatsApp') {
    return prices.whatsappPerMessage === null || prices.whatsappPerMessage === undefined ? null : (entry.messages ?? 0) * prices.whatsappPerMessage;
  }
  if (entry.provider !== 'OpenAI') return null;
  if (prices.inputPerMillion === null || prices.outputPerMillion === null
    || prices.inputPerMillion === undefined || prices.outputPerMillion === undefined) return null;
  let cost = ((entry.input ?? 0) * prices.inputPerMillion + (entry.output ?? 0) * prices.outputPerMillion) / 1_000_000;
  if (entry.searches) {
    if (prices.searchPerThousand === null || prices.searchPerThousand === undefined) return null;
    cost += entry.searches * prices.searchPerThousand / 1000;
  }
  return Math.round(cost * 1_000_000) / 1_000_000;
}
