> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-04 — Catálogo versionado de protocolos

Implementado: `GET /api/v2/anthropometry/protocols`.
Contrato atualizado: [OpenAPI1.1.0](./openapi.json) e [regras BACK-01](./contracts.md).
As demais rotas de avaliação continuam previstas para suas respectivas tasks.

## Acesso e consulta

Bearer JWT verificado pelo `RolesGuard` existente. Perfis permitidos: `User`,
`Admin` e `Root`. O catálogo é comum, não retorna dados de alunos e não aceita
`customerId` nem outros filtros desconhecidos.

```http
GET /api/v2/anthropometry/protocols?includeInactive=false
Authorization: Bearer <token>
```

`includeInactive` é opcional e vale `false` por padrão. Aceita exclusivamente
`true` e `false` literais; valores como `1`, `False`, vazio, objetos e repetições
são400. A transformação não usa `Boolean('false')`, que produziria resultado errado.
Quando `true`, inclui versões arquivadas, preservando código e versão exatos.
Nesta entrega ainda não existem versões arquivadas; ambas as consultas retornam
os mesmos quatro registros.

## Resposta para o formulário

`items` contém os códigos estáveis `jackson-pollock-3`, `jackson-pollock-7`,
`guedes-1985` e `petroski-1995`, nomes, quantidade nominal de dobras, versão,
`active` e duas variantes (`male`/`female`) para cada versão.

Metadados comuns da resposta:

| Campo | Uso |
| --- | --- |
| `availableSkinfolds` | Nove chaves de dobra, rótulo em português e unidade `mm`, para campos adicionais. |
| `measurementUnits` | Peso em kg; altura e perimetrias em cm; dobras em mm; idade em anos. |
| `allowsAdditionalSkinfolds` | Sempre `true` nesta versão: o formulário pode registrar dobras fora da soma do protocolo. |

Cada variante fornece:

| Campo | Uso |
| --- | --- |
| `validationStatus`, `usable`, `validationMessage` | Distinguir pendência de liberação e apresentar seu motivo. |
| `requiredSkinfolds` | Dobras que participam do cálculo; demais são adicionais. `null` enquanto pendente. |
| `requiresAge` | Se existe termo de idade na equação; `null` enquanto pendente. |
| `minAgeYears`, `maxAgeYears` | Faixa aprovada de aplicação; `null` enquanto pendente. |
| `requiredInputs` | Entradas necessárias de idade/peso/altura da variante e aplicabilidade; `null` enquanto pendente. |
| `criteria` | Critérios aprovados para apresentação; `null` enquanto pendente. |
| `methodVersion`, `densityConversionVersion` | Identificadores dos métodos aprovados; `null` enquanto pendente. |
| `references` | Título, referência bibliográfica e URL, com limitações documentadas. |

Idade pode ser necessária para verificar aplicabilidade mesmo em equação sem
termo de idade. Portanto `requiresAge:false` não autoriza ignorar `requiredInputs`
ou a faixa etária. `usable:true` indica definição aprovada/completa; os dados de
cada aluno ainda precisam ser validados antes do cálculo.

## Estado científico atual

Todas as oito variantes estão `pending`, `usable:false`, na versão `pending-v1`.
`active:true` significa incluída na listagem padrão e disponível para selecionar
em um futuro rascunho; **não significa aprovação científica**.

As medidas obrigatórias, faixas e versões de método permanecem `null`. O front
pode exibir os nove campos adicionais e a mensagem de pendência, mas não deve
inventar uma lista obrigatória, trocar null por zero ou apresentar cálculo de
gordura como liberado. O catálogo não transforma as candidatas da BACK-02 em regras.

A liberação depende das conferências e aprovação profissional registradas no
[dossiê BACK-02](./protocol-validation.md), incluindo escolha Petroski feminino,
divergências e técnicas de coleta. Aprovar exige **nova versão** da definição,
preservando `pending-v1` para leitura de rascunhos antigos. Não usar migração do
banco nem parâmetro HTTP para declarar aprovação.

## Fonte única e uso pelo futuro motor

`src/anthropometry/catalog/protocol-definitions.ts` é a fonte de definições de
execução. O JSON de pesquisa em `docs` não é importado. Não existem coeficientes
ou equações carregados pelo catálogo. As versões de método/conversão aprovadas
serão a ligação com as implementações da BACK-05.

`ProtocolCatalogService` é exportado por `AnthropometryModule`. A apresentação e
`resolveForCalculation(input)` consultam a mesma definição exata por código e
versão, sem escolher automaticamente a versão mais recente.

O resolvedor:

1. Rejeita código/versão desconhecidos com404 e `NOT_FOUND`.
2. Rejeita sexo sem variante com400 e `VALIDATION_ERROR`.
3. Bloqueia variante pendente com422 e `PROTOCOL_NOT_VALIDATED`, antes de liberar
   quaisquer regras de cálculo.
4. Para variante aprovada, verifica entradas/dobras obrigatórias, valores finitos
   positivos e faixa etária, permitindo outras dobras das nove conhecidas.
5. Retorna as regras e versões de método para o motor. Ele próprio não calcula
   densidade/gordura, não soma dobras e não persiste/publica avaliações.

O resolvedor exige idade em anos completos para aplicabilidade; validações de
precisão decimal, datas e snapshot do cadastro continuam nos DTOs/serviços das
próximas tasks. A ausência de um dado requerido é422; valor presente inválido é400.
Regras adicionais de população/técnica precisam ser concretizadas na aprovação,
sem tratá-las como validadas apenas por existir o texto `criteria`.

Versão arquivada pode ser resolvida explicitamente para leitura/reprodução de
histórico, desde que aprovada; regras de seleção para novos rascunhos pertencem à
BACK-07. Resultados antigos devem usar seu snapshot/versão preservados.
O retorno é copiado: alterar resposta ou objeto externo não muda o registro usado
pelo serviço. Na inicialização, versões duplicadas, variantes sem ambos os sexos
ou aprovações incompletas são recusadas. Metadados de aprovação são internos;
preencher esses metadados requer o aceite profissional, não é validação automática.

## Erros, integração e limites

O controller aplica um filtro local para o envelope `{statusCode, code, message,
errors, requestId}`, incluindo erros do guard e ValidationPipe. O resumo para
toast é em português. Esse filtro não altera as respostas dos módulos existentes.
O endpoint é somente consulta: não acessa banco, não envia notificações, não gera
PDF, não executa migrations e não expõe endpoints de prévia/publicação ainda não
implementados.

O `AppModule` importa `AnthropometryModule`. Não é necessário aplicar nova
migration para disponibilizar o catálogo.

## Validação

Testes de unidade do registro e HTTP com JWT e guard reais, sem usar banco:
quatro protocolos/oito variantes pendentes, ausência de equações na resposta,
bloqueio científico, mutação de respostas, resolução de versões arquivadas,
entradas/faixas em fixtures artificiais, autenticação, parse estrito e erros.
As fixtures aprovadas só existem nos testes e não são registradas na aplicação.

```sh
npm test -- --runInBand --watchman=false \
  src/anthropometry/catalog/protocol-catalog.service.spec.ts \
  src/anthropometry/anthropometry.controller.spec.ts
```

A resposta real do serviço foi conferida contra o schema OpenAPI; referências
internas do documento também foram resolvidas. Essa validação não equivale a
aprovação profissional ou à conclusão das tasks de cálculo/avaliações.

Resultado desta entrega: 73 testes passaram, incluindo 24 do catálogo; os11 testes
de banco ficaram explicitamente ignorados nesta execução sem variável de
integração. TypeScript e ESLint dos arquivos alterados passaram.
