> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-01 — Contratos da avaliação antropométrica V2

Status: catálogo, prévia, rascunhos, consulta administrativa, finalização,
reabertura, PDF privado, publicação, histórico administrativo, consultas do aluno,
evolução e comparação implementados (BACK-04/06/07/08/09/10/11/12/13).
Versão do contrato: 1.12.0. Data: 2026-11-02.

## Escopo e referências

Módulo proposto: `src/anthropometry`, na API `jf-app-api`. Consumidores: painel
`jfassessoria` e app `jfapp`. A especificação executável está em
[openapi.json](./openapi.json); este documento registra as regras que não cabem
somente nos schemas. Os exemplos são sintéticos e não validam equações.

Requisitos: documento `V2 - Avaliação Antropométrica.pdf`, páginas 1–5 e 6–16,
fornecido nesta conversa. O arquivo original está em Downloads do solicitante;
não é uma dependência de execução. Nenhum dado de aluno real é incluído aqui.

Convenções verificadas no código em 2026-11-02:

- `src/main.ts`: prefixo `/api/v2`, validação com whitelist,
  `forbidNonWhitelisted` e transformação; CORS permite `Idempotency-Key`.
- `src/utils/user-type.enum.ts`: aluno `User=1`, `Root=2`, profissional `Admin=3`.
- `src/guards/roles.guard.ts`: verifica JWT e atribui `request.user`. Não verifica
  vínculo entre profissional e aluno. O novo módulo precisa fazê-lo.
- `src/entities/customer.entity.ts`: `userId` é o responsável pelo aluno;
  nascimento, gênero, peso e altura atuais não constituem histórico.
- `src/customer-lesson-package/customer-lesson-package.swagger.ts`: OpenAPI manual.
  Não há `@nestjs/swagger` em `package.json`; não adicionar dependência nesta task.

## Limites do contrato original BACK-01

A BACK-01 definiu campos, rotas, estados, exemplos, erros e regras, sem
implementá-los. Este documento e o OpenAPI foram atualizados pelas etapas
seguintes. O status no início e `x-implementation-status` identificam as rotas
implementadas; as demais continuam como contrato alvo. Telas e notificações
não fazem parte desta entrega.

## Identidade e acesso

Todas as rotas exigem Bearer JWT verificado. Ler a identidade de `request.user`
após o guard, nunca de parâmetros enviados pelo app ou de JWT apenas decodificado.

| Perfil | Permissão proposta |
| --- | --- |
| `Admin` | Consultar catálogo e operar avaliações de alunos cujo `customer.userId` corresponde ao profissional autenticado. |
| `Root` | Mesmas operações, sempre exigindo o mesmo vínculo nesta primeira versão. Acesso global é decisão pendente, não privilégio implícito. |
| `User` | Consultar catálogo, própria última avaliação publicada, histórico, detalhes, evolução, comparação e PDF publicado. Sem mutações. |

`evaluatorId` e nome do avaliador são determinados pelo token/cadastro e congelados
na finalização. Não são aceitos como entrada. `customerId` deve existir e estar
vinculado ao profissional na criação, prévia e consultas administrativas.
A avaliação não pode trocar de aluno após criada.

Recurso de terceiro ou não publicado para o aluno retorna 404, sem revelar sua
existência. O DTO do aluno é uma projeção explícita: nunca retornar a entidade
`CustomerEntity` (contém senha, CPF, endereço etc.). Transferência de responsável
passa a controlar o acesso administrativo pelo vínculo atual; autoria histórica
permanece preservada. A auditoria de transferências é uma dependência operacional.

O guard atual pode responder 403 também a token ausente/inválido. O contrato deste
módulo mantém esse comportamento: 403 para identidade inválida ou perfil proibido;
404 para recurso fora do escopo. Alterar o comportamento global para 401 não faz
parte desta task.

## Campos, unidades e ausência de valores

JSON usa camelCase, números JSON finitos (sem vírgula decimal ou strings), IDs
inteiros positivos de banco e enums estáveis em inglês. Na prévia, IDs são
limitados à faixa técnica de `integer` do PostgreSQL (1 a 2147483647). Datas civis usam
`YYYY-MM-DD`, validadas como datas reais sem conversão de fuso; instantes usam
RFC 3339 UTC. Data de avaliação não pode ser futura em `America/Sao_Paulo`.
Nascimento não pode ser posterior à avaliação. Idade em anos completos é derivada
pelo servidor na data da avaliação e nunca é enviada como entrada independente.

