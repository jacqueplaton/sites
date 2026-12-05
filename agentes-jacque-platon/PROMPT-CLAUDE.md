# Pedido para o Claude: desenvolver os dois agentes do meu escritório

Trabalhe no projeto anexado `agentes-jacque-platon-claude`. Quero que você desenvolva e entregue o código dos agentes do meu Escritório Virtual Jacque Platon, aproveitando o que já existe. Execute as alterações e os testes quando seu ambiente permitir; entregue os arquivos completos se estiver trabalhando apenas no chat.

## Meu objetivo

Sou Jacque, especialista em presença digital, sites e Google. Atendo pequenos negócios com sites, Perfil da Empresa no Google, Google Ads e soluções de atendimento pelo WhatsApp.

Quero um escritório visual com um agente SDR e um agente construtor de sites. Durante a madrugada, o sistema deve pesquisar oportunidades e preparar prévias. Pela manhã, quero abrir o painel e encontrar uma fila organizada, entender por que cada empresa foi selecionada e decidir os próximos passos. O envio automático deve funcionar apenas para os contatos elegíveis na integração oficial configurada.

## Comece pela base fornecida

1. Leia `CLAUDE.md`, `README.md`, `.env.example`, os dois módulos em `server/agents/` e os testes.
2. Execute `npm test` antes das alterações. A base usa Node.js 24+, JavaScript ESM e SQLite nativo.
3. Preserve o escritório visual e os fluxos manuais de SDR e construtor. Preserve dados existentes e documente migrações necessárias.
4. No Claude Code, use os auxiliares `sdr-jacque` e `construtor-jacque` definidos em `.claude/agents/`. Se esse recurso não estiver disponível, faça o mesmo trabalho na sessão principal.
5. Distinga as definições de desenvolvimento do Claude dos agentes do produto: o funcionamento diário precisa estar implementado no servidor, integrado ao banco e ao painel.

## Agente 1 — SDR Jacque

Implemente um fluxo de pesquisa, qualificação e preparação de contato:

- Pesquisa pública por cidade e nicho, começando por Natal e região. Nichos iniciais: clínicas odontológicas, climatização e serviços elétricos, todos editáveis.
- Cada empresa precisa de nome, segmento, cidade, URL da fonte, evidência do que foi observado e data da pesquisa. Quando um dado estiver ausente, marque como desconhecido.
- Priorize oportunidades verificáveis de site e presença no Google. Não trate “não encontrei o site” como prova de que ele não existe. Não prometa avaliar velocidade ou SEO sem executar uma verificação correspondente.
- Gere uma pontuação de 0 a 100 com critérios explícitos e motivo visível. Diferencie atratividade comercial de elegibilidade para receber mensagens.
- Deduplicate por identificadores comerciais disponíveis e dados normalizados. Não una empresas diferentes só porque usam a mesma plataforma ou têm nomes parecidos.
- Prepare uma mensagem curta, pessoal e consultiva. Apresente Jacque como especialista em presença digital, sites e Google. Use apenas fatos observados. Não invente urgência, promessa de faturamento, depoimento ou relação prévia.
- Mantenha rascunhos disponíveis para revisão e cópia, mesmo quando não houver autorização para envio automático.
- Persista as etapas: pesquisado, qualificado, prévia pendente, prévia pronta, aguardando autorização, apto para envio, envio aceito, entregue, respondeu, cancelado e falhou. Separe status comercial de status técnico para não confundir uma entrega com uma venda.
- No WhatsApp, preserve o registro de número fornecido, autorização, data e referência; cancelamentos impedem envios posteriores. Número publicado na internet não deve ser tratado como autorização.
- Use a API oficial com configuração de template e webhook. A versão atual envia um template, mas ainda não publica a prévia nem inclui um link automaticamente. Para incluir a prévia, implemente hospedagem e parâmetros do template explicitamente; não prometa um link que não existe.
- Evite duplicidade após timeout, reinício e erro da API. Mantenha resultado incerto para revisão; não faça tentativas cegas.

## Agente 2 — Construtor Jacque

Implemente um fluxo de geração de prévias a partir dos leads escolhidos:

