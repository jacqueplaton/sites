import { request, ProviderError } from './ai.js';
import { createSdrAgent } from './agents/sdr.js';
import { createConstrutorAgent } from './agents/construtor.js';

export { ProviderError } from './ai.js';

export function createProviders(config, fetcher = globalThis.fetch) {
  const sdr = createSdrAgent(config, fetcher);
  const construtor = createConstrutorAgent(config, fetcher);
  return {
    research: sdr.research,
    build: construtor.build,
    async send(recipient, deliveryId) {
      const { phoneNumberId, graphVersion, token, template, language, bodyCompany } = config.whatsapp;
      const templateBody = { name: template, language: { code: language } };
      if (bodyCompany) {
        templateBody.components = [{ type: 'body', parameters: [{ type: 'text', text: recipient.business }] }];
      }
      const response = await request(fetcher,
        'https://graph.facebook.com/' + graphVersion + '/' + phoneNumberId + '/messages',
        'WhatsApp', token, {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: recipient.phone,
          type: 'template',
          template: templateBody,
          biz_opaque_callback_data: deliveryId,
        }, 20_000);
      const id = response.messages?.[0]?.id;
      if (typeof id !== 'string' || !id) throw new ProviderError('WhatsApp', 0, 'sem_id_de_confirmacao');
      return id;
    },
  };
}

