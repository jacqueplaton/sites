# Agentes Jacque Platon — Escritório Virtual

Escritório digital com dois agentes de aplicação: o **SDR**, que pesquisa e qualifica pequenos negócios de Natal e região, e o **construtor de sites**, que prepara prévias demonstrativas para cada oportunidade. Versão 3.0.0.

Node.js 24+, JavaScript ESM e SQLite nativo. Não há dependências npm para instalar.

## Instalar, executar e testar

```sh
node -v        # precisa ser 24 ou superior
npm test       # 28 testes, todos com serviços simulados
npm start      # painel em http://127.0.0.1:8080
```

Para configurar integrações, copie o exemplo e edite o arquivo localmente (nunca cole chaves em conversas):

```sh
cp .env.example .env
```

No Windows PowerShell: `Copy-Item .env.example .env`. Reinicie o servidor depois de alterar o `.env`.

Sem `.env`, o painel abre normalmente, com as rotinas de produção desativadas. O **modo de teste** (aba Automação → "Executar ciclo de teste") funciona sem nenhuma credencial.

## O que funciona

### SDR

- Pesquisa pública por cidade, região e nicho pela API da OpenAI (busca web + saída estruturada). Cada empresa só é salva com uma fonte que a busca realmente consultou; sites, perfis e fatos sem fonte consultada são descartados.
- Cada empresa guarda URL de fonte, evidência, fatos com fonte, data da pesquisa e "desconhecido" para o que não foi encontrado.
- Verificação opcional do site oficial (título, descrição, ajuste para celular, botão de WhatsApp/telefone), com bloqueio de endereços internos e de redirecionamentos suspeitos. Não avalia velocidade nem SEO.
- Pontuação de 0 a 100 com critérios explícitos e motivo de cada ponto: site (30), Google (20), evidências (15), fonte (10), nicho (10), região (10), identificação (5). "Não encontrado" pontua como oportunidade, mas nunca é tratado como prova.
- Elegibilidade para mensagem é separada da pontuação: exige autorização registrada, pontuação mínima, ausência de cancelamento e dado real (não demonstração).
- Deduplicação por CNPJ, Google Maps, domínio próprio e Instagram. Plataformas compartilhadas (Linktree, Wix etc.) não contam como identificador. Empresas diferentes com o mesmo nome não são unidas.
- Rascunho curto e consultivo que apresenta Jacque como especialista em presença digital, sites e Google, usa só fatos observados e oferece saída ("Se preferir não receber mensagens, é só me avisar"). Editável no painel.
- Etapas persistidas com histórico: pesquisado, qualificado, prévia pendente, prévia pronta, aguardando autorização, apto para envio, envio aceito, entregue, respondeu, cancelado, falhou (e "envio a revisar" para resultados incertos). Status comercial (aberto, em conversa, proposta, fechado, perdido) é separado do status técnico.

### Construtor de sites

- Saída estruturada do modelo (layout, título, introdução, resumos de serviços confirmados e pendências). Contatos, links e HTML inventados pelo modelo são removidos; serviços só entram se já estavam confirmados na pesquisa.
- Renderizador próprio que escapa todo o conteúdo. Composições distintas por nicho: clínica odontológica, climatização, serviços elétricos e geral, com contraste verificado (WCAG AA).
- Pendências visíveis quando faltam dados; nada é inventado. O botão de WhatsApp só aparece quando o contato da empresa foi marcado como verificado.
- Todas as prévias mantêm `lang="pt-BR"`, `noindex, nofollow` e o aviso "Prévia demonstrativa…".
- No painel: editar, ver em celular/desktop, salvar versões ligadas ao lead, restaurar versão anterior, aprovar e exportar pacote ZIP estático (index.html, robots.txt, LEIA-ME com fontes, pendências e checklist, projeto.json). A exportação funciona sem credenciais.
- Validação antes de aprovar ou exportar: idioma, título, descrição, viewport, noindex, aviso, ausência de scripts/handlers e links seguros.
- Publicação opcional em link privado `/p/<token>` (noindex, CSP restritiva), só para versões aprovadas e só quando `OFFICE_PREVIEW_HOSTING=true`. Pode ser despublicada.

