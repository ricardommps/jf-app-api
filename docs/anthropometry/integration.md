> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-14 - Guia de integração e validação

Contrato executável: [openapi.json](openapi.json), OpenAPI3.0.3, versão1.12.0.
Pode ser importado em Swagger Editor/Postman. A API não disponibiliza Swagger UI
ou rota de documentação automaticamente; o arquivo estático é a fonte versionada.
Testes verificam correspondência com os controllers reais, papéis, status de
sucesso, headers documentados, métricas, referências e exemplos JSON. Não confundir
exemplo válido de schema com protocolo clinicamente aprovado.

## Estado da entrega

| Parte | Situação |
| --- | --- |
| BACK-01/03 a13 | Contratos, schema e funcionalidades implementados |
| BACK-02 | Oito variantes protocolo/sexo pendentes de aprovação profissional |
| Referências numéricas | Nove casos de candidatas:8 combinações e1 alternativa; verificação aritmética Decimal/binary64 |
| Métodos clínicos em produção | Registries de densidade/conversão vazios; nenhuma fórmula liberada |
| Fluxo positivo integrado | Aprovações/funções artificiais registradas apenas nos testes |
| BACK-15 | Notificação V2 própria, outbox deduplicada e tentativa de push pós-commit; ver notifications.md |
| Painel e app reais | Contratos HTTP validados; telas/integração visual dos consumidores não executadas nesta etapa |
| Deploy Vercel/serviços externos | Não executado; inicialização isolada e build verificados localmente |

Todas as variantes Jackson-Pollock3/7, Guedes1985 e Petroski1995, para male/female,
continuam com usable=false no catálogo real. Dossiê e vetores não aprovam equações.
Não há casos clínicos de referência de variantes aprovadas para testar, pois não
existe nenhuma aprovação. O verificador Python comprova aritmética das candidatas;
a integração positiva comprova transações/autorização/contratos com fixtures.

## Consumidores, identidade e estados

Base `/api/v2/anthropometry`. JWT emitido pelo login existente, enviado como Bearer.
Admin/Root usam vínculo atual customer.userId=userId do profissional; Root não tem
bypass. User usa customer.id do JWT verificado, sem customerId por query/corpo.
Guards seguem a convenção existente: token ausente/inválido/expirado ou papel
incompatível retorna403. IDs fora do vínculo/propriedade retornam404.

O catálogo (GET protocols) também é autenticado. A versão deve ser escolhida
exatamente; active não significa aprovação. Não selecionar automaticamente a
última versão apenas pelo código nem implementar fórmulas no cliente.

| Ação | Chamada | Resultado esperado |
| --- | --- | --- |
| Prévia | POST preview |200 parcial/completa; sem gravação; pode ter canFinalize=false |
| Criar | POST assessments |201 draft, version1/revision1 |
| Editar | PATCH assessments/:id/versions/:version |200; expectedRevision; omissão preserva, null limpa campos permitidos |
| Detalhar admin | GET assessments/:id/versions/:version |200 snapshot completo autorizado |
| Finalizar | POST .../finalize |200 finalized; congela resultados/snapshot; não publica nem exige PDF |
| Solicitar PDF | POST .../pdf/retry |202 com resumo aceito; consultar GET .../pdf para estado atual |
| Baixar PDF admin | GET .../pdf/file |200 stream privado autenticado |
| Publicar | POST .../publish |200 published/visível somente com PDF pronto/íntegro e aprovação exata |
| Reabrir | POST .../reopen |201 nova versão draft; exige motivo, mantém publicação anterior |
| Listar admin | GET customers/:customerId/assessments |200 resumos de todas as revisões, filtros/paginação |
| Resumo aluno | GET me/latest |200 AssessmentStudent ou assessment:null |
| Histórico aluno | GET me/assessments |200 só publicações próprias visíveis, uma por avaliação |
| Detalhe aluno | GET me/assessments/:id |200 versão atualmente visível |
| PDF aluno | GET me/assessments/:id/pdf e .../file |Status/caminho privado e stream autenticado |
| Evolução | GET customers/:id/evolution ou me/evolution |200 séries por indicador/período, métodos separados |
| Comparação | POST customers/:id/comparison ou me/comparison |200 consulta de2–10 avaliações; sem mutação/Idempotency-Key obrigatório |

POST criar/finalizar/reabrir/publicar/PDF exige Idempotency-Key de1–128 caracteres,
com algum caractere não branco. Reutilize a mesma chave/payload para repetir uma
operação; gere nova chave para outra intenção. Mesmo par chave/payload retorna a
resposta original antes de rejeitar a revisão consumida, após revalidar acesso.
Resposta idempotente é histórica; faça GET para saber o estado mais recente.
Publicação já concluída também é idempotente por versão depois da expiração da
chave e nunca reativa uma versão antiga substituída.