| Campo | Unidade / precisão de entrada | Obrigatoriedade |
| --- | --- | --- |
| `customerId` | inteiro positivo | criar e prévia |
| `assessmentDate` | data civil | criar e prévia |
| `birthDate` | data civil, snapshot informado/conferido pelo profissional | finalizar; opcional em rascunho |
| `equationSex` | `male` ou `female`; variável da equação, não identidade de gênero | finalizar |
| `weightKg` | kg, até 2 casas decimais, > 0 | finalizar |
| `heightCm` | cm, até 2 casas decimais, > 0 | finalizar |
| `protocol` | `{code, version}` | finalizar; par completo quando informado |
| `perimetry` | cada medida em cm, até 2 casas, > 0 | cintura e quadril para finalizar |
| `skinfolds` | cada dobra em mm, até 2 casas, > 0 | conforme protocolo/sexo aprovado |
| `notes`, `interpretation`, `conclusion` | texto simples UTF-8, até 5.000 caracteres cada | opcionais |

Campos de perimetria, todos independentes:
`shoulders`, `chest`, `abdomen`, `waist`, `hip`, `neck`, `wrist`,
`rightArmRelaxed`, `leftArmRelaxed`, `rightArmContracted`, `leftArmContracted`,
`rightThigh`, `leftThigh`, `rightCalf`, `leftCalf`.

As nove dobras: `subscapular`, `triceps`, `biceps`, `chest`, `midaxillary`,
`abdominal`, `suprailiac`, `thigh`, `calf`. Dobras extras são preservadas para
histórico, mas não entram automaticamente na soma do protocolo. Punho e dobras
sem lateralidade no documento são valores únicos; o lado/técnica de coleta precisa
ser definido na BACK-02, sem inventar uma dupla medida.

Na persistência, peso/altura/medidas têm limite técnico de 9999999999.99
(`numeric(12,2)`), sem introduzir faixas clínicas. A BACK-07 valida esse limite
antes de gravar; precisão inválida não é arredondada silenciosamente.

Chave omitida na criação significa ausência; a resposta usa `null` para medidas
não preenchidas. Zero não significa ausência e é inválido como medida corporal.
Não completar nascimento, sexo, peso e altura silenciosamente a partir do cadastro:
o formulário pode sugerir dados atuais, mas deve enviar os valores conferidos.
O snapshot histórico não altera o cadastro do aluno.

PATCH faz merge por campo, inclusive em `perimetry` e `skinfolds`: chave omitida
preserva; `null` limpa campo opcional de rascunho. Objetos de medidas inteiros não
aceitam `null`; enviar cada campo para limpar. `protocol:null` limpa a seleção;
quando presente, o objeto substitui o par completo. Trocar protocolo não apaga
dobras extras. `customerId`, autoria, resultados, estados e versões são somente
leitura. Campos desconhecidos são erro 400. Limites clínicos plausíveis adicionais
ficam para BACK-02; não inventar limites com aparência científica.

Resultados: `bmi` (kg/m²), `waistHipRatio` e `waistHeightRatio` (razão),
`skinfoldSumMm` (mm), `bodyDensity` (g/cm³), `bodyFatPercentage` (%),
`fatMassKg` e `fatFreeMassKg` (kg). JSON não exige zeros à direita. Arredondar
somente na saída: densidade em 5 casas, razões em 3, demais em 2; resultados
intermediários conservam a precisão do motor. Não truncar valores fora do domínio:
sinalizar erro. Cada resultado traz `value`, `unit`, `status`, `reason` e
`methodVersion`; `value:null` nunca vira zero.

## Catálogo e validação científica

Códigos estáveis: `jackson-pollock-3`, `jackson-pollock-7`, `guedes-1985`,
`petroski-1995`. A quantidade nominal de dobras é 3, 7, 3 e 4 respectivamente.
A versão de catálogo/equação é uma string opaca e imutável, não uma data inferida.
A BACK-04 inicia com `pending-v1`, sem aprovações. `active` controla a listagem
padrão, e não libera cálculo. O parâmetro `includeInactive` aceita apenas `true`
ou `false` literais. Aprovação posterior exige nova versão, preservando a pendente.
Alterar coeficientes, população, conversão de densidade ou técnica exige versão nova.

