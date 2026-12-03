# BACK-03 — Persistência da avaliação antropométrica

Implementação: entidades TypeORM e migration
`1793642400000-CreateAnthropometryTables.ts`.
Base: [contratos BACK-01](./contracts.md) e [pendências científicas BACK-02](./protocol-validation.md).
Nenhuma equação é aprovada, cadastrada ou executada nesta etapa.

## Estrutura

| Tabela | Responsabilidade |
| --- | --- |
| `anthropometric_assessments` | Identidade lógica, aluno e autor da criação. |
| `anthropometric_assessment_versions` | Versão, contador de concorrência, estado, data civil, snapshots de aluno/avaliador, nascimento, sexo da equação, peso, altura, protocolo, parecer e metadados científicos. |
| `anthropometric_measurements` | Uma linha por versão e medida: 15 perimetrias em cm e 9 dobras em mm. |
| `anthropometric_results` | Uma linha por versão e indicador, valor decimal, unidade, estado, motivo, versão de método e classificação opcional. |
| `anthropometric_documents` | Um documento/job por versão, UUID, estado, template, metadados privados de armazenamento, checksum, tamanho e contador de tentativas. |

O `id` da avaliação lógica corresponde ao `id` público do contrato. O `id` da
linha de versão é interno, usado pelas medidas, resultados e PDF; não substitui o
par público `assessmentId + version`. `version` é a revisão histórica; `revision`
é o contador de concorrência dentro dela. PDF tem contador de revisão próprio.

O aluno não muda depois da criação. A versão possui `customerId` ligado à
avaliação por FK composta, impedindo associar a versão a outro aluno. Autoria e
identidade da avaliação também são imutáveis. Reaberturas registram versão de
origem consolidada da mesma avaliação e motivo obrigatório.

Os nomes do aluno e do avaliador são snapshots. Não são recalculados em consultas
pelo perfil atual. Dados históricos de nascimento, sexo da equação, peso e altura
ficam na versão. O vínculo profissional vigente continua sendo consultado via
`customer.userId` nos futuros serviços; FK não substitui autorização de acesso.

## Unidades, precisão e ausência

Peso/altura e medidas usam `numeric(12,2)`; resultados usam `numeric(30,15)`.
As entidades representam esses valores como **strings**, respeitando a leitura
nativa de `numeric` pelo PostgreSQL e evitando conversão implícita que perca
precisão. A camada de resposta futura deve produzir os números JSON e o
arredondamento da BACK-01. O motor não deve arredondar resultados intermediários
nem usar o valor persistido já quantizado como insumo para outro cálculo.
A precisão de persistência não equivale aos 50 dígitos dos vetores de pesquisa.

Escalas são decisões de armazenamento, não limites clínicos. PostgreSQL arredonda
entradas à escala da coluna; a validação futura dos DTOs deve rejeitar entradas
com mais de duas casas antes de persistir, conforme contrato. Zero, negativos,
NaN e unidades incompatíveis são rejeitados pelo banco nas medidas. Resultados
indisponíveis têm valor `NULL`, motivo e estado; zero não substitui ausência.
Resultados prontos exigem valor, unidade correta e versão do método.

Uma medida não informada não tem linha. Limpar uma medida do rascunho significa
remover sua linha, não gravar zero. `perimetry.waist` e `perimetry.abdomen` são
campos diferentes; lados e braços contraídos/relaxados também são distintos.
`skinfolds.calf` é separado das circunferências direita/esquerda de panturrilha.
Datas civis são `date`/string; eventos são `timestamptz`/Date.

## Integridade e preservação do histórico

A migration instala checks, FKs, índices e triggers PostgreSQL:

- Uma versão começa em `draft`, revisão1; numeração histórica sequencial por
  avaliação, serializada pelo lock da identidade lógica.
- No máximo um rascunho ativo e uma versão visível ao aluno por avaliação.
- Nascimento anterior/igual à avaliação; idade em anos completos consistente
  quando preenchida; protocolo e versão informados juntos.
- A consolidação exige dados básicos completos, snapshot científico não vazio,
  oito resultados prontos e medidas de cintura/quadril. Não permite pular de
  rascunho diretamente para publicada.
- Após consolidar, inputs, nomes, textos, snapshot científico, medidas e resultados
  não podem ser editados nem excluídos. Correção exige nova versão.
- Na versão consolidada só se permite publicar e depois alterar a visibilidade
  da publicação preservando sua data original; cada update incrementa revisão.
- Publicação exige PDF `ready` daquela versão. Esse check não publica sozinho.
- Medidas/resultados e documentos bloqueiam a linha da versão antes de mutações,
  serializando essas escritas com a finalização/publicação.
- Documentos só existem para versões consolidadas. Começam `pending`, passam para
  `ready` ou `failed`; retry é `failed -> pending`, incrementando tentativas e
  revisão. Um arquivo pronto é imutável. Ausência da linha significa
  `not-requested` na resposta; não é necessário criar PDF para rascunho.
- Documento pronto exige storage privado identificado, checksum SHA-256,
  tamanho positivo, template e data de geração. URLs assinadas não são persistidas.
