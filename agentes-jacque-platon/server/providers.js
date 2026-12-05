import { request, ProviderError } from './ai.js';
import { createSdrAgent } from './agents/sdr.js';
import { createConstrutorAgent } from './agents/construtor.js';

export { ProviderError } from './ai.js';

// Parâmetros do template, na ordem configurada em WHATSAPP_TEMPLATE_PARAMS.
// O link só entra quando existe uma prévia aprovada e publicada.
export function templateComponents(whatsapp, recipient, previewBase) {
  const params = whatsapp.templateParams ?? (whatsapp.bodyCompany ? ['business'] : []);
  const previewUrl = recipient.preview_token && previewBase ? previewBase + '/p/' + recipient.preview_token : '';
  const components = [];
  if (params.length) {
    components.push({ type: 'body', parameters: params.map(param => {
      if (param === 'preview_url') {
        if (!previewUrl) throw new ProviderError('WhatsApp', 0, 'previa_nao_publicada', true);
        return { type: 'text', text: previewUrl };
      }
      return { type: 'text', text: recipient.business };
    }) });
  }
  if (whatsapp.previewButton) {
    if (!recipient.preview_token) throw new ProviderError('WhatsApp', 0, 'previa_nao_publicada', true);
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: recipient.preview_token }] });
  }
  return components;
}

export function createProviders(config, fetcher = globalThis.fetch) {
  const sdr = createSdrAgent(config, fetcher);
  const construtor = createConstrutorAgent(config, fetcher);
  return {
    research: sdr.research,
    build: construtor.build,
    buildLocal: construtor.local,
    construtor,
    async send(recipient, deliveryId) {
      const { phoneNumberId, graphVersion, token, template, language } = config.whatsapp;
      const templateBody = { name: template, language: { code: language } };
      const components = templateComponents(config.whatsapp, recipient, config.publicOrigin);
      if (components.length) templateBody.components = components;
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