### WhatsApp

- Envio somente por template oficial, para contatos com autorização registrada (número, data, referência). Número publicado no site não é autorização.
- Cancelamento (no painel ou por resposta como "parar", "sair") bloqueia novos envios.
- Reserva do envio no banco antes da chamada à Meta. Resultado incerto (tempo esgotado, queda do servidor) fica em "envio a revisar" e nunca é reenviado automaticamente.
- Webhook com assinatura HMAC; atualiza entregue/lido/falhou e registra respostas.
- Link da prévia no template apenas quando a hospedagem está configurada e os parâmetros do template foram declarados explicitamente.

### Painel, rotinas e consumo

- Sala do escritório preservada, agora com o estado real de cada agente: desativado, aguardando horário, pesquisando, construindo, concluído, erro.
- Fila com filtro por etapa e busca, motivos da prioridade, fatos e fontes, rascunho, prévias, histórico, resumo do último ciclo, configuração visível sem segredos e lista do que falta configurar.
- Iniciar/pausar cada rotina e executar ciclo de teste, com autenticação e validação. O ciclo de teste usa dados fictícios (domínio `.invalid`, marcados como demonstração), não envia mensagens e não faz chamadas pagas. Há um botão para remover os dados de demonstração.
- Registro de tokens, buscas e mensagens por dia e nos últimos 30 dias. Custo estimado apenas quando há preço configurado com moeda e data de referência; caso contrário aparece "desconhecido".
- Interface responsiva (testada em 390 px de largura).

## Horários e o que acontece se o servidor estiver desligado

Tudo usa `America/Sao_Paulo`. Pesquisa e construção às 02h; envios às 09h; no máximo uma execução de cada por dia.

- Se o servidor ligar depois do horário, mas dentro da janela (`OFFICE_RESEARCH_WINDOW_HOURS`, padrão 4 h; `OFFICE_SEND_WINDOW_HOURS`, padrão 3 h), a rotina roda nesse momento. As janelas não atravessam a meia-noite.
- Se o servidor ficar desligado durante toda a janela, a rotina do dia é registrada como **perdida** e aparece no painel. Ela não é executada fora de hora.
- Se o servidor cair durante uma execução, ela fica como **interrompida** e é retomada uma única vez na mesma janela. Leads já salvos não são duplicados.
- Um envio que estava em andamento no momento da queda vira **envio a revisar** e não é repetido.

Para não perder rotinas, hospede o servidor em um serviço que fique sempre ligado (veja abaixo).

## Limites (configuráveis no `.env`)

| Variável | Padrão | Significado |
| --- | --- | --- |
| `OFFICE_MAX_LEADS` | 8 | Empresas por pesquisa |
| `OFFICE_MAX_SITES` | 2 | Prévias por noite |
| `OFFICE_MAX_WEB_CALLS` | 3 | Chamadas de busca por pesquisa |
| `OFFICE_MAX_SENDS` | 5 | Mensagens por dia |
| `OFFICE_MIN_SCORE` | 70 | Pontuação mínima para enviar |

## Configurar contas e hospedagem

Faça cada passo no painel do provedor e grave os valores **somente no `.env` do servidor ou nas variáveis de ambiente da hospedagem**.