- FKs usam `RESTRICT`, sem exclusão em cascata para aluno, autor, avaliação,
  versões, medidas, resultados ou documentos. Excluir um cadastro com histórico
  antropométrico será recusado pelo banco; os serviços existentes devem tratar
  esse impedimento de forma adequada quando a funcionalidade entrar em uso.

`storageProvider` e `storageKey` usam `select:false`. Isso reduz exposição
acidental, mas não substitui DTOs de resposta explícitos e autorização do PDF.
Reprocessamento não sobrescreve arquivo pronto; mudanças de conteúdo exigem nova
versão da avaliação. Tentativas são contadas na linha do job; auditoria detalhada
por tentativa/eventos, se necessária, pertence à BACK-09.

Os checks são defesa estrutural, **não validação científica**. Um JSON não vazio
não prova que houve aprovação profissional. BACK-04/05/08 precisam conferir a
variante aprovada, obrigatoriedade de dobras, aplicabilidade, referências, cálculo
válido e snapshot imutável antes da transição. Nenhuma semente de protocolo ou
aprovação foi inserida nesta migration. Classificação clínica não é gerada aqui.

## Responsabilidades das próximas tasks

BACK-07/08 devem editar medidas e incrementar a revisão da versão na mesma
transação. `@VersionColumn` e a trigger de incremento sozinhas não detectam um
cliente desatualizado: a escrita deve filtrar `WHERE id = :id AND revision =
:expectedRevision`, verificar o número de linhas e devolver409 se zero. Escritas
de medidas/resultados isoladas não incrementam automaticamente a revisão do pai.

Para finalizar: bloquear/conferir revisão, calcular e validar cientificamente,
salvar resultados enquanto a versão está `draft` e consolidar a versão na mesma
transação. Nenhum endpoint deve expor resultados temporários de rascunho; usa-se
a prévia. O banco permite o staging de resultados no rascunho para essa operação
atômica, embora a projeção de resposta de rascunho continue com `results:null`.

Para publicar nova versão: retirar a visibilidade da anterior, publicar a nova
com seu PDF pronto e incrementar as revisões na mesma transação. A anterior
continua com estado/data de publicação preservados. A única publicação visível
é garantida por índice; a obrigação de manter uma visível após a operação completa
é responsabilidade transacional da BACK-10. PDF e notificações são tarefas futuras.

Não há exclusão ou despublicação exposta nesta entrega. Nem o `AppModule` nem os
controllers foram alterados: as entidades são descobertas pelo glob existente
`**/*.entity{.ts,.js}`; registro de repositórios em módulos de serviço virá quando
esses serviços forem implementados. Não habilitar `synchronize`.

## Migration e deploy

`src/data-source.ts` mantém `synchronize:false` e `migrationsRun:false`.
Subir a aplicação **não aplica** a migration. O deploy deve aplicar migrations
explicitamente no banco configurado, antes de utilizar os novos repositórios.

Exemplo após conferir o arquivo de ambiente e o destino:

```sh
ENV_FILE_PATH=/caminho/do/arquivo-de-ambiente npm run migration:run
```

Sem `ENV_FILE_PATH`, o datasource pode selecionar `.env.prod.local`; não executar
com ambiente implícito por conveniência. Nenhuma migration foi executada nos
bancos de desenvolvimento ou produção da aplicação durante esta task.

A migration usa `gen_random_uuid()` do banco e não instala extensão. A função
precisa estar disponível no destino (foi validada em PostgreSQL15). A entidade
usa `@PrimaryColumn` com default SQL para evitar que o TypeORM solicite instalação
automática de extensão de UUID por causa dela.

`down` remove exclusivamente as cinco tabelas novas, suas funções/triggers e
os cinco enums novos. Em ambiente com dados reais isso elimina o histórico
antropométrico: o rollback é destrutivo, exige backup e procedimento de deploy.
A reversão foi exercitada somente no banco descartável.

## Validação realizada

Testes em cluster PostgreSQL15 temporário, distinto dos ambientes da aplicação,
com schema aleatório e tabelas-base sintéticas de aluno/usuário. Sem carregar `.env`.
O teste é opt-in por `ANTHROPOMETRY_TEST_DATABASE_URL`, aceita somente host local,
cria/remove apenas seu schema temporário e não altera tabelas preexistentes.

```sh
ANTHROPOMETRY_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59543/postgres \
  npm test -- --runInBand --watchman=false src/anthropometry/anthropometry-database.spec.ts
```

A porta acima corresponde ao banco descartável usado nesta sessão; não pressupõe
que ele continue em execução. Para repetir, forneça um PostgreSQL local de teste.
Sem a variável, a suíte de integração fica ignorada explicitamente; isso não
significa que foi executada.

Resultado desta sessão: 60 testes passaram (49 existentes + 11 de integração),
TypeScript sem erros e ESLint dos arquivos novos aprovado.

Cobertura: up/down/up, colunas/FKs das entidades versus schema real, 24 medidas,
precisão e datas, ausência/null, unidades/domínios, revisão esperada, imutabilidade,
reabertura, preservação da publicação anterior, PDF pronto/privado, falha/retry e
exclusões restringidas. Os valores usados nos testes são fixtures de persistência,
sem aprovação clínica e sem uso em alunos reais.
