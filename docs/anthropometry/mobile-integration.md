# Telas do aluno: resumo, histórico e evolução

Implementado em 09/12/2026. Contrato OpenAPI 2.1.0, disponível no Swagger da API.
Não exige migration. As leituras não recalculam equações, alteram dados ou geram
notificações. A estrutura atual mantém todas as medidas obrigatórias para finalizar
uma avaliação e apenas um campo de quadril.

## Resumo, histórico, protocolo e PDF

Prefixo de todas as rotas: `/api/v2/anthropometry`.

- `GET /me/latest`: última avaliação publicada visível, com medidas, textos e resultados.
- `GET /me/assessments`: histórico paginado; cada item agora inclui `weightKg`,
  numérico em kg, obtido da avaliação consolidada, não do cadastro atual do aluno.
- `GET /me/assessments/:id`: detalhes da versão publicada vigente da avaliação.
- `GET /me/assessments/:id/pdf`: estado do documento.
- `GET /me/assessments/:id/pdf/file`: download autorizado do PDF.
- `GET /protocols?includeInactive=true`: nomes dos protocolos e regras por versão.
  Resolver o nome pelo par code/version registrado, sem fixar Guedes no aplicativo.

Usar somente as rotas `/me` para o aluno. Identidade vem do JWT; não enviar
customerId nem seletor de versão. A nova publicação da mesma avaliação substitui
a versão visível, sem duplicar o ponto no gráfico. Revisões administrativas
continuam no painel da assessoria.

## Últimas duas avaliações na consulta individual

```http
GET /api/v2/anthropometry/me/evolution?metric=skinfolds.triceps&last=2
```

`last` é opcional, inteiro entre 1 e 100. Primeiro aplica-se a versão vigente e o
período inclusivo from/to; depois selecionam-se as N avaliações mais recentes.
Por fim, a paginação é aplicada e os pontos são devolvidos em ordem cronológica.

O recorte considera avaliações, inclusive aquelas sem a medida. Não busca duas
medidas válidas fora do recorte. Sem last, o comportamento anterior é preservado.
`pageSize=2` sozinho continua selecionando os dois primeiros pontos cronológicos.
A mesma opção está disponível em `GET /customers/:customerId/evolution`.

## Consulta em lote para o app

```http
POST /api/v2/anthropometry/me/evolution/batch
Content-Type: application/json
Authorization: Bearer <token-do-aluno>
```

```json
{
  "metrics": [
    "weightKg",
    "bodyFatPercentage",
    "fatFreeMassKg",
    "fatMassKg",
    "skinfolds.triceps",
    "skinfolds.midaxillary"
  ],
  "last": 2,
  "page": 1,
  "pageSize": 20
}
```

Para o filtro Todas, omitir last. Para um período, enviar from/to em YYYY-MM-DD.
Não são aceitos parâmetros extras na query dessas rotas POST; filtros ficam no JSON.

O painel administrativo tem a mesma consulta:
`POST /customers/:customerId/evolution/batch`, restrita a Admin/Root responsável
pelo aluno. Usa a última versão finalizada ou publicada de cada avaliação.

São permitidos de 1 a 34 indicadores únicos, todos da allowlist existente.
As consultas de medidas e resultados são feitas em lote, sem uma consulta por
indicador. O período é percorrido em blocos de até 100 avaliações para limitar a
memória e o tamanho de cada leitura de banco.

### Resposta

- `items`: na ordem dos indicadores solicitados.
- `items[].metric` e `unit`: identificador e unidade do indicador.
- `items[].series`: séries de pontos **da página atual**, separadas por metodologia.
  A ordem é cronológica dentro de cada série. Para uma lista única de histórico,
  juntar os pontos e ordenar por assessmentDate/assessmentId/version.
- `items[].summary`: resumo **de todo o recorte**, não somente da página atual.
- `selection`: from/to/last efetivos, usando null quando omitidos.
- `pagination`: page/pageSize/total/totalPages; total conta avaliações do recorte,
  incluindo ausências. Padrões 1/20, máximo 100 pontos por página.

Campos do resumo:

| Campo | Significado |
| --- | --- |
| scope | Sempre window: período completo selecionado. |
| assessmentCount | Quantidade de avaliações no recorte. |
| measuredCount | Quantidade de leituras válidas do indicador. |
| missingCount | Quantidade de avaliações sem leitura válida. |
| first | Primeira medida válida no período, ou null. |
| latest | Última medida válida e sua data, ou null. |
| variation | Comparabilidade, motivo, diferença absoluta e variação relativa. |

`summary.latest` pode ser anterior à avaliação mais recente quando a última não
possuir a medida. Assim, o card Última medida usa a data da última coleta válida.
Sem medida válida, first/latest são null. Sem duas medidas válidas, variation tem
comparable=false, reason=INSUFFICIENT_DATA e deltas null.

A variação utiliza os decimais persistidos, antes do arredondamento de exibição.
Gordura corporal usa `absoluteUnit=percentage-points` (p.p.); a variação relativa
continua em %. Perimetria usa cm, dobras usam mm e massa corporal usa kg.

## Todas as dobras em uma chamada

Enviar metrics com:

- skinfolds.subscapular: Subescapular
- skinfolds.triceps: Tríceps
- skinfolds.biceps: Bíceps
- skinfolds.chest: Peitoral
- skinfolds.midaxillary: Axilar média
- skinfolds.abdominal: Abdominal
- skinfolds.suprailiac: Suprailíaca
- skinfolds.thigh: Coxa
- skinfolds.calf: Panturrilha medial

Usar latest.value/latest.assessmentDate e variation de cada item no comparativo.
O gráfico e a lista devem usar o mesmo from/to/last. Ao montar Todas, percorrer as
páginas para desenhar o gráfico completo; os resumos já cobrem todo o período em
qualquer página. Gráfico vazio e resumo sem comparação são situações distintas.

## Ausências e compatibilidade

Pontos ausentes são null, nunca zero. Exibir Não medida no histórico e não
interpolar nem ligar a linha através desses pontos. Manter a linha temporal das
avaliações ao combinar séries: não unir somente os pontos válidos eliminando as
lacunas. Um valor numérico zero é preservado se realmente estiver registrado.

Séries científicas separam protocolo/versão, métodos, conversão, motor, critérios e
sexo da equação. O resumo bloqueia deltas se qualquer leitura válida do período
usar metodologia incompatível ou sem identificação, mesmo se os extremos forem
compatíveis. Códigos: INCOMPATIBLE_METHODS ou METHOD_METADATA_UNAVAILABLE.
Os valores continuam visíveis; a diferença fica null.

Medidas diretas seguem a técnica padronizada existente, identificada por
direct-measurement-v1. Não foi criada uma seleção de técnicas diferentes: se o
produto passar a permitir outra técnica/local para a mesma chave, essa informação
precisará ser registrada e versionada antes de permitir comparações automáticas.

## Nomes do protótipo e dados reais

- Massa corporal: weightKg (o protótipo ainda usa Peso).
- Massa livre de gordura: fatFreeMassKg (Massa magra no protótipo).
- RCE: waistHeightRatio (RCA no protótipo).
- Quadril: perimetry.hip. Quadril máximo não existe no contrato aprovado.
- Nenhuma classificação para percentual de gordura. Classificações permanecem
  somente em IMC, RCQ e RCE.
- A UI pode tratar ausências, mas novos registros continuam exigindo todas as 15
  perimetrias e 9 dobras para finalizar. Não foi habilitada publicação incompleta.
