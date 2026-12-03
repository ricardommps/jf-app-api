> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-07 — Rascunhos de avaliação antropométrica

Implementados, sob `/api/v2/anthropometry`:

| Método | Rota | Resposta |
| --- | --- | --- |
| POST | `/assessments` | 201, avaliação lógica e versão 1 em rascunho |
| GET | `/assessments/{id}/versions/{version}` | 200, detalhe administrativo da versão |
| PATCH | `/assessments/{id}/versions/{version}` | 200, rascunho editado e revisão incrementada |

Contrato: [OpenAPI 1.4.0](./openapi.json). Rascunhos não publicam resultados, geram
PDF ou notificações. Listagem de histórico pertence à BACK-11; reabertura e
finalização à BACK-08. Nenhuma equação científica foi liberada por esta task.

## Acesso e identidade

JWT verificado pelo guard existente, perfis `Admin`/`Root`. O aluno precisa estar
vinculado ao profissional autenticado em cada operação. Root não recebe bypass.
Ator é lido de `request.user`, nunca de campos do corpo ou token apenas decodificado.
Identidade inválida/perfil proibido retorna 403; recurso inexistente e recurso
fora do vínculo retornam o mesmo 404. Um token de aluno não acessa estas rotas.

Na escrita, a linha do aluno é bloqueada e o vínculo conferido dentro da transação;
uma transferência de responsável não passa no intervalo entre autorização e
commit. Na leitura, uma transação `REPEATABLE READ` mantém campos, medidas e revisão
consistentes. Todos os retornos de sucesso usam `Cache-Control:no-store`.

Aluno e autor original não podem ser enviados para sobrescrever identidades.
O autor original permanece em `createdById`. O avaliador do rascunho vem do token e
do nome cadastrado, sendo atualizado na edição pelo responsável atual. Nomes
ficam como snapshots: consultas não os recalculam a partir do perfil atual.

## Criar e retomar

São suficientes aluno e data. Outras medidas podem ser omitidas, mas valores
fornecidos devem ser válidos. Exemplo sintético:

```http
POST /api/v2/anthropometry/assessments
Authorization: Bearer <token-do-profissional>
Idempotency-Key: <chave-unica-da-criacao>
Content-Type: application/json
```

```json
{
  "customerId": 101,
  "assessmentDate": "2026-10-15",
  "protocol": {"code": "jackson-pollock-3", "version": "pending-v1"},
  "perimetry": {"waist": 80, "hip": 100},
  "skinfolds": {"biceps": 6},
  "interpretation": "Observação profissional em elaboração."
}
```

O ID deve pertencer a aluno do profissional. A resposta é `{assessment: ...}`,
com `id` público da avaliação lógica, `version:1`, `revision:1`, `status:"draft"`,
dados informados, medidas ausentes como null e nomes mínimos do aluno/avaliador.
Não retorna entidades completas de cadastro, senha, CPF ou chaves de armazenamento.
`results` e `scientificSnapshot` são null no rascunho; resultados de preenchimento
continuam sendo consultados na prévia da BACK-06. PDF fica `not-requested`.

Retome a mesma versão pelo GET usando `id` e `version` retornados. O GET também
suporta a projeção administrativa de versões consolidadas para os próximos fluxos;
PATCH continua restrito a rascunho. Nunca recalcula resultados históricos no GET.

## Editar: omissão, null e concorrência

```http
PATCH /api/v2/anthropometry/assessments/1/versions/1
Authorization: Bearer <token-do-profissional>
Content-Type: application/json
```

```json
{
  "expectedRevision": 1,
  "perimetry": {"waist": 79.5, "hip": null},
  "skinfolds": {"chest": null, "biceps": 7},
  "protocol": null,
  "notes": null
}
```

Campos omitidos preservam seu valor, inclusive dentro de perimetria/dobras.
Null limpa uma medida, nascimento, sexo, peso, altura, texto ou protocolo. O objeto
inteiro de medidas não aceita null: envie as chaves individuais a limpar.
A data da avaliação não pode ser apagada. Protocolo, quando presente, exige par
completo código/versão; alterar/limpar protocolo não apaga dobras extras.

A revisão esperada é obrigatória. A transação bloqueia a versão, verifica estado
e revisão, valida o conteúdo **após mesclar** com dados atuais, grava as medidas e
incrementa a revisão exatamente uma vez. A atualização também filtra a revisão
no SQL. Uma segunda edição concorrente com revisão antiga recebe 409
`REVISION_CONFLICT`, sem sobrescrever a primeira. Campos não editáveis (aluno,
autoria, versão, revisão técnica, resultados, status, snapshot) são rejeitados.

Data/nascimento alterados recalculam a idade em anos completos. A validação
compartilha `normalizeCalculationInput` e `ageOnDate` com o motor. Valores
negativos/zero, não finitos, strings numéricas, precisão maior que duas casas,
datas inválidas/futuras e nascimento posterior à avaliação são 400. Na persistência,
`numeric(12,2)` também exige valores até 9999999999.99; esse limite é técnico, não
uma classificação clínica. IDs/revisões usam inteiros positivos até 2147483647.