O catálogo retorna `validationStatus` (`pending` ou `approved`), referências,
`methodVersion`, versão de conversão de densidade, critérios de sexo/idade e lista
exata de dobras obrigatórias por variante. `requiredSkinfolds`, `requiresAge` e
limites de idade são `null` enquanto não validados (não `[]`, `false` ou zero).
As duas variantes `male` e `female` devem ser explicitadas. `validationMessage`
explica pendências; `requiredInputs` informa entradas da equação/aplicabilidade
quando aprovadas (caso contrário, `null`). As nove dobras disponíveis e suas
unidades permitem registrar medidas adicionais; não tornam essas medidas
obrigatórias nem participantes de um cálculo pendente. `usable` só é verdadeiro
quando a variante está aprovada e possui metadados completos. Como o catálogo
não recebe dados do aluno, a aplicabilidade individual é verificada na prévia e
na finalização, nunca presumida a partir de `usable`.
Versões antigas continuam consultáveis com `includeInactive=true`; não mudar uma
avaliação automaticamente para a versão mais recente.

BACK-02 precisa validar fontes primárias, coeficientes, faixas de aplicação por
sexo/idade, técnica/lado, conversão densidade→gordura, exemplos de referência e
aprovação profissional registrada. BACK-01 não preenche esses elementos com
valores presumidos. Classificações clínicas retornam `null` até critérios próprios
aprovados, mesmo se o valor numérico estiver disponível.

## Estados, revisões e concorrência

Uma avaliação lógica tem `id`; cada revisão tem `version` inteira crescente.
`revision` é contador de concorrência dentro da versão, incrementado a cada
mutação confirmada. São conceitos diferentes.

| Origem | Operação | Destino e condições |
| --- | --- | --- |
| inexistente | criar | `draft`, `version=1`, `revision=1`; aluno e data são suficientes |
| `draft` | editar | mantém versão, incrementa revisão e invalida prévias anteriores |
| `draft` | finalizar | `finalized`; recalcula tudo no servidor e congela snapshot, resultados, critérios, versões e autoria |
| `finalized` | publicar | `published`; todos os cálculos obrigatórios válidos e PDF `ready` da mesma versão |
| `finalized` ou `published` | reabrir | cria nova versão `draft`, preservando integralmente a versão anterior |
| `published` | publicar a mesma versão de novo | mantém publicação original e não duplica evento |

Finalizar exige os dados básicos da tabela, cintura/quadril para os três índices
padrão e as dobras exigidas pela variante aprovada. As demais medidas/textos são
opcionais. Sem aprovação científica da variante, finalização/publicação são
bloqueadas. Finalizar não publica e não depende do PDF estar pronto; gera a base
imutável para BACK-09. As rotas de finalização/reabertura estão implementadas
na BACK-08, mantendo o bloqueio científico da BACK-02. Finalização usa somente
dados salvos, não os resultados do corpo da requisição. Reabertura não recalcula
a fonte nem consulta fórmulas atuais: cria rascunho com medidas/parecer copiados,
sem resultados, snapshot científico ou documento, preservando a versão origem. PDF pendente/falho bloqueia somente publicação.

Não editar versão consolidada. Reabertura exige motivo de 1–1.000 caracteres e
copia dados para nova versão, sem copiar PDF/resultados como válidos. No máximo um
rascunho ativo por avaliação lógica. A versão publicada anterior continua visível
ao aluno durante revisão. Quando a nova versão é publicada, passa a ser a versão
visível dessa avaliação. Versões anteriores permanecem no histórico administrativo
(sem duplicar pontos em gráficos). Não existe despublicação/exclusão nesta versão.

Cada PATCH/ação envia `expectedRevision`; revisão divergente retorna 409 sem
aplicar parcialmente. Reabertura também confere a revisão da versão origem e
existência de rascunho. Finalização/publicação e atribuição de versões precisam ser
atômicas, com revalidação no commit. Edição concorrente não pode publicar snapshot
antigo nem ligar PDF a outra versão.

POST de criação/finalização/reabertura/publicação/reprocessamento de PDF exige
`Idempotency-Key` (1–128 caracteres). Escopo: ator + método + rota + chave. Mesmo
payload devolve a resposta original sem repetir efeitos, antes de rejeitar revisão
já consumida; payload diferente na mesma chave retorna 409. Proposta de retenção
mínima de 24h. Criação, finalização, reabertura e publicação implementam essa retenção na tabela
`anthropometry_requests`, com lock transacional e resposta original persistida.
O hash usa entradas normalizadas e chaves ordenadas; valores ausentes/null
equivalentes na criação produzem o mesmo estado. Vínculo é sempre revalidado
antes de devolver um replay. Seleção inativa posterior não invalida o replay.
A limpeza é feita por chave expirada reutilizada; manutenção geral pode ser
adicionada operacionalmente, sem apagar o histórico das avaliações. Idempotência da publicação por
avaliação+versão também é persistente, mesmo após expiração da chave.