version identifica snapshot histórico; revision controla concorrência dentro dele.
Use o revision do último GET nas ações. 409 REVISION_CONFLICT exige atualizar a
leitura; não sobrescrever dados cegamente. published anterior permanece visível
até o commit da substituta. PDF pendente/falho bloqueia publicação, não destrói
finalized. Retentativa do PDF conserva documento/template, com tentativa nova.

## Exemplos sintéticos e erros

IDs101/1 abaixo são fictícios: usar os IDs retornados pela API e token correspondente.
Uma criação mínima possível em ambiente com aluno vinculado é:

```json
{"customerId":101,"assessmentDate":"2026-10-15"}
```

Esse rascunho não finaliza sem completar dados e aprovação científica. A fixture
`finalization-test-only` dos testes não existe no catálogo de produção. Exemplos
com resultados/finalização no OpenAPI são ilustrativos, não liberação clínica.

PATCH com revision lido:

```json
{"expectedRevision":1,"weightKg":80,"heightCm":180,"perimetry":{"waist":80,"hip":100}}
```

Comparação consulta os dados salvos, nunca resultados enviados pelo cliente:

```json
{"metric":"bodyFatPercentage","assessments":[{"id":1,"version":1},{"id":2,"version":1}]}
```

400/403/404/409/422/503 de domínio usam o schema Error, com statusCode, code,
message, errors e requestId. errors contém field/code/message; exemplo de campo
extra aninhado: perimetry.fake / UNKNOWN_FIELD. Missing fields na finalização
são explícitos. 422 PROTOCOL_NOT_VALIDATED é esperado hoje nas variantes reais.
503 PDF_UNAVAILABLE indica arquivo ausente/íntegro inválido, sem chave ou stack.

Falhas inesperadas de escrita/banco retornam o schema UnexpectedError padrão Nest:
`{"statusCode":500,"message":"Internal server error"}`. Não prometer requestId ou
code nesse caso: o filtro do módulo cobre HttpException, não erros brutos de banco.
O teste injeta falha de constraint e verifica rollback de avaliação, versão e
resposta idempotente; após retirar a falha, a mesma chave pode ser usada novamente.

## Unidades, precisão e PDF

Peso/massas em kg, altura/perimetrias em cm, dobras em mm, IMC kg/m2, densidade g/cm3,
RCQ/RCA ratio, gordura %. Dados científicos são congelados sem arredondamento
intermediário; apresentação:2 casas, razões3, densidade5. Persistência das medidas
numeric(12,2) e resultados numeric(30,15). Comparações preservam as15 casas salvas
internamente, arredondando só a saída; 15,2 ->11,3 equivale a-3,9 p.p. e-25,66%.
Nulo não vira zero; base zero não gera divisão. Métodos incompatíveis têm deltas
nulos e reason explícito, com valores preservados lado a lado.

PDF: modelo versionado foltz-anthropometry-1, bytes privados no PostgreSQL, teto2MiB,
até20 páginas; fontes Noto Sans/OFL empacotadas. Não depende do Cloudinary de imagens.
Geração aguardada na invocação, sem Promise solta; erro fica failed, interrupção
fica pending com claim/lease20s e pode ser retomada por POST explícito após expirar.
GET não inicia geração. Resumo202 pode continuar pending mesmo após executar a
tentativa: consultar status. Pronto nunca é sobrescrito/recalculado.

downloadPath é relativo e exige Bearer em toda chamada; downloadUrl/expiresAt são
null. Arquivo com private,no-store e nosniff; respostas JSON de dados com no-store.
A rota /me resolve a publicação atual dentro da transação; nome do download inclui
a versão autorizada. Ao substituir publicação, a versão oculta deixa de ser
acessível ao aluno. Detalhes em [pdf.md](pdf.md) e [student-access.md](student-access.md).

## Testes reproduzíveis

```sh
npm run test:anthropometry:contracts
python3 docs/anthropometry/verify_reference_cases.py
ANTHROPOMETRY_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:PORTA/postgres npm run test:anthropometry:integration
```

A última URL deve ser de PostgreSQL local **descartável**, já iniciado pelo operador.
O comando recusa URL ausente/não PostgreSQL/host não local antes de iniciar Jest.
As suítes criam/removem schemas aleatórios e tabelas-base sintéticas, sem carregar
.env. Sem variável, `npm test` comum pode ignorar integração: isso não é comprovação
de que ela foi executada. Usar o comando protegido para validar esta entrega.
Não usar `npm run test:e2e` antigo como substituto: é outra configuração de testes.

Cobertura integrada: preview sem gravação, draft parcial e preenchido, erros por
campo, revisão/conflito, finalize concorrente e replay, PDF falho/retry/documento
único, publicar/replay, aluno/history/PDF, métodos incompatíveis, reabrir/editar/
publicar substituta, preservação de bytes históricos, papéis e terceiros. Dois
sexos com fixtures artificiais e oito variantes reais bloqueadas. As respostas
JSON são validadas com AJV contra o OpenAPI, não apenas por status HTTP.

