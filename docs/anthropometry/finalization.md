> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-08 — Finalização, reabertura e versões

Implementados, relativos a `/api/v2/anthropometry`:

| Método/rota | Entrada | Resultado |
| --- | --- | --- |
| POST `/assessments/{id}/versions/{version}/finalize` | `expectedRevision` | 200, versão finalizada |
| POST `/assessments/{id}/versions/{version}/reopen` | `expectedRevision`, `reason` | 201, nova versão em rascunho |

Ambos exigem Bearer JWT de Admin/Root, vínculo atual do profissional com o aluno e
`Idempotency-Key` de 1–128 caracteres. Root segue a mesma regra de vínculo.
Respostas administrativas usam `{assessment: ...}` e `Cache-Control:no-store`.
Contrato: [OpenAPI 1.5.0](./openapi.json). Não foi necessária nova migration;
as migrations das BACK-03 e BACK-07 precisam estar aplicadas no banco de destino.
Nenhuma migration ou dado foi alterado nos bancos da aplicação nesta task.

## Finalizar

```http
POST /api/v2/anthropometry/assessments/1/versions/1/finalize
Authorization: Bearer <token-do-profissional>
Idempotency-Key: <chave-da-finalizacao>
Content-Type: application/json
```

```json
{"expectedRevision": 1}
```

Somente rascunho pode ser finalizado. Não se aceitam medidas, idade, percentuais,
resultados, estado, autoria ou snapshot no corpo da ação: esses campos são rejeitados.

A operação bloqueia o vínculo e a versão, verifica revisão e recalcula no servidor
a partir das **medidas salvas**, usando exatamente o motor da prévia. Não usa
peso, nascimento ou altura atuais do perfil como substituição de dados históricos.
Também não promove resultados temporários de rascunho a resultados definitivos.

Exige dados básicos completos, cintura/quadril, protocolo/variante aprovados,
entradas exigidas, aplicabilidade, implementação exata dos métodos e resultados
válidos. Os resultados brutos são gravados antes da transição, enquanto a versão
ainda está em rascunho; resultados, snapshot científico, idade, parecer, autoria,
data de finalização e incremento de revisão são confirmados na mesma transação.
Qualquer falha desfaz todo o processo, inclusive o registro da solicitação.

Snapshot inclui protocolo/versão, sexo da equação, métodos, conversão, versão do
motor, referências, versão dos critérios e cópia de `appliedRules`. Dados e textos
permanecem os da versão salva; o avaliador é o profissional autenticado com nome
capturado do cadastro. A versão passa a `finalized`, revisão anterior+1.

Não muda `publishedAt` ou visibilidade do aluno, não cria documento/PDF, não gera
notificação e não publica a avaliação. O PDF permanece `not-requested` até a
BACK-09. Publicação é tarefa separada, BACK-10.

### Estado científico atual

**Os oito protocolos/sexos reais continuam pendentes na BACK-02.** Para dados
completos de `pending-v1`, a ação retorna 422 `PROTOCOL_NOT_VALIDATED`. Para dados
incompletos, retorna 422 `INCOMPLETE_ASSESSMENT` com campos faltantes. Não há
bypass por perfil Root, header, resultado enviado pelo cliente ou chave repetida.

A infraestrutura está implementada; ela não aprova nem inventa equações. Fluxos
positivos foram testados com métodos/aceites explicitamente artificiais, injetados
apenas em testes ou schemas temporários, nunca no módulo de produção.

## Reabrir

```http
POST /api/v2/anthropometry/assessments/1/versions/1/reopen
Authorization: Bearer <token-do-profissional>
Idempotency-Key: <chave-da-reabertura>
Content-Type: application/json
```

```json
{
  "expectedRevision": 2,
  "reason": "Revisão de medidas solicitada pelo profissional."
}
```

Origem precisa estar `finalized` ou `published`. Motivo é obrigatório, não pode
conter só espaços e tem até 1.000 caracteres. A nova versão:

- Tem o mesmo ID público da avaliação lógica, `version=max(version)+1`, `revision:1`
  e estado `draft`.
- Registra `sourceVersionId` interno e o motivo imutável da revisão.
- Copia dados básicos, medidas individuais, protocolo/versão e parecer da origem.
- Usa o profissional autenticado como avaliador do novo rascunho.
- Não copia resultados, snapshot científico consolidado, PDF ou datas de
  finalização/publicação; esses campos ficam limpos.
- Começa invisível ao aluno. A versão publicada anterior continua visível, com os
  mesmos resultados, autoria, data de publicação, snapshot e PDF.