## Rotas propostas

Todas abaixo são relativas a `/api/v2/anthropometry`. IDs de avaliação e versões
são validados como inteiros positivos. Rotas literais (`me`, `preview`, `protocols`)
devem ser registradas antes de parâmetros genéricos no controller.

| Método e rota | Perfil | Resultado |
| --- | --- | --- |
| GET `/protocols?includeInactive=false` | todos | catálogo e critérios de preenchimento |
| POST `/preview` | profissional | cálculo parcial e validações, HTTP 200; nunca persiste |
| POST `/assessments` | profissional | cria rascunho, HTTP 201 |
| GET `/customers/{customerId}/assessments` | profissional | lista revisões com filtros/paginação |
| GET `/assessments/{id}/versions/{version}` | profissional | snapshot administrativo completo |
| PATCH `/assessments/{id}/versions/{version}` | profissional | edita somente rascunho, HTTP 200 |
| POST `/assessments/{id}/versions/{version}/finalize` | profissional | consolida, HTTP 200 |
| POST `/assessments/{id}/versions/{version}/reopen` | profissional | nova versão de rascunho, HTTP 201 |
| POST `/assessments/{id}/versions/{version}/publish` | profissional | libera snapshot ao aluno, HTTP 200 |
| GET `/assessments/{id}/versions/{version}/pdf` | profissional / aluno autorizado | status e caminho de download autenticado (BACK-09) |
| GET `/assessments/{id}/versions/{version}/pdf/file` | profissional / aluno autorizado | stream PDF privado (BACK-09) |
| POST `/assessments/{id}/versions/{version}/pdf/retry` | profissional | cria/retoma geração na invocação, HTTP 202 |
| GET `/customers/{customerId}/evolution` | profissional | séries consolidadas; sem rascunhos |
| POST `/customers/{customerId}/comparison` | profissional | compara 2–10 snapshots autorizados |
| GET `/me/latest` | aluno | última publicada ou `null`, HTTP 200 |
| GET `/me/assessments` | aluno | histórico publicado paginado |
| GET `/me/assessments/{id}` | aluno | versão publicada atualmente visível |
| GET `/me/assessments/{id}/pdf` | aluno | status e caminho do PDF da versão publicada visível |
| GET `/me/assessments/{id}/pdf/file` | aluno | stream autenticado privado da publicação própria visível |
| GET `/me/evolution` | aluno | séries somente de publicações visíveis |
| POST `/me/comparison` | aluno | compara 2–10 versões publicadas visíveis |

GET de detalhes retorna envelope `{assessment: ...}`; lista retorna
`{items, pagination:{page,pageSize,total,totalPages}}`; catálogo `{items:[...], availableSkinfolds, measurementUnits, allowsAdditionalSkinfolds}`.
`me/latest` mantém envelope `{assessment:null}` se não houver publicação.
Prévia e comparação são consultas apesar do POST; sem efeitos colaterais.
A prévia implementada retorna também `protocol:{code,version}` ou `null`, somente
para a seleção informada, com `Cache-Control:no-store`. Não inclui o snapshot
científico interno do motor nem dados do cadastro do aluno.

Filtros de histórico: `from`, `to` inclusivos pela `assessmentDate`, `page` padrão1,
`pageSize` padrão20, máximo100; admin também aceita `status`, `protocol` (código)
e `protocolVersion` opcional, que exige `protocol`. Page é limitada a 2147483647
nas consultas administrativa e do aluno; parâmetros vazios/repetidos/desconhecidos são rejeitados. Intervalo invertido
é 400. Ordem fixa: data desc, id desc, versão desc. Lista administrativa inclui
revisões; cada item informa se é a versão publicada visível. Histórico do aluno
tem no máximo uma versão por avaliação lógica. Última publicada é maior data de
avaliação, desempate por id; publicar retroativamente não a torna mais recente.

## Prévia e respostas incompletas