O executor TypeORM foi usado para runMigrations, showMigrations, repetição sem
pendências, undo das quatro e reaplicação com tabela de controle de migrations.
Isso valida somente a cadeia antropométrica com tabelas-base sintéticas (user/customer/notifications), não a
reconstrução completa do banco legado. As demais migrations do projeto dependem
do schema/estado preexistente da API e não foram reaplicadas aqui.

## Implantação: comandos e limites

Build e configuração: Nest copia fontes para dist/src/anthropometry/pdf/assets;
Vercel api/index.ts inclui os assets de src e tem maxDuration30. Correção desta
etapa: import do Express compatível com CommonJS compilado e promessa compartilhada
para cold starts simultâneos. Uma falha não fica cacheada; nova tentativa cria
outro servidor Express. Testes usam AppModule isolado para não iniciar Firebase,
Cloudinary ou banco real; não representam um deploy Vercel completo.

Preparar artefato no ambiente de build:

```sh
npm ci
npm run build
```

As variáveis DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_DATABASE/DB_SSL e JWT_SECRET,
e as demais configurações existentes da API, devem vir do ambiente de destino.
O datasource pode ler .env.prod.local por padrão; explicite ENV_FILE_PATH.
No exemplo abaixo, `/dev/null` exige que DB_* já estejam injetadas pelo pipeline,
sem carregar arquivo local implicitamente. Conferir destino e pendências:

```sh
ENV_FILE_PATH=/dev/null NODE_ENV=production node node_modules/typeorm/cli.js migration:show -d dist/src/data-source.js
```

Após conferir a lista, o passo de migration do pipeline pode executar:

```sh
ENV_FILE_PATH=/dev/null NODE_ENV=production node node_modules/typeorm/cli.js migration:run -d dist/src/data-source.js
```

Esse comando executa **todas** as migrations pendentes do projeto, não apenas as
quatro desta funcionalidade. Não marcar migrations antigas como executadas para
contornar falhas. Não ativar synchronize; migrationsRun também permanece false.
As novas são1793642400000,1793650000000,1793653600000 e1793657200000,
nessa ordem. A última exige notifications V2 preexistente; ver [notifications.md](notifications.md). PostgreSQL15 e gen_random_uuid foram usados nos testes locais.
Não se executou migration no banco do app nem em produção nesta etapa.

Servidor convencional usa `npm run start:prod` (dist/src/main.js); Vercel usa seu
entrypoint TypeScript. Smoke depois do deploy: catálogo autenticado, draft e prévia
no aluno de teste vinculado, gate científico esperado, histórico vazio do aluno
sem publicação e recusa de acesso a terceiros. Finalização/publicação positiva real
depende de aprovar as variantes científicas e implementar/validar os métodos
correspondentes. Não contornar o gate com fixtures de testes.

## O que foi e não foi executado

Execução local: TypeScript/build, ESLint do módulo/arquivos alterados, testes com
PostgreSQL descartável e migrations reais, contrato/exemplos, verificador Decimal,
fontes do build com bytes idênticos ao source e invocação do entrypoint compilado
com Express real e AppModule/init isolados. Nenhum serviço externo foi chamado.

Não executados: deploy Vercel real, credenciais/banco/serviços completos do AppModule
em produção, teste de carga/SLA de30s, execução com usuário real ou integração das
telas jfassessoria/jfapp. A inspeção visual de PDFs sintéticos da BACK-09 já foi
realizada naquela etapa; nesta foram repetidos os testes HTTP/bytes, sem nova revisão
visual ou alteração do template. Vetores numéricos continuam pesquisa, sem aprovação.

## Resultado da execução em 02/11/2026

- Suíte completa:366 testes passaram em20 suítes, sem skips nesta execução.
- Comando protegido de antropometria:317 testes passaram em17 suítes.
- Novos testes BACK-14:12 cenários integrados,3 testes de contrato e2 de inicialização.
- Verificador independente:9 casos Decimal/binary64 das candidatas, sem aprovação.
- TypeScript, build, ESLint do módulo/API/test helper/migrations e diff --check passaram.
- Entrypoint compilado invocou Express real até init isolado; fontes/licença do
  build conferidas byte a byte. Guard do runner recusou URL ausente, host remoto
  e protocolo incorreto antes de iniciar Jest.

Logs esperados de constraints test_failure/test_patch_failure pertencem aos
cenários de rollback e não indicam falha da suíte. O warning pg de consulta
concorrente vem da introspecção de schema no teste de banco; não invalida os
asserts executados. O cluster PostgreSQL temporário foi encerrado ao finalizar.

## Atualização BACK-15

A cadeia de migrations testada agora inclui as quatro migrations e a tabela-base
notifications V2 sintética. Suítes anteriores isolam a notificação por mock para
preservar seus testes específicos; a nova suíte de notificações exercita publicação
real + outbox real + leitura/formatação V2 real, com transporte totalmente mockado.
Nenhum push real foi enviado. Os números da seção anterior registram a BACK-14;
resultados atuais e limites de navegação/recuperação em [notifications.md](notifications.md).
