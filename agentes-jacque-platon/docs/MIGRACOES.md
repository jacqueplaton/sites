# Migrações do banco

O controle usa `PRAGMA user_version`. As migrações rodam ao abrir o banco, em transação, e são idempotentes.

## Versão 1 (base 2.1.0)

Tabelas `leads`, `permissions`, `runs`, `deliveries` e `proposals`.

## Versão 2 (3.0.0)

Somente acréscimos; nada é apagado ou renomeado.

- `leads`: novas colunas `name_key`, `profile_status`, `service_area`, `website_url`, `profile_url`, `cnpj`, `instagram`, `services`, `facts`, `site_check`, `criteria`, `researched_at`, `created_at`, `qualified_at`, `stage`, `commercial_status`, `draft`, `draft_edited`, `preview_requested_at`, `preview_error`, `discarded_at`, `demo`.
- `permissions.registered_at`, `deliveries.replied_at`, `runs.attempts`, `runs.mode`.
- Novas tabelas: `lead_identifiers` (deduplicação), `previews` (versões das prévias), `lead_events` (histórico de etapas), `usage_log` (tokens, buscas, mensagens) e `settings` (pausas do painel).

Preenchimento automático após a migração:

- `name_key` é derivado da chave de identidade existente.
- Leads antigos são pontuados de novo com os critérios explícitos.
- Cada proposta existente vira a versão 1 da prévia do lead correspondente.
- A etapa de cada lead é calculada e registrada.

Antes de atualizar um banco em produção, copie o arquivo `.sqlite` (com o servidor parado). O teste "migra banco da versão 2.1.0 sem perder dados" cobre esse caminho.