Prévia aceita os mesmos dados de criação, requerendo somente aluno e data;
valida acesso e campos presentes. Não atribui ID, não grava rascunho, não agenda
PDF e não notifica. Resultados independentes podem estar prontos enquanto o
protocolo está pendente. HTTP 200 inclui `canFinalize`, `results`, `issues` e
`missingFields`; nunca apresentar prévia como resultado final.

Estados de resultado: `ready`, `missing-input`, `pending-validation`,
`not-applicable` ou `invalid`. Ausência incompleta em prévia é 200 com
`missingFields`; valor fornecido inválido é 400. Rascunho pode salvar dados
incompletos, mas não medidas negativas/zero nem datas inválidas.

```json
{
  "customerId": 101,
  "assessmentDate": "2026-10-15",
  "birthDate": "1990-06-10",
  "equationSex": "male",
  "weightKg": 80,
  "heightCm": 180,
  "perimetry": {"waist": 80, "hip": 100},
  "skinfolds": {"triceps": 10},
  "notes": "Exemplo sintético para revisão do contrato."
}
```

Exemplo de PATCH (exige versão `draft`):

```json
{
  "expectedRevision": 1,
  "perimetry": {"waist": 79.5, "neck": null},
  "conclusion": "Acompanhar as medidas na próxima avaliação."
}
```

Prévia com protocolo ainda não selecionado informa
`canFinalize:false`, `missingFields:["protocol"]`; resultados dependentes do
protocolo têm `value:null`, `status:"missing-input"`, e uma razão legível. Se um
protocolo existente for selecionado, mas não aprovado, o estado é
`pending-validation`, e a issue tem código `PROTOCOL_NOT_VALIDATED`.

## Snapshot e projeções

`AssessmentAdmin` inclui `id`, `version`, `revision`, `status`, `isVisibleToStudent`,
`customer` (somente id/nome do snapshot), `evaluator` (id/nome), `data`, `ageYears`,
`results`, `scientificSnapshot`, `notes/interpretation/conclusion` em `data`,
`reopenReason`, datas de criação/atualização/finalização/publicação e estado do PDF.
O snapshot científico inclui `appliedRules`, cópia dos critérios, faixa etária,
dobras/entradas obrigatórias e versões dos métodos efetivamente usados; não apenas
uma referência mutável ao catálogo. A BACK-05 calcula índices independentes e
prepara o motor; fórmulas de densidade/conversão seguem pendentes da BACK-02.
Em rascunho, `results` e `scientificSnapshot` são `null`; a tela usa `/preview`.

`AssessmentStudent` omite revisão técnica, motivo de reabertura e auditoria.
Retorna identificação mínima, versão, status sempre `published`, data, medidas,
resultados, protocolo/versões/referências, nome do avaliador e os três textos.
Decisão proposta: os três textos são parte do relatório e visíveis ao aluno;
notas administrativas privadas exigiriam campo separado e não estão neste escopo.
Lista usa resumo (identidade, data, protocolo, resultados, status/PDF) sem textos
longos; detalhes usam projeção completa. Nenhuma resposta expõe storageKey.

## PDF e publicação

Documento sempre vinculado a `assessmentId+version+templateVersion` e snapshot
consolidado. Estados: `not-requested`, `pending`, `ready`, `failed`.
BACK-09 mantém a finalização com `pdf.status=not-requested`. A geração é solicitada
por POST `pdf/retry`, aguardada dentro da invocação, separada da publicação.
HTTP 202 devolve o resumo aceito; GET `pdf` informa o estado mais recente.
Consulta retorna `documentId`, `templateVersion`, `generatedAt`, `errorCode`,
`downloadPath`, `downloadUrl` e `expiresAt`. Usa-se **stream autenticado**:
`downloadPath` só é preenchido quando ready; os dois últimos campos são null.
O cliente envia Bearer ao GET `pdf/file`, sem URL pública ou token na query.
Aluno só acessa a própria versão published e visível; profissional exige vínculo
atual. Cache-Control: no-store (arquivo: private, no-store).

`pdf/retry` requer versão finalizada/publicada; se já `pending`, devolve o job
existente. Se `ready`, não sobrescreve o documento existente: reprocessamento de
arquivo pronto fica fora desta versão. Publicações preservam o documento que as
fundamenta. Erros externos não expõem credenciais, bucket ou stack ao aluno.