A fonte nunca é sobrescrita ou tem sua revisão incrementada pela reabertura.
Reabrir não recalcula nem consulta o catálogo atual: a versão antiga do protocolo
é preservada. Mudanças futuras no catálogo/perfil não reescrevem o histórico.
A nova versão será novamente validada pelo motor quando for finalizada.

Só existe um rascunho ativo por avaliação lógica. Segunda reabertura independente
retorna 409 `DRAFT_ALREADY_EXISTS`. A numeração segue o máximo histórico mesmo se
o profissional escolher uma versão antiga como origem; nunca usa apenas origem+1.
Locks transacionais e índice único protegem contra pedidos simultâneos.
Falha ao copiar uma medida desfaz o novo rascunho, mantendo a origem intacta.

## Repetição, revisão e acesso

Criação de rascunho, finalização e reabertura usam o mesmo helper de idempotência
persistente da BACK-07, com lock advisory e tabela `anthropometry_requests`.
Escopo da ação inclui ator, método, avaliação, versão e operação. Uma chave pode
ser usada em operações distintas, pois cada escopo é independente.

O vínculo atual é conferido **antes de cada replay**. Mesmo payload dentro de 24h
devolve a resposta original, antes de conferir estado/revisão já consumidos.
Payload diferente na mesma chave retorna 409 `IDEMPOTENCY_CONFLICT`. Falhas não
reservam a chave: corrigir a causa permite repetir a tentativa.

A resposta idempotente pode refletir um estado anterior a mudanças posteriores
(como PDF gerado, publicação ou edição do rascunho novo). Use GET da versão para
obter seu estado atual antes de uma nova ação. Após expirar a chave, não existe
replay: as regras de estado/revisão voltam a ser avaliadas. Reenvio tardio não
refinaliza a mesma versão consolidada, nem cria outro rascunho se já houver um.

Sem idempotência existente, revisão divergente retorna 409 `REVISION_CONFLICT`.
Finalizar versão consolidada ou reabrir rascunho retorna 409 `INVALID_STATE`
quando a revisão informada é a atual. Campos desconhecidos ou tipos inválidos
retornam 400. Recurso inexistente/fora do vínculo retorna 404 sem revelar sua
existência; aluno como chamador/identidade inválida retorna 403.

## Precisão e histórico

Não há arredondamento intermediário no motor. Resultados são persistidos com
15 casas decimais (`numeric(30,15)`); a resposta usa o arredondamento de apresentação
da BACK-01. O resultado mostrado não é reutilizado como entrada para calcular
massas ou valores futuros. Cálculos fora do domínio ou da capacidade de
armazenamento retornam422, com campo específico. Valor não nulo que viraria zero
na coluna decimal também é rejeitado; zero matematicamente legítimo continua
permitido para percentuais/massas, sem inferir classificação clínica.

As restrições da BACK-03 preservam dados, medidas, resultados e documentos de
versões consolidadas. PATCH de rascunhos continua bloqueado para essas versões.
A consulta administrativa lê o snapshot e os resultados persistidos, sem executar
novamente o motor ou atualizar dados de perfil.

## Verificação realizada

17 testes novos com HTTP/JWT/guard reais e PostgreSQL 15 descartável, cobrindo:
finalização com método fictício, bloqueio das oito variantes reais pendentes,
dados incompletos, idade fora da aplicação, método ausente, troca de perfil,
replay concorrente, edição versus finalização, preservação de publicação/PDF,
reabertura após mudanças de catálogo, numeração a partir do máximo histórico,
vínculo de Admin/Root, payload protegido e falhas injetadas em resultados,
transição de estado e cópia de medidas. Foram testados também os limites de
precisão, sem clamp ou transformação de valor não nulo em zero.

```sh
ANTHROPOMETRY_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:59545/postgres \
  npm test -- --runInBand --watchman=false
```

A URL corresponde ao cluster temporário da sessão, encerrado ao concluir. Para
repetir, use PostgreSQL local de teste. Schemas aleatórios, usuários e medidas
são sintéticos. Os testes não carregam `.env` nem usam bancos da aplicação.
Os estados publicados/PDFs prontos são seeds restritos aos testes para verificar
preservação; não representam implementação antecipada de publicação/PDF.

Os exemplos positivos de resposta no OpenAPI usam uma variante chamada
`synthetic-finalization-example`, que não existe no catálogo de produção. Foram
gerados pelos serviços reais em schema temporário e validados contra `AdminDetail`.
Não usar esse exemplo como referência científica ou versão selecionável pelo aluno.

Resultado desta entrega: 197 testes passaram, incluindo 17 novos da BACK-08,
sem testes ignorados nessa execução. TypeScript, ESLint dos arquivos alterados
e conferência das respostas contra o OpenAPI passaram.