No banco, medida ausente não tem linha; unidade é cm na perimetria e mm nas dobras.
A gravação recompõe as medidas do estado mesclado e invalida resultados temporários
que eventualmente existam no rascunho. Se qualquer gravação falhar, são revertidos
texto, data, revisão, exclusão/inserção de medidas e demais alterações da operação.

Versão finalizada/publicada recebe 409 `INVALID_STATE`; não é reaberta nem alterada
implicitamente. A nova versão histórica pertence à BACK-08.

## Protocolo e validação científica

Versões pendentes, mas ativas, podem ser selecionadas no rascunho. Isso não libera
cálculo ou publicação. Código/versão desconhecidos retornam 404. Nova seleção de
versão inativa retorna 422; uma seleção antiga arquivada pode ser mantida enquanto
outras informações do rascunho são editadas. Não ocorre migração automática para
uma versão mais recente. O catálogo permanece a única fonte dessas definições.

## Idempotência da criação

`Idempotency-Key` é obrigatória, de 1 a 128 caracteres não vazios. Escopo: ator +
método/rota + chave. As entradas normalizadas, textos e aluno formam um hash
SHA-256 canônico, independente da ordem das chaves JSON. Omissão/null equivalentes
na criação produzem o mesmo estado; a semântica diferente de null no PATCH é
preservada pelo merge e controle de revisão.

A tabela `anthropometry_requests` guarda hash, resposta original e validade de 24h.
Um lock advisory transacional por escopo/chave protege também pedidos simultâneos
em processos diferentes. Não há cache somente em memória. Avaliação, medidas e
registro de idempotência são gravados na mesma transação; falhas não deixam chave
reservada ou avaliação parcialmente criada.

Mesmo payload devolve a resposta 201 original, inclusive após edições posteriores
do rascunho. Para obter a revisão atual, faça GET antes de editar. Outro payload
na mesma chave retorna 409 `IDEMPOTENCY_CONFLICT`. O vínculo atual é revalidado antes
de cada replay; transferência do aluno revoga o acesso do profissional antigo.
Arquivamento posterior do protocolo não invalida um replay já existente.

Após expirar, reutilizar a chave permite nova criação e remove somente seu registro
expirado, preservando a avaliação anterior. Limpeza geral de registros expirados
pode ser adicionada operacionalmente. As publicações futuras precisam de sua
própria unicidade persistente, como previsto na BACK-10, além do prazo de 24h.

## Migration necessária

Nova migration: `1793650000000-CreateAnthropometryRequests.ts`, com tabela,
FK para autor, unicidade por escopo/chave, índice de expiração e checks. Não altera
as tabelas existentes de medidas/resultados. As entidades são descobertas pelo
glob do datasource; `synchronize:false` e `migrationsRun:false` continuam iguais.

A migration foi validada com up/down/up no PostgreSQL temporário. **Não foi
aplicada aos bancos da aplicação nesta task**. A criação de rascunhos precisa dela
no destino; o startup não aplica migrations automaticamente.

Aplicação local, após confirmar o arquivo de ambiente e o banco configurado:

```sh
ENV_FILE_PATH=.env.development.local npm run migration:run
```

`down` remove o registro de idempotência, não as avaliações. Isso permite perda de
deduplicação para reenvios antigos se a funcionalidade continuar ativa após rollback;
coordene reversão de código/migration no deploy.

## Validação realizada

Testes HTTP com JWT/guard reais e PostgreSQL 15 descartável, schema aleatório e
cadastros sintéticos, sem carregar `.env`. Cobertura: criação incompleta,
retomada, unidades/precisão, dobras extras, merge/null, mudanças de idade,
conflitos reais de edição concorrente, criações simultâneas com mesma chave,
replay em outra instância de serviço, conflitos/expiração da chave, arquivamento
do catálogo, transferência de responsável, isolamento Admin/Root, bloqueio do aluno,
campos protegidos, integridade de versões consolidadas e rollback de criação/PATCH
com falhas injetadas na gravação de medidas.

```sh
ANTHROPOMETRY_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59544/postgres \
  npm test -- --runInBand --watchman=false
```

A URL acima corresponde ao cluster descartável usado na sessão, que foi encerrado
ao concluir. Para repetir, forneça banco local de teste; testes rejeitam host remoto
e criam/removem somente seu schema. Sem a variável, as integrações de banco são
ignoradas explicitamente. Nenhum dado real foi criado ou alterado durante os testes.

As três respostas de exemplo no OpenAPI foram produzidas pelos serviços reais em
outro schema sintético e validadas contra o schema `AdminDetail`.

Resultado: 180 testes passaram, sem testes ignorados nesta execução; TypeScript
e ESLint dos arquivos alterados passaram.