Publicar exige cálculos válidos/aprovados e PDF pronto da versão solicitada.
Retorno só após commit. Falha de entrega de push nunca desfaz publicação. A BACK-15 agora persiste
notificação/evento na transação e tenta o transporte depois do commit.

## Evolução e comparação

`metric` usa caminhos estáveis: `weightKg`, `heightCm`, `bmi`, `waistHipRatio`,
`waistHeightRatio`, `bodyDensity`, `bodyFatPercentage`, `fatMassKg`, `fatFreeMassKg`,
`skinfoldSumMm`, `perimetry.<campo>` ou `skinfolds.<campo>`.
Evolução aceita um indicador por chamada, `from/to`, `page` e `pageSize` (mesmos
padrões/limites). Ordenação ascendente por data e id; paginação do conjunto de
pontos ocorre antes do agrupamento em séries, metadados contam todos os pontos.
Cada ponto inclui id, versão, data, valor e método. `null` não vira zero nem se
interpola. Sem dados retorna `series:[]` e total0.

Admin usa última versão consolidada por avaliação lógica (`finalized` ou
`published`); app usa somente versão publicada visível. Rascunho não substitui um
ponto consolidado. Séries de gordura, densidade, soma de dobras e massas derivadas
são separadas por protocolo+versão+versão do motor/conversão. Medidas diretas e
índices padrão são agrupados por unidade+versão de método. Nunca ligar curvas
cientificamente incompatíveis. O identificador `seriesKey` é opaco e estável.

Comparação envia `assessments:[{id,version},...]` (2–10 pares únicos) e `metric`.
Ordena pelo mesmo critério ascendente; retorna valores de todos os selecionados
e diferenças do primeiro para cada subsequente. O app só pode selecionar a versão
publicada visível; admin pode escolher versões consolidadas históricas, mas não
duas versões da mesma avaliação na mesma comparação. Incompatibilidade de método
não impede visualizar valores lado a lado: `comparable:false`, diferenças `null`
e motivo. Referência nula ou zero torna diferença relativa `null`.

Diferença absoluta = atual − referência; diferença relativa =
(atual − referência)/referência ×100 quando aplicável. Para percentual de gordura,
a absoluta é em `percentage-points` e a relativa em `%`: 15,2% → 11,3% significa
−3,9 pontos percentuais e aproximadamente −25,66% de variação relativa. Esta
aritmética é um exemplo de apresentação, não valida um cálculo antropométrico.

## Erros

Envelope proposto para o módulo, sem alterar os outros controllers:

```json
{
  "statusCode": 409,
  "code": "REVISION_CONFLICT",
  "message": "A avaliação foi alterada. Atualize a página.",
  "errors": [],
  "requestId": "identificador-de-correlacao"
}
```

`message` é curta, em português, adequada ao toast. `errors` contém
`{field,code,message}` com caminho como `skinfolds.triceps` ou `protocol.version`;
sem erro de campo usa `[]`. `requestId` é string de correlação sem dados pessoais.
O módulo deve normalizar erros do ValidationPipe/guard para esse envelope nas
próprias rotas (interceptor/filtro/mapeamento na implementação), sem alegar que o
Nest já o faz. Não incluir corpo com medidas em logs de erro.

| HTTP | Código | Mensagem / condição |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Confira os campos informados. Valores malformados, extras, intervalos inválidos. |
| 403 | `ACCESS_DENIED` | Acesso não autorizado. Token inválido/ausente ou perfil proibido, conforme guard atual. |
| 404 | `NOT_FOUND` | Avaliação não encontrada. Também recurso fora do vínculo/não publicado. |
| 409 | `REVISION_CONFLICT` | A avaliação foi alterada. Atualize a página. |
| 409 | `INVALID_STATE` | Esta ação não está disponível para a avaliação. |
| 409 | `DRAFT_ALREADY_EXISTS` | Já existe uma edição em andamento. |
| 409 | `IDEMPOTENCY_CONFLICT` | A solicitação já foi usada com outros dados. |
| 409 | `PDF_NOT_READY` | Aguarde a geração do PDF. |
| 422 | `INCOMPLETE_ASSESSMENT` | Preencha os campos obrigatórios. Só ao finalizar. |
| 422 | `PROTOCOL_NOT_VALIDATED` | O protocolo ainda não está liberado. |
| 422 | `PROTOCOL_NOT_APPLICABLE` | O protocolo não se aplica aos dados informados. |
| 422 | `CALCULATION_INVALID` | Revise as medidas da avaliação. |
| 503 | `PDF_UNAVAILABLE` | PDF indisponível. Tente novamente. Falha na emissão de acesso ao storage. |