1. **OpenAI.** Crie uma chave de projeto na plataforma de API e grave em `OPENAI_API_KEY`. Confirme que os modelos de `OPENAI_RESEARCH_MODEL` e `OPENAI_BUILDER_MODEL` estão disponíveis na sua organização e suportam busca web e saída estruturada. Defina um limite de gasto mensal na conta. A API tem faturamento próprio, separado do uso do chat.
2. **Preços.** Copie os preços vigentes da página oficial para `OPENAI_PRICE_*` e `WHATSAPP_PRICE_PER_MESSAGE`, com moeda e `OFFICE_PRICE_REFERENCE_DATE` (AAAA-MM-DD). Sem isso, os custos aparecem como desconhecidos.
3. **Hospedagem.** Use um serviço Node 24 com HTTPS, disco persistente e processo sempre ligado (VPS, Render, Railway, Fly.io etc.; o `Dockerfile` serve de ponto de partida). Configure `OFFICE_HOST=0.0.0.0`, `OFFICE_ADMIN_PASSWORD` (16+ caracteres), `OFFICE_PUBLIC_ORIGIN=https://…` e um volume para `OFFICE_DB_PATH`. Faça backup do SQLite.
4. **WhatsApp Business.** No Meta Business/Developers: registre o número comercial, gere um token de sistema permanente, anote o ID do número e o segredo do app. Grave em `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`. Escolha um `WHATSAPP_WEBHOOK_VERIFY_TOKEN` e cadastre o webhook `https://SUA_ORIGEM/webhooks/whatsapp` (campo `messages`). Confirme a versão Graph suportada em `WHATSAPP_GRAPH_VERSION`.
5. **Template.** Crie e aprove um template de categoria adequada, em português. Se usar variáveis, declare a ordem em `WHATSAPP_TEMPLATE_PARAMS` (ex.: `business` para {{1}}). Para levar a prévia, ative `OFFICE_PREVIEW_HOSTING=true` e use `preview_url` no corpo ou um botão de URL dinâmica `https://SUA_ORIGEM/p/{{1}}` com `WHATSAPP_TEMPLATE_PREVIEW_BUTTON=true`.
6. **Autorizações.** Registre no painel cada contato que autorizou receber mensagens (número, data, referência da autorização).
7. **Ativar.** Primeiro `OFFICE_DISCOVERY_ENABLED=true` e acompanhe algumas noites. Só depois `OFFICE_OUTREACH_ENABLED=true`. As rotinas também podem ser pausadas no painel.

## Pendências externas (fora do código)

- Disponibilidade dos modelos configurados na sua conta OpenAI e qualidade real da pesquisa em Natal — os testes usam respostas simuladas.
- Aprovação do template pela Meta e entrega real de mensagens — nada foi enviado.
- Hospedagem com HTTPS, domínio e backups.
- Preços vigentes da API e do WhatsApp na data em que você configurar.
- Revisão humana de cada prévia antes de mostrar ao cliente.

## Banco de dados

O esquema foi para a versão 2 com migração apenas aditiva; nenhum dado existente é apagado. Detalhes em `docs/MIGRACOES.md`.

## Mapa de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `server/agents/sdr.js` | Pesquisa com fontes e ancoragem das evidências |
| `server/agents/sitecheck.js` | Verificação segura do site oficial |
| `server/agents/construtor.js` | Briefing estruturado, saneamento e montagem do projeto |
| `server/agents/demo.js` | Provedores fictícios do ciclo de teste |
| `server/ai.js` | Transporte, parsing e erros dos provedores |
| `server/providers.js` | Composição dos agentes e template do WhatsApp |
| `server/engine.js` | Agenda, janelas, estados dos agentes e controles |
| `server/store.js` | SQLite, migrações, etapas, prévias, consumo e envios |
| `server/http.js` / `server/webhook.js` | Painel, API, prévias públicas e eventos do WhatsApp |
| `server/export.js` / `server/zip.js` | Pacote ZIP estático |
| `server/usage.js` | Estimativa de custo |
| `public/sdr-rules.js` | Pontuação, critérios e rascunho (compartilhado) |
| `public/site.js` | Layouts, renderizador com escape e validação |
| `public/stages.js` | Etapas e rótulos |
| `public/app.js`, `public/automation.js` | Escritório, construtor e aba Automação |
| `docs/VALIDACAO.md` | Testes executados e limites da validação |
| `docs/MIGRACOES.md` | Histórico do esquema |
