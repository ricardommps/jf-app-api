> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-06 — Prévia dos resultados

Implementado: `POST /api/v2/anthropometry/preview`.
Usa o motor da BACK-05 e as definições versionadas da BACK-04.
Contrato: [OpenAPI 1.3.0](./openapi.json).

## Acesso e ausência de efeitos de escrita

Perfis: `Admin` e `Root`, com Bearer JWT válido. A identidade vem exclusivamente
de `request.user`, preenchido pelo guard após verificar a assinatura; não é lida
de corpo, query, headers personalizados ou token apenas decodificado.

A consulta ao banco verifica `customer.id = customerId AND customer.userId =
evaluatorId`. Aluno inexistente e aluno de outro profissional retornam o mesmo 404,
`NOT_FOUND`, com “Aluno não encontrado.” Root também exige vínculo, conforme
BACK-01. Identidade ausente/inválida ou perfil não permitido retorna 403.
IDs precisam caber no `integer` positivo do banco (1 a 2147483647); valores fora
dessa faixa são recusados antes da consulta.

A única operação de banco é `Repository.existsBy` para conferir o vínculo.
Não busca perfil completo, não preenche medidas com dados atuais do cadastro,
não salva rascunho/avaliação/resultado, não altera versões ou publicações, não gera
PDF nem envia notificações. Não exige migration. O serviço não depende de
repositórios de avaliações, gerador de PDF, Firebase ou serviço de notificações.

## Entrada

Obrigatórios: `customerId` inteiro positivo e `assessmentDate` como data civil.
As demais entradas podem estar ausentes durante o preenchimento.

```json
{
  "customerId": 101,
  "assessmentDate": "2026-10-15",
  "birthDate": "1990-06-10",
  "equationSex": "male",
  "weightKg": 80,
  "heightCm": 180,
  "protocol": {"code": "jackson-pollock-3", "version": "pending-v1"},
  "perimetry": {"waist": 80, "hip": 100},
  "skinfolds": {"chest": 8, "abdominal": 15, "thigh": 18}
}
```

Exemplo sintético, sem aluno real. O ID deve ser substituído por aluno vinculado
ao profissional autenticado. Também são aceitos os campos opcionais `notes`,
`interpretation` e `conclusion` previstos na BACK-01 (texto/null, até 5.000 caracteres
cada); eles não influenciam os cálculos nem são devolvidos/salvos nesta operação.

Unidades: peso em kg, altura/perimetrias em cm, dobras em mm. A estrutura do DTO
protege as chaves conhecidas; as validações de medidas, datas, sexo e domínios
matemáticos continuam centralizadas no mesmo motor. Não converter medidas para
strings nem enviar idade ou resultados calculados pelo cliente.

`null` em medida individual significa ausência, não zero. O objeto `protocol`
pode ser null/omitido; quando presente, exige código e versão juntos. Objetos
inteiros `perimetry` e `skinfolds` não aceitam null. As nove dobras podem ser
informadas, mas só as medidas exigidas por variante aprovada poderão entrar no
cálculo. Nenhuma lista de dobras candidatas é promovida a obrigatória aqui.

## Resposta

HTTP 200 e `Cache-Control: no-store`:

```text
{
  ageYears,
  protocol: { code, version } | null,
  canFinalize,
  results: { bmi, waistHipRatio, waistHeightRatio, skinfoldSumMm,
             bodyDensity, bodyFatPercentage, fatMassKg, fatFreeMassKg },
  issues: [{ field, code, message }],
  missingFields: ["caminho.do.campo"]
}
```

Cada indicador contém `value`, `unit`, `status`, `reason`, `methodVersion` e
`classification`. A classificação continua null. Não são expostos snapshot
científico interno, ID de avaliação, identificação do aluno/avaliador, senha,
CPF, notas ou metadados privados de documentos.

Para o exemplo acima: idade 36, IMC 24,69, RCQ 0,8, RCA 0,444. Os cinco resultados
vinculados ao protocolo permanecem com `value:null`, `status:"pending-validation"`;
`issues` explica `PROTOCOL_NOT_VALIDATED`, e `canFinalize:false`. O protocolo
selecionado é devolvido com a versão exata, sem substituição automática.

Com apenas aluno/data válidos, retorna HTTP 200 com campos faltantes e indicadores
indisponíveis. Falta de peso/altura/dobras esperada durante o preenchimento não é
erro de requisição. Já valores fornecidos inválidos são 400, por exemplo: zero,
negativos, strings numéricas, precisão além de duas casas, datas inexistentes ou
futuras, nascimento posterior à avaliação, campos extras ou protocolo incompleto.
Versão de protocolo desconhecida é 404. Os exemplos completos de entrada/saída do
OpenAPI foram gerados com o serviço real e dados sintéticos.

## Motor, precisão e limites

O serviço projeta somente os campos de cálculo para
`CalculationEngineService.calculate`, sem duplicar fórmulas, faixas ou
obrigatoriedade científica. A saída bruta é arredondada por `presentCalculation`:
densidade em 5 casas, razões em 3, demais em 2. Nenhum arredondamento intermediário
é adicionado pela prévia. Mesma entrada válida e mesmas versões produzem a mesma
resposta; não há ID ou timestamp novo no retorno. O relógio em São Paulo é usado
somente para validar datas futuras.

A BACK-02 continua pendente; por isso a prévia fornece IMC/RCQ/RCA quando possível,
mas não libera gordura/densidade ou inventa classificações. Isso é comportamento
previsto da BACK-06, e não um erro que deva virar toast de falha durante a digitação.
`canFinalize` desta consulta não substitui nova conferência de vínculo, estado,
concorrência, cálculos e aprovação no momento da futura finalização.

No formulário, envie os valores atuais após mudanças relevantes e descarte
respostas de solicitações anteriores que cheguem depois da mais recente.
`missingFields` usa caminhos dos campos de entrada; idade é derivada e não deve
ser preenchida manualmente para satisfazer uma pendência.

## Erros e testes

Erros usam o envelope local do módulo `{statusCode, code, message, errors,
requestId}`. Caminhos aninhados são preservados, por exemplo `perimetry.fake`
para campo desconhecido e `skinfolds.triceps` para medida inválida. O resumo
`message` é curto e em português. Mudança no filtro afeta somente antropometria.

Testes HTTP com guard/JWT e motor reais, repositório de aluno simulado e relógio
fixo. Cobrem: vínculos de Admin/Root, inexistência/terceiros sem revelar cadastro,
bloqueio de aluno como chamador, token inválido/expirado e identidades inválidas,
IDs fora da faixa, dados incompletos/null, campos extras, fraude de resultados,
datas, precisão, retorno do protocolo, arredondamento, determinismo, recálculo e
ausência de chamadas de escrita. Catálogo continua coberto após o registro do
repositório no módulo.

```sh
npm test -- --runInBand --watchman=false \
  src/anthropometry/preview/calculation-preview.controller.spec.ts
```

Não foram usados nem alterados alunos reais ou bancos da aplicação na validação.
A aprovação científica continua sendo dependência da BACK-02/05, sem impedir o
uso da prévia parcial. Rascunhos, finalização e publicação continuam pertencendo
às tasks seguintes.

Resultado desta entrega: 154 testes passaram (39 específicos da prévia);
11 testes de integração de banco foram ignorados nesta execução sem variável
de integração. TypeScript e ESLint dos arquivos alterados passaram.
