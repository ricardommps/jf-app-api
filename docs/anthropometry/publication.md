> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-10 - Publicação da avaliação

POST `/api/v2/anthropometry/assessments/:id/versions/:version/publish`.
Exemplo de corpo: `{ "expectedRevision": 2 }`. Bearer JWT e Idempotency-Key
(1-128 caracteres) obrigatórios. HTTP 200 com AdminDetail e Cache-Control: no-store.
Somente Admin/Root com vínculo atual `customer.userId=actorId`, sem bypass de Root.
Aluno não publica. Identidade verificada inválida:403; avaliação fora do vínculo:404.

## Condições da primeira publicação

- Versão finalized e revision igual à expectedRevision; rascunho nunca publica.
- Snapshot e oito resultados completos/ready, medidas e métodos preservados.
- Aprovação do protocolo/versão/sexo exatos, consultada no catálogo versionado,
  incluindo versão arquivada. Revalida aplicabilidade e compara critérios,
  referências e versão da evidência com o snapshot. Não substitui pelo protocolo
  mais recente e não recalcula resultados com o motor atual.
- Documento ready da mesma versão, provider/chave privados corretos, bytes
  presentes, tamanho e SHA-256 íntegros, hash da fonte igual ao snapshot atual.
- Nenhuma publicação visível de versão maior para a mesma avaliação lógica.

Protocolos reais permanecem pendentes da BACK-02. Esta task não valida equações
nem libera variantes. Todos os exemplos positivos dos testes usam aprovação e
funções explicitamente sintéticas, registradas somente nos testes.

## Transação e visibilidade

Locks na ordem vínculo/customer, avaliação lógica, versão e documento. A operação
serializa publicações concorrentes, inclusive de versões diferentes. A transação
oculta a versão anteriormente visível desta avaliação e publica a nova, gravando
publishedAt no banco e incrementando revision uma vez. A versão anterior mantém
status published e publishedAt original; apenas visibilidade/revision/updatedAt
mudam. A unicidade parcial do schema garante no máximo uma versão visível por
avaliação lógica. Avaliações lógicas diferentes não substituem umas às outras.

Falha em qualquer validação/escrita faz rollback de tudo, inclusive de ocultar a
versão anterior e da resposta idempotente. Resultados, textos, medidas, arquivos e
finalizedAt nunca são modificados. Nova edição mantém a publicação anterior até
publicar efetivamente a nova versão. Estado da avaliação difere do estado do PDF:
falha ou geração pendente preserva finalized e não inicia geração automaticamente.
Use a retentativa BACK-09 para recuperar o PDF e repita a publicação após ready.

O download versionado existente na BACK-09 passa a autorizar o aluno proprietário
assim que o commit deixa published+isVisibleToStudent. Versões finalizadas,
rascunhos, histórico substituído e dados de outro aluno seguem inacessíveis.
As listagens/detalhes `/me` estão implementadas na [BACK-12](student-access.md).
A [BACK-15](notifications.md), explicitamente solicitada, adiciona a notificação
V2/evento transacional. Push é tentado somente depois do commit, sem desfazer
publicação em falha de transporte. As condições científicas/PDF permanecem iguais.

## Idempotência e erros

A tabela anthropometry_requests persiste a resposta por ator+rota+chave por 24h.
Mesmo payload/chave retorna a resposta original antes de testar revision consumida;
payload diferente na mesma chave:409 IDEMPOTENCY_CONFLICT. Vínculo é validado antes
de devolver replay, inclusive se o responsável tiver sido alterado.

Além da chave temporária, status published é a identidade durável da publicação:
repetir com chave nova ou depois da expiração não altera revision, datas, arquivo
ou visibilidade. ExpectedRevision antiga é aceita nesse no-op. Se a versão foi
substituída, ela permanece oculta. Isso impede replay de restaurar versão antiga.
A resposta persistida da chave é histórica e pode conter isVisibleToStudent=true
mesmo após substituição; consultar GET da versão para o estado mais recente.

- 400 VALIDATION_ERROR: DTO, paths ou chave inválidos; campos extras rejeitados.
- 409 REVISION_CONFLICT: revisão divergente numa nova transição.
- 409 INVALID_STATE: versão ainda draft.
- 409 PDF_NOT_READY: documento ausente, pending ou failed.
- 409 NEWER_VERSION_PUBLISHED: tentativa de publicar finalized mais antiga.
- 422 INCOMPLETE_ASSESSMENT / PROTOCOL_NOT_VALIDATED / PROTOCOL_NOT_APPLICABLE:
  snapshot incompleto, aprovação ausente/divergente ou aplicabilidade inválida.
- 503 PDF_UNAVAILABLE: conteúdo ausente/corrompido ou PDF vinculado a outra fonte.

Erro não reserva a Idempotency-Key; após corrigir a dependência é possível repetir
com a mesma chave. Ação publicada repetida não revalida ciência/PDF retroativamente:
é somente leitura do estado histórico, sem tornar dados novos visíveis.

## Dependências e validação

BACK-10 não criou migration. Após a BACK-15, também é necessária a migration
1793657200000 (outbox), além de BACK-03/07/09 e notificações V2 existentes. Nenhuma migration ou publicação
foi executada no banco do app. Os testes usam PostgreSQL local descartável, schema
próprio, JWT real e todas as migrations. Não carregam arquivos .env ou dados reais.

Cobertura: primeira publicação/stream do aluno, proibição de acesso indevido,
expiração da chave, replay, nova chave e data/revisão estáveis, PDF ausente/falho/
pendente, aprovação pendente/divergente/arquivada, integridade/fonte do PDF,
rollback após ocultar a publicação anterior, corridas entre versões e vínculo
alterado antes do replay. Nenhum arquivo é gerado ou recalculado pela publicação.

Executar com `ANTHROPOMETRY_TEST_DATABASE_URL` apontando para PostgreSQL local
**descartável** e `npx jest --runInBand`. O teste não usa o banco normal do app.

Validação concluída em 02/11/2026: 230 testes passaram em 13 suítes, incluindo
13 cenários de publicação com PostgreSQL. Lint dos arquivos alterados, TypeScript,
build, referências/operationIds/parâmetros do OpenAPI 1.7.0 e diff --check passaram.
O teste antigo que exigia a ausência da rota publish foi removido, substituído pela
cobertura de integração da funcionalidade implementada.
