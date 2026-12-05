# Agentes Jacque Platon — pacote para Claude

Base de código do Escritório Virtual Jacque Platon, organizada para o Claude desenvolver o SDR e o construtor de sites. Versão 2.1.0.

## Enviar ao Claude

Envie o ZIP completo e cole:

> Leia o arquivo PROMPT-CLAUDE.md deste projeto e execute o pedido. Desenvolva os agentes SDR e construtor de sites do meu escritório Jacque Platon sobre o código existente. Implemente, teste e entregue o projeto completo. Se faltar alguma credencial, conclua o código com integrações simuladas e me mostre o que preciso configurar depois.

No Claude Code, extraia a pasta, abra o projeto e use a mesma mensagem. `CLAUDE.md` traz o contexto, e `.claude/agents/` contém as definições dos auxiliares `sdr-jacque` e `construtor-jacque`. Elas servem ao desenvolvimento dentro do Claude Code. O agendamento do produto é executado pelo servidor Node.

## O que esta base já contém

- Escritório visual, SDR manual, construtor manual e aba Automação.
- Módulos separados de pesquisa (`server/agents/sdr.js`) e criação de briefings (`server/agents/construtor.js`).
- Pesquisa pela API da OpenAI, seleção de fontes, limites e registro de tokens.
- Renderização de prévias HTML a partir dos briefings estruturados.
- Persistência da automação em SQLite. Os projetos manuais ainda ficam no navegador.
- Pesquisa e construção às 02h; até cinco envios elegíveis às 09h, no horário de Brasília. As duas rotinas vêm desativadas.
- Integração oficial WhatsApp por template, autorização registrada, cancelamento, assinatura do webhook e proteção contra reenvio incerto.
- Seis testes locais com serviços externos simulados.

Os novos arquivos de orientação pedem ao Claude para implementar melhorias adicionais. Eles não ativam integrações nem executam essas melhorias sozinhos.

## Melhorias pedidas ao Claude, ainda não implementadas

O pedido inclui painel de iniciar/pausar, modo de demonstração, qualificação mais detalhada, rascunhos personalizados, evolução dos layouts por nicho, histórico de versões, exportação em pacote e controles adicionais de consumo. O runtime atual do construtor gera conteúdo e usa o renderizador existente; ele não gera projetos arbitrários completos.

A base não publica prévias, não gera links públicos automaticamente e não inclui esses links no template do WhatsApp. Dados de resposta comercial e todos os estados propostos no prompt também precisam ser implementados. A aparência do painel original foi preservada.

## Executar localmente

Requisito: Node.js 24 ou superior. Não há dependências npm externas para instalar.

```sh
npm test
npm start
```

Abra `http://127.0.0.1:8080`. Sem um `.env` configurado, o painel abre com as rotinas automáticas desativadas.

Para configurar, copie `.env.example` para `.env`. No Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

No Linux/macOS:

```sh
cp .env.example .env
```

Edite o arquivo localmente; não envie chaves ou senhas na conversa. Reinicie o servidor depois de alterar as variáveis.

## Ativar as integrações depois do desenvolvimento

1. Configure uma chave de projeto em `OPENAI_API_KEY` e modelos disponíveis na sua organização em `OPENAI_RESEARCH_MODEL` e `OPENAI_BUILDER_MODEL`. A pesquisa exige ferramentas de busca e saída estruturada compatíveis. O padrão herdado da base é `gpt-5-mini`; a disponibilidade não foi verificada na sua conta.
2. Ajuste cidade, nichos, horários e limites no `.env`. Ative a pesquisa com `OFFICE_DISCOVERY_ENABLED=true` somente quando quiser consumir a API.
3. Configure o número comercial, token, versão Graph suportada, template aprovado, idioma e segredos do webhook da Meta. A versão Graph no exemplo é herdada da base e precisa ser validada na conta antes do uso real.
4. Configure uma origem HTTPS e o webhook `/webhooks/whatsapp`. Valide a assinatura, as notificações e o template na conta da Meta. Registre os contatos autorizados.
5. Ative `OFFICE_OUTREACH_ENABLED=true` somente depois dessa configuração. A aceitação da mensagem pela API é distinta da entrega; o webhook atualiza os estados.

Os testes utilizam respostas simuladas; não comprovam acesso aos modelos, aprovação de template, entrega real ou integração de conta. Nenhuma chamada paga ou mensagem real foi realizada na preparação do pacote.

## Horário, hospedagem e cobrança

As rotinas atuais têm uma janela de uma hora a partir do horário configurado e uma execução por dia. O servidor precisa estar ativo nessa janela. Se ficar desligado durante toda a janela, a execução não é recuperada naquele dia. O arquivo de pedidos solicita que o Claude documente e melhore essa experiência.

Hospede o escritório em um serviço Node 24 com HTTPS e disco persistente. Para acesso em rede, configure `OFFICE_HOST=0.0.0.0`, uma senha de administrador com ao menos 16 caracteres e `OFFICE_PUBLIC_ORIGIN`. Use um volume para o SQLite, faça backups e preserve a rota do webhook. O Dockerfile incluído é um ponto de partida. Publicação de arquivos estáticos serve para as prévias exportadas; a automação exige o processo Node ativo.

O runtime desta versão usa a API da OpenAI; o Claude será o desenvolvedor. A API tem faturamento e créditos próprios, distintos do uso dentro do chat. Benefícios de API eventualmente disponíveis precisam estar ativos na conta de API correspondente. Não há mecanismo neste projeto para capturar sobra de créditos da assinatura.

## Mapa de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `PROMPT-CLAUDE.md` | Pedido completo de desenvolvimento |
| `CLAUDE.md` | Contexto e regras do projeto para o Claude Code |
| `.claude/agents/sdr-jacque.md` | Auxiliar de desenvolvimento do SDR |
| `.claude/agents/construtor-jacque.md` | Auxiliar de desenvolvimento do construtor |
| `server/agents/sdr.js` | Pesquisa com evidências |
| `server/agents/construtor.js` | Briefings de prévias |
| `server/ai.js` | Transporte, parsing e erros dos provedores |
| `server/providers.js` | Composição dos agentes e envio WhatsApp |
| `server/engine.js` | Orquestração e horários |
| `server/store.js` | Persistência e reservas de envio |
| `public/domain.js` | Qualificação manual e renderizador HTML |
| `docs/VALIDACAO.md` | Resultado e limites da validação |
| `docs/REFERENCIAS.md` | Documentação oficial consultada |
