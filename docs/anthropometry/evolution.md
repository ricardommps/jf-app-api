> Atualização de 09/12/2026: consultas em lote, filtro last e massa corporal no histórico estão documentados em [mobile-integration.md](mobile-integration.md).

> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-13 - Evolução e comparação

Rotas implementadas (todas Cache-Control: no-store):

- GET `/api/v2/anthropometry/customers/:customerId/evolution` - Admin/Root.
- POST `/api/v2/anthropometry/customers/:customerId/comparison` - Admin/Root.
- GET `/api/v2/anthropometry/me/evolution` - User identificado pelo JWT.
- POST `/api/v2/anthropometry/me/comparison` - User identificado pelo JWT.

Nenhum recálculo científico, consulta ao catálogo vigente, alteração de perfil,
geração de PDF, evento externo ou notificação. Sem nova migration. Protocolos
reais continuam pendentes de aprovação; fixtures de testes são sintéticas.

## Indicadores e seleção

metric obrigatório: weightKg, heightCm, oito chaves de resultado (bmi,
waistHipRatio, waistHeightRatio, skinfoldSumMm, bodyDensity, bodyFatPercentage,
fatMassKg, fatFreeMassKg), perimetry.<chave> ou skinfolds.<chave>. Allowlist das
15 perimetrias e nove dobras existentes; desconhecidos/arrays não são aceitos.
Unidades: kg, cm, mm, kg/m2, ratio, g/cm3 e %, conforme contrato existente.

Admin exige vínculo atual customer.userId=actorId, inclusive Root. Evolução
escolhe a maior versão consolidated (finalized ou published) por avaliação lógica,
antes de aplicar período. Draft nunca substitui o ponto consolidado. Se a versão
mais recente estiver fora do período, não reapresenta a anterior no lugar.
Comparação permite selecionar uma versão consolidada histórica explicitamente.

Aluno não recebe seletor de customerId: só seu JWT. Evolução/comparação usam
somente published+isVisibleToStudent da própria avaliação. Durante revisão,
permanece a publicação anterior; após substituir, só a nova é consultável. IDs de
terceiros ou versões ocultas tornam comparação inteira404, sem resultados parciais.
Papéis/identidades inválidas:403. Aluno inexistente/fora do vínculo:404.

## Evolução

Query: metric, from/to inclusivos pela data da avaliação, page/pageSize (padrões
1/20; máximos2147483647/100). Datas civis válidas, intervalo não invertido.
Campo extra/repetido/vazio/objeto ou número inválido:400 VALIDATION_ERROR.
Não aceita filtros administrativos status/protocol nem ordenação por publicação.

Resposta `{metric,unit,series,pagination}`. Ordem de seleção data asc, id lógico
asc, versão asc. A paginação limita os pontos antes do agrupamento; total inclui
pontos com valor ausente. Grupo retornado contém somente pontos da página atual,
com seriesKey estável entre páginas. Sem avaliações:series=[], total0. Medida
opcional ausente é ponto value=null, não zero; não interpola através da ausência.

Cada ponto: assessmentId, version, assessmentDate, value, protocol (código/versão)
e methodVersion. A unidade pertence à resposta. Nenhum texto profissional,
entidade de cadastro, resultado interno ou PDF é exposto nessas projeções.

Medidas diretas usam método declarado direct-measurement-v1 e são agrupadas por
indicador/unidade, independentemente do protocolo. IMC/RCQ/RCA usam o methodVersion
do resultado persistido; mudança de protocolo não os separa se o método é igual.

Soma de dobras, densidade, percentual e massas derivadas separam protocolo/versão,
método do resultado e da densidade, conversão, motor, evidência/critério e sexo da
equação. A separação é conservadora: não une valores cientificamente diferentes
apenas porque têm a mesma unidade ou o mesmo código de protocolo. Metadata da série
inclui protocol/methodVersion/densityConversionVersion/calculationEngineVersion;
seriesKey também incorpora evidência/sexo. Não existe inferência retroativa de
método quando falta metadado: ponto fica em série isolada, método nulo quando ausente.

