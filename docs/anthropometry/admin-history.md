# BACK-11 - Histórico administrativo

GET `/api/v2/anthropometry/customers/:customerId/assessments`.
Somente Admin/Root com Bearer JWT válido e vínculo atual do aluno ao profissional.
Root não ignora o vínculo. User recebe403; identidade inválida também403, conforme
o guard existente. Ausente/fora do vínculo:404. Aluno autorizado sem avaliações
retorna200 com items vazio. Todas as respostas da listagem usam no-store.

## Query e ordenação

- page: inteiro positivo, padrão1, máximo2147483647.
- pageSize: inteiro de1 a100, padrão20.
- from/to: datas civis YYYY-MM-DD, inclusivas pela data da avaliação salva,
  independentes do fuso/data da publicação. Cada limite pode ser omitido.
- status: draft, finalized ou published.
- protocol: jackson-pollock-3, jackson-pollock-7, guedes-1985 ou petroski-1995.
- protocolVersion: string não vazia de até100 caracteres; exige protocol.
  Compara a versão exata salva, sem usar catálogo atual. Versão desconhecida
  simplesmente não encontra itens. Versão arquivada continua consultável.

Os filtros combinam com AND antes de contar/paginar. Intervalo invertido, data
inexistente, arrays/objetos, queries repetidas, vazio ou campo desconhecido:400
VALIDATION_ERROR. Não converter números decimais, notação científica ou string
vazia implicitamente. Não há filtro por data de publicação ou ordenação dinâmica.

Ordem fixa: assessmentDate DESC, assessmentId DESC, version DESC, antes da paginação.
A avaliação com a data mais recente aparece primeiro. Criar, editar ou publicar
uma avaliação retroativa não altera essa ordem. Todas as revisões aparecem, inclusive
rascunhos e publicações substituídas. Total conta revisões; totalPages=ceil(total/
pageSize), zero quando vazio. Página além do fim mantém total e devolve items vazio.

Exemplo: `/api/v2/anthropometry/customers/101/assessments?page=1&pageSize=20&from=2026-10-01&to=2026-10-31&status=published&protocol=jackson-pollock-3`.

## Resumo e detalhamento

Cada item contém id lógico, version, revision, assessmentDate, createdAt, updatedAt, status,
isVisibleToStudent, customer (id/nome histórico), protocol (código/versão ou null),
results e pdf. createdAt e updatedAt são timestamps ISO 8601 UTC da versão; o
painel exibe a última atualização com data e hora local. Resultados são os valores congelados, somente arredondados para
apresentação usando o mesmo helper do detalhe. Draft retorna results=null e não
expõe resultados intermediários ou snapshot científico. PDF contém apenas status,
documentId, templateVersion, generatedAt e errorCode. Sem documento: not-requested.
Não fornece chave/provider, hash, bytes ou link de download na lista.

O detalhamento completo existente (BACK-07), GET
`/api/v2/anthropometry/assessments/:id/versions/:version`, continua retornando o
snapshot administrativo: medidas, resultados, textos, avaliador, datas e motivo
de reabertura. Confere vínculo em cada leitura; aluno não acessa essa projeção.
Nenhuma das consultas recalcula resultados, altera o cadastro ou aprova equações.
A pendência científica dos protocolos reais permanece e não bloqueia ler drafts.

A versão publicada visível é indicada no resumo. Publicações anteriores continuam
no histórico administrativo com isVisibleToStudent=false. Durante edição, o draft
e a publicação anterior podem coexistir na lista. Consultas específicas do aluno
(`/me`) estão implementadas na [BACK-12](student-access.md).

## Consultas e consistência

Listagem usa transação REPEATABLE READ, incluindo verificação do vínculo, count,
página e enriquecimento. Evita totais/páginas de snapshots diferentes dentro da
mesma resposta. Chamadas diferentes continuam sendo novas leituras; a paginação
por offset não oferece um cursor congelado entre requisições concorrentes.

A página é consultada com SELECT explícito de campos resumidos e LIMIT/OFFSET.
Resultados e documentos são buscados em dois lotes restritos aos IDs dessa página;
nenhuma medição ou conteúdo bytea é carregado. Até cinco SELECTs, independente da
quantidade de itens da página (nenhum N+1). Drafts não carregam staging results.
Páginas vazias dispensam as consultas de enriquecimento. Índices por aluno/data/
status já existem na BACK-03; esta etapa não precisa de nova migration.

## Validação

Testes HTTP com JWT real e PostgreSQL local descartável, schema exclusivo e
migrations BACK-03/07/09. Cobertura de vazio/defaults, paginação e desempates,
limites inclusivos/leap year, datas de publicação independentes da ordenação,
filtros combinados, revisões/visibilidade, protocolo nulo ou exato, resultados/PDF
resumidos, detalhe completo, troca de vínculo, Root sem bypass e queries inválidas.
Verificação das consultas SQL assegura leitura limitada à página, consultas em
lote e ausência de medidas, bytes, storage keys e textos longos no SELECT da lista.

Execução: ANTHROPOMETRY_TEST_DATABASE_URL deve apontar para PostgreSQL local
**descartável**; executar `npx jest --runInBand`. Não usa .env nem o banco do app.

Validação concluída em 02/11/2026: 269 testes passaram em 14 suítes, incluindo
39 cenários de histórico administrativo. Lint dos arquivos alterados, TypeScript,
build, referências/operationIds/parâmetros do OpenAPI 1.8.0 e diff --check passaram.
Nenhuma migration ou mutação foi executada no banco do app.