- Receba o identificador do lead, nome da empresa, nicho, cidade, fontes e fatos verificados.
- Use saída estruturada da IA para conteúdo e configuração visual. O renderizador precisa escapar conteúdo e validar links; não execute código arbitrário vindo do modelo.
- Crie uma prévia responsiva e adequada ao nicho, com apresentação, serviços confirmados, área de atendimento quando conhecida e caminho claro para contato.
- Melhore os temas existentes para que clínica, climatização e serviços elétricos tenham composições adequadas. Trabalhe tipografia, contraste, espaçamento e hierarquia; evite entregar apenas três variações de cor do mesmo layout.
- Se faltarem dados, gere uma prévia conceitual com as pendências visíveis para Jacque. Não invente avaliações, profissionais, certificações, endereço, fotos da equipe, preços ou resultados.
- Mostre botão de WhatsApp somente com um contato verificado do negócio. Não confunda o contato do negócio com o contato comercial de Jacque.
- Permita editar o conteúdo, visualizar em celular e desktop, aprovar e exportar um pacote estático. Antes de publicação, valide links, metadados e HTML.
- Preserve `lang="pt-BR"`, título, descrição e acessibilidade básica. Prévias devem indicar que são demonstrativas e usar `noindex`. Indexação e dados estruturados definitivos ficam para a versão publicada e revisada.
- Guarde versões ou histórico suficiente para recuperar uma prévia anterior. Vincule a prévia ao lead original.
- A exportação deve funcionar sem credenciais. Publicação precisa de hospedagem configurada; não confunda exportar HTML com ter um site online.

## Agendamento e consumo

- Use `America/Sao_Paulo`. Valores iniciais: pesquisa e construção às 02h; envios elegíveis às 09h.
- Preserve execução única por dia e reservas no banco. Documente o comportamento quando o servidor estiver desligado na janela programada.
- Limites iniciais: até 8 empresas por pesquisa, 2 prévias por execução, 5 envios por dia e 3 chamadas da ferramenta de busca. Mantenha configuração por ambiente.
- Implemente controles de iniciar, pausar e executar pesquisa de teste no painel, com autenticação e validação no servidor. O modo de teste precisa ser explícito, usar dados fictícios e não enviar mensagens nem consumir API paga.
- Registre tokens e chamadas. Se incluir estimativa financeira, use preços configuráveis, moeda e data de referência; custos desconhecidos devem aparecer como desconhecidos. Inclua cobrança de busca quando aplicável.
- Não prometa consumo ilimitado ou que sobra de créditos do chat será usada automaticamente. Esta base chama a API da OpenAI; verifique modelos e ferramentas disponíveis antes de ativar. Claude está sendo usado para desenvolver o sistema. Uma troca do provedor de execução exige um adaptador e testes próprios.
- O servidor deve permanecer ativo para executar as rotinas. Não deixe o funcionamento depender de uma aba de chat aberta.

## Painel e experiência

Preserve a sala do escritório e mostre o estado real dos agentes: desativado, aguardando horário, pesquisando, construindo, concluído ou erro. Só mostre “pesquisando” ou “construindo” quando houver trabalho em execução.

Inclua fila de oportunidades, motivo da prioridade, prévias, histórico, consumo, configuração visível sem segredos e um resumo do último ciclo. A interface deve funcionar no celular, com mensagens simples para falhas e configurações incompletas. Dados de demonstração precisam estar identificados.

## Qualidade e entrega

Use testes com provedores simulados para confirmar pesquisa com fonte, seleção por prioridade, passagem do SDR ao construtor, exportação, agendamento no fuso correto, deduplicação e retomada após reinício. Preserve os testes de autorização, cancelamento, assinatura do webhook e resultado de envio incerto. Teste também ausência de chave e falhas das APIs sem produzir dados falsos.

Não exponha chaves, tokens ou senhas no navegador, no repositório ou na conversa. Deixe `.env.example` sem valores reais e as rotinas de produção desativadas até configurar as contas. Não faça chamadas pagas, mensagens reais ou publicação para demonstrar um teste.

Entregue:

1. Projeto completo atualizado e, quando possível, ZIP pronto para baixar.
2. Comandos de instalação, execução e testes.
3. Descrição curta do que já funciona, com resultados dos testes realmente executados.
4. Passos de configuração das contas e hospedagem, sem pedir que eu cole segredos no chat.
5. Pendências externas claramente separadas do código implementado.

Comece lendo o projeto e implementando. Não pare apenas em um plano ou uma imagem do painel.
