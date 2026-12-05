# Validação da entrega

Data: 05/12/2026. Node.js utilizado: 24.23.0.

`npm test`: 28 testes, 28 passaram, 0 falharam.

## Fluxo original preservado (`test/flow.test.js`, 6)

1. Limites de busca e mensagens e exclusão de pesquisa sem fonte retornada.
2. Pesquisa/construção às 02h, prioridade, autorização e execução única.
3. Reserva mantida após resposta incerta e atualização por webhook.
4. Autenticação do painel, verificação de origem, autorização e cancelamento por webhook assinado.
5. Integração SDR → construtor até a prévia HTML, sem mensagem para contato não autorizado.
6. Oportunidade preservada sem prévia inventada quando o construtor retorna resposta incompleta.

## SDR (`test/sdr.test.js`, 7)

- Fonte, evidência, data e "desconhecido"; descarte de fatos e sites sem fonte consultada.
- Pontuação por critérios explícitos, separada da elegibilidade.
- Rascunho curto, consultivo, apenas com fatos observados.
- Deduplicação por identificadores sem unir empresas diferentes.
- Chave ausente e falha da API: nenhuma chamada paga, nenhum dado falso.
- Verificação de site restrita ao observado e bloqueio de endereços internos.
- Etapas persistidas com histórico; status comercial separado do técnico.

## Construtor (`test/construtor.test.js`, 6)

- Composições distintas por nicho e contraste WCAG AA.
- Escape de conteúdo, metadados obrigatórios e WhatsApp só com contato verificado.
- Remoção de contatos/links inventados; uso apenas de serviços confirmados; pendências visíveis.
- Exportação ZIP validada sem credenciais.
- Editar, versionar, restaurar, aprovar, exportar e recusa de publicação sem hospedagem.
- Link privado `/p/<token>` com noindex; despublicação.

## Motor e painel (`test/engine.test.js`, 9)

- Fuso America/Sao_Paulo e padrões de limites.
- Recuperação dentro da janela e registro de rotina perdida.
- Retomada após reinício sem reenviar mensagem.
- Passagem SDR → construtor por prioridade.
- Ciclo de teste com dados fictícios, sem envio e sem chamada paga.
- Controles iniciar/pausar com autenticação e validação.
- Registro de consumo e custo desconhecido sem preço.
- Link da prévia no template somente com hospedagem configurada.
- Migração de banco da versão 2.1.0 sem perder dados.

Todos os testes usam SQLite em memória, servidor local temporário e respostas simuladas da OpenAI e da Meta. Nenhuma chamada paga, mensagem real ou publicação foi feita.

## Verificação visual

Painel executado localmente com Chromium (Playwright): ciclo de teste, abertura do lead no construtor, nova versão, aprovação e visualização em celular. Sem erros de console e sem rolagem horizontal em 390 px. Os layouts de clínica, climatização e elétrica foram inspecionados em desktop e celular.

## Não validado

Credenciais reais, disponibilidade dos modelos na conta, qualidade da pesquisa real, aprovação de template pela Meta, entrega de WhatsApp e hospedagem.