## Comparação

POST com corpo `{metric,assessments:[{id,version},...]}`. São2–10 avaliações
lógicas distintas; repetir id com outra versão também é400. Não aceita query,
resultados enviados pelo cliente ou Idempotency-Key obrigatório (consulta sem
efeitos). DTO rejeita campos extras, pares inválidos e identidades em strings.

Ordena os pares pela mesma ordem cronológica. reference é o primeiro, mesmo que
não tenha sido enviado primeiro; values contém todos os pontos e differences
compara cada subsequente ao primeiro. A ordem cronológica da evolução é preservada
nos pontos de cada série, mas séries distintas não formam uma linha única.

Diferença absoluta = atual - referência. Relativa = diferença / referência *100.
Percentual corporal usa absoluteUnit=percentage-points, relativa em %. Exemplo
aritmético:15,2 ->11,3 produz -3,9 p.p. e -25,66% de variação relativa. O exemplo
não valida uma fórmula clínica. Os deltas usam os decimais salvos com até15 casas
(escalados em BigInt interno), preservando-os até a divisão/arredondamento final.
Não subtrai os valores já arredondados para exibição. Resultado da API é JSON
numérico finito, nunca BigInt. Arredonda empate afastando do zero nas diferenças:
2 casas em geral/relativa,3 para razões,5 para densidade; normaliza -0 para0.
Apresentação dos pontos segue a precisão do módulo existente.

Cada diferença informa comparable, reason, absolute/absoluteUnit e
relativePercentage. reason:

- MISSING_VALUE: referência ou atual ausente; deltas nulos.
- INCOMPATIBLE_METHODS: métodos identificados divergem; valores preservados lado
  a lado, comparable=false e deltas nulos.
- METHOD_METADATA_UNAVAILABLE: identificação insuficiente do método; deltas nulos.
- ZERO_REFERENCE: métodos comparáveis e absoluta válida; relativa nula, sem divisão.
- NUMERIC_OVERFLOW: relativa fora de representação JSON finita; retorna null.

Valores de zero permanecem zero. Uma base não zero muito pequena não vira zero
pelo arredondamento do ponto: a relativa usa o valor salvo.

## Consultas e validação

Autorização, seleção/count/página, indicador e resultados são lidos em REPEATABLE
READ. Evolução usa LIMIT/OFFSET e somente o indicador necessário em lote por página;
comparação limita no DTO a10 versões. Não carrega todas as medições, arquivos ou
textos. ScientificSnapshot só é selecionado nos indicadores científicos, para
compatibilidade, sem devolvê-lo inteiro. Não há N+1 nem escrita no ledger de POST.

Testes unitários: pontos percentuais/relativa, nulos/zero, método desconhecido,
troca de protocolo/versão/motor/conversão/evidência/sexo, compatibilidade direta/
índices, chaves estáveis, unidades e precisão decimal/ties/bases pequenas.
Integração JWT/PostgreSQL: seleção consolidada vs visível, filtro posterior à
seleção, datas iguais, paginação antes de grupos, publicação/revisão, histórico
administrativo, referências de terceiros/versões ocultas, DTOs inválidos e consultas
limitadas ao indicador/página. Schema e fixtures sintéticos; sem banco/dados reais.

Executar `npx jest --runInBand` com ANTHROPOMETRY_TEST_DATABASE_URL em PostgreSQL
local **descartável**. Nenhuma migration ou mutação foi executada no banco do app.

Validação concluída em 02/11/2026: 349 testes passaram em 17 suítes, incluindo
46 testes de evolução/comparação. Lint dos arquivos alterados, TypeScript, build,
referências/operationIds/parâmetros do OpenAPI 1.10.0 e diff --check passaram.
O PostgreSQL temporário de testes foi encerrado após a validação.