Não há retorno 422 por mera incompletude de prévia/rascunho. Status de tarefa PDF
`failed` é consultável em HTTP 200; indisponibilidade para consultar/assinar o
arquivo é 503. Documento não solicitado ainda tem resposta de status, não 404.

## Decisões propostas e pendências

Decisões técnicas desta proposta: cm/kg/mm; tipos explícitos e ausência null;
Root sem bypass; cintura/quadril obrigatórios na finalização; textos visíveis ao
aluno; uma publicação visível por avaliação lógica; revisão publicada anterior
mantida durante edição; limite10 na comparação; nenhuma exclusão/despublicação;
URLs assinadas por 5 minutos e retenção de idempotência por 24 horas. Podem ser revisadas antes de
implementar sem serem confundidas com requisitos literais do PDF.

Pendências bloqueantes para motor/finalização/publicação: validação profissional
na BACK-02 e catálogo versionado na BACK-04, incluindo técnicas de coleta,
variantes por sexo/idade, referências, coeficientes, conversão e classificações.
Se não aprovados, ainda é possível implementar contratos, persistência e rascunhos,
mas não liberar cálculos de gordura nem finalizar/publicar essas avaliações.

Pendências de implementação: schema/migrations BACK-03, autorização de vínculo e
concorrência nas BACK-07/08, escolha de armazenamento privado e mecanismo de job
com os limites do deploy na BACK-09, estratégia persistente de idempotência,
projeção administrativa e paginação da BACK-11 implementadas; app/evolução
permanecem para BACK-12/13. Aprovação científica
não é atribuída automaticamente ao autor desta especificação.

## Verificação e critérios de aceite da BACK-01

- Contrato contém catálogo, prévia, rascunho, finalização, reabertura, publicação,
  PDF, histórico administrativo/app, última publicada, evolução e comparação.
- Campos, unidades, precisão, null/omissão, autoria, estados e erros definidos.
- Quatro protocolos identificados sem coeficientes/limites científicos inventados.
- Exemplos sintéticos de criação/PATCH e prévia constam no documento/OpenAPI.
- OpenAPI deve passar parse JSON, resolução de `$ref`, unicidade de operationId e
  consistência de parâmetros de caminho antes da entrega; isso não equivale a
  endpoints implementados nem a testes de integração da BACK-14.
- As decisões propostas ficam disponíveis para revisão. O aceite científico é
  dependência posterior explícita; não está concluído nesta task.

## Implementação BACK-09

Detalhes operacionais, migration, recuperação de claims, limites, armazenamento e
validação visual em [pdf.md](pdf.md). OpenAPI 1.6.0 adiciona o stream autenticado
e `downloadPath`, preservando os campos de URL temporária como null. Acesso por
aluno está implementado no endpoint versionado somente para publicação visível;
publicação foi implementada na BACK-10 e as rotas `/me` continuam para BACK-12.

## Implementação BACK-10

POST `/assessments/{id}/versions/{version}/publish` implementado, HTTP 200,
`expectedRevision`, Bearer e Idempotency-Key obrigatórios. Operação transacional
revalida vínculo atual, aprovação exata (inclusive catálogo arquivado), snapshot
completo e PDF privado pronto/íntegro com a mesma fonte. Não recalcula ou gera outro PDF. Notificação de publicação foi adicionada
na BACK-15, conforme seção própria. Troca visibilidade por avaliação lógica e mantém dados,
resultados, arquivos e publishedAt anteriores. Falha faz rollback completo.

Replay da mesma chave retorna o resultado original antes da revisão consumida;
GET da versão informa o estado atual. Publicar versão já published é no-op mesmo
com nova chave/revisão antiga, sem torná-la visível novamente caso substituída.
Uma versão finalized mais antiga não substitui versão mais recente publicada
(409 NEWER_VERSION_PUBLISHED). Chave de operação que falhou pode ser retentada.
Detalhes e validação em [publication.md](publication.md). Sem nova migration.

## Implementação BACK-11

GET `/customers/{customerId}/assessments` implementado com listagem de todas as
versões, filtros e paginação do contrato. Verifica vínculo atual, inclusive Root;
não atende o papel User. Retorna resumos de resultados e metadados do PDF apenas
para a página, sem carregar medidas/textos/snapshot científico/bytes privados.
Mantém GET `/assessments/{id}/versions/{version}` (BACK-07) como detalhamento
completo administrativo, também autorizado por vínculo. Histórico preserva
nomes/dados salvos e não recalcula nem consulta aprovação vigente para leitura.

Sem nova migration. Detalhes operacionais, exemplos e validação em
[admin-history.md](admin-history.md). OpenAPI 1.8.0; leitura do aluno fica na BACK-12.

## Implementação BACK-12

GET `/me/latest`, `/me/assessments`, `/me/assessments/{id}`,
`/me/assessments/{id}/pdf` e `/me/assessments/{id}/pdf/file` implementados.
Apenas User, aluno do JWT verificado, sem customerId ou seletor de versão por query.
Todos os dados exigem status published + isVisibleToStudent e propriedade do aluno.
Histórico não duplica revisões; última usa data da avaliação com desempate por ID.
Latest retorna o mesmo DTO completo AssessmentStudent do detalhe, ou null.
Projeções omitem revisão técnica/motivo/auditoria; incluem medidas, resultados,
unidades, textos profissionais e metadados científicos, sem dados pessoais extras.

Download usa autorização em cada chamada e resolve a versão visível sob os mesmos
locks da BACK-09/10. Nunca aceita trocar o aluno/versão por query nem retorna URL
pública. Sem nova migration. Documentação e validação em
[student-access.md](student-access.md). Evolução/comparação permanecem BACK-13.

## Implementação BACK-13

GET `/customers/{customerId}/evolution`, POST `/customers/{customerId}/comparison`,
GET `/me/evolution` e POST `/me/comparison` implementados. Período/indicador/paginação
seguem o contrato; a versão consolidada administrativa é escolhida antes do período.
Seleção do aluno exige propriedade + publicação visível para cada referência.
Comparação não aceita duas versões de uma mesma avaliação lógica, nem resultados
fornecidos pelo cliente. Qualquer referência fora do escopo devolve404 integral.

As diferenças preservam a precisão decimal armazenada (escala15 interna), com
arredondamento apenas na apresentação; base zero não gera divisão. Critérios e
sexo da equação também separam séries científicas de forma conservadora, além
de protocolo/densidade/conversão/motor. Metadados desconhecidos isolam o ponto.
Sem aprovação nova, recálculo, gráfico como fonte, notificação ou nova migration.
Detalhes em [evolution.md](evolution.md). OpenAPI 1.10.0.

## Integração BACK-14

OpenAPI 1.11.0 verificado contra rotas/status/papéis reais por reflexão dos
controllers e contra exemplos/respostas HTTP com AJV (nullable OpenAPI3).
Campos anuláveis de rascunhos/última publicação foram corrigidos no schema,
incluindo enum equationSex=null. Isso não muda os payloads reais da API.
Erros de domínio/validação usam Error; falhas inesperadas de escrita retornam
UnexpectedError padrão Nest500, sem SQL/stack, com rollback transacional testado.

Fluxo completo executado em PostgreSQL descartável para fixtures sintéticas dos
dois sexos. O executor real do TypeORM aplicou, reverteu e reaplicou as três
migrations da antropometria, incluindo a tabela de controle de migrations.
Requisitos e limites científicos/deploy em [integration.md](integration.md).
Comandos de teste falham se a URL do banco descartável não for informada.

## Implementação BACK-15

Notificação V2 do tipo anthropometric-assessment e variante
anthropometric-assessment-published, exclusivamente recipient_id do aluno.
Registro e evento são atômicos com a publicação; push só depois do commit.
Deduplicação por avaliação/versão/evento permanece mesmo após expirar a chave
HTTP, marcar como lida ou excluir o item da caixa. Tipo reservado: APIs genéricas
não criam nem retargetam essas notificações.

Falha segura antes do transporte pode ser retomada por replay de publish, no mesmo
evento/item, até3 tentativas. Após cruzar a fronteira de envio, falha/timeout é
uncertain e não é reenviado automaticamente. Push local permanece bloqueado;
nenhum dado clínico/URL de PDF integra o payload. App ainda não tem tela de abertura
da avaliação: navigation/link são null, ação é marcar como lida e o recurso
autenticado é declarado em openingContract pending-app-support.

Nova migration1793657200000, posterior a BACK-03/07/09 e notificações V2 legadas.
Detalhes, recuperação, limites e integração em [notifications.md](notifications.md).
