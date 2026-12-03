> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-05 — Base do motor de cálculo e bloqueio científico

Estado: índices independentes e infraestrutura do motor implementados.
**Equações definitivas de densidade/conversão ainda não implementadas/liberadas**:
a BACK-02 não possui aprovação profissional para nenhuma das oito variantes.
O aceite científico completo da BACK-05 permanece pendente dessa dependência.

A [skill BACK-05](../../.agents/skills/jf-anthropometry-back05-calculation-engine/SKILL.md)
exige: “Use apenas equações cientificamente documentadas e aprovadas para implementação.”
As fórmulas candidatas do [dossiê BACK-02](./protocol-validation.md) não foram
copiadas para código de produção. Nenhuma classificação de risco é criada.

## O que está implementado

`CalculationEngineService`, exportado por `AnthropometryModule`, fornece uma
operação interna, sem persistência ou chamadas externas:

```ts
const raw = calculationEngine.calculate({
  assessmentDate: '2026-10-15',
  birthDate: '1990-06-10',
  equationSex: EquationSex.MALE,
  weightKg: 80,
  heightCm: 180,
  perimetry: { waist: 80, hip: 100 },
});
const response = presentCalculation(raw);
```

A entrada tem somente dados necessários ao cálculo. Não recebe `customerId`,
parecer, resultados, classificação, estado ou idade enviada pelo cliente. As
próximas tasks devem validar seus DTOs completos e passar explicitamente os campos
de cálculo, sem encaminhar entidades/corpos inteiros para o motor.

Não existe rota de cálculo nova nesta etapa. A prévia HTTP e verificação de vínculo
profissional/aluno pertencem à BACK-06. A normalização do motor não substitui essa
autorização. Nenhuma migration ou alteração de dados foi necessária.

Funções independentes implementadas:

- IMC: peso em kg dividido pela altura em metros ao quadrado. Entrada de altura
  continua em cm; a conversão ocorre explicitamente no cálculo.
- RCQ: cintura/quadril, ambas em cm. Abdômen não é usado como substituto de cintura.
- RCA: cintura/altura, ambas em cm.
- Idade em anos completos na data da avaliação; o relógio atual só valida datas
  futuras, não determina a idade histórica.
- Seleção e soma das dobras efetivamente exigidas por variante aprovada, excluindo
  extras. Essa seleção não é feita para protocolos pendentes.
- Balanço algébrico de massas a partir de peso e percentual válido: massa gorda =
  peso × (percentual/100); massa livre = peso − massa gorda. Massa livre de gordura
  não é apresentada como massa muscular.

O balanço de massas é testado como função matemática. Na execução normal ele só
recebe percentual calculado internamente por método/conversão aprovados; o cliente
não pode enviar um percentual para obter resultado definitivo.

## Normalização e datas

Aceita números JSON positivos, finitos, com até duas casas decimais. Strings,
NaN, infinito, zero, negativos, campos desconhecidos, objetos malformados e
resultados/idade forjados são recusados com 400 `VALIDATION_ERROR` e erros por campo.
Não converte strings de banco/locale implicitamente. Futuras leituras das colunas
`numeric` devem passar por mapeamento explícito antes de chamar o motor.

Valor omitido ou null de medida individual significa ausência; não vira zero.
Objetos inteiros de perimetria/dobras não aceitam null, conforme BACK-01.
As nove dobras extras são permitidas se válidas, mesmo quando não participam da
soma da variante. Não são somadas como substituição de dobras obrigatórias ausentes.

Datas são civis reais `YYYY-MM-DD`, sem horário ou conversão de fuso. São
rejeitados dias inexistentes, nascimento posterior à avaliação e datas futuras.
O dia atual é obtido em `America/Sao_Paulo` por relógio injetável. O aniversário
em 29/02 completa anos em 01/03 no ano não bissexto, coerente com a regra de idade
implementada na migration. Referências de protocolo ainda precisam aprovar a
convenção de anos completos, como já registrado na BACK-02.

Não se adivinha a unidade pelo tamanho do número: `heightCm` sempre significa cm.
Não foram inventados limites clínicos plausíveis; limites de aplicação vêm do
catálogo aprovado. Limites físicos de armazenamento devem também ser aplicados
pelos DTOs de persistência antes de gravar no PostgreSQL.

## Resultado e estados

A saída inclui `ageYears`, oito `results`, `missingFields`, `issues`, `canFinalize`
e `scientificSnapshot` interno. A BACK-06 deve projetar os campos públicos da
prévia; não retornar campos extras fora do OpenAPI por simplesmente repassar o
objeto inteiro.

Estados por indicador:

| Estado | Situação |
| --- | --- |
| `ready` | Dados presentes e cálculo finito dentro de seu domínio matemático. |
| `missing-input` | Falta medida, data, sexo ou seleção necessária. Valor null. |
| `pending-validation` | Variante não aprovada ou implementação da versão ainda indisponível. Valor null. |
| `not-applicable` | Dados fora da faixa etária aprovada do protocolo. Valor null. |
| `invalid` | Cálculo produz divisão/overflow/underflow ou resultado fora do domínio. Valor null. |

Classificação é sempre null. Não há arredondamento intermediário, clamp de gordura
para 0/100, substituição de ausência por zero ou fallback automático para outra
fórmula. Erros inesperados de programação não são ocultados como falta de dados.

Protocolo pendente mantém os três índices independentes disponíveis e os cinco
indicadores dependentes indisponíveis; inclui `PROTOCOL_NOT_VALIDATED` e
`canFinalize:false`. Se uma versão aprovada não tiver implementação exata, inclui
`CALCULATION_METHOD_UNAVAILABLE` e também não permite finalizar. `canFinalize`
reflete a completude matemática, não substitui autorização, transação, estado ou
conferência de aprovação na futura BACK-08.

## Fonte única de regras e registro de métodos

O motor chama `ProtocolCatalogService.resolveCalculationContext`, que primeiro
aplica `resolveForCalculation`. Assim, obrigatoriedade, faixa de idade, aprovação
profissional e versões são exatamente as mesmas definições da BACK-04. Uma versão
histórica não é trocada pela mais recente.

Somente depois da aprovação/checagem do catálogo, o motor procura funções
registradas pelo `methodVersion` e `densityConversionVersion` exatos. O registro
`CALCULATION_METHODS` contém duas listas: métodos de densidade e conversões. Elas
estão **vazias em produção**. Não há coeficientes de pesquisa, Siri presumida ou
aprovação simulada na aplicação. IDs duplicados de método impedem inicialização.

Após aprovação documentada e conferência dos originais:

1. Criar nova versão aprovada no catálogo com variante/equação, sítios/técnicas,
   população/faixa, convenção de idade, fonte e critérios aprovados.
2. Implementar os métodos exatos de densidade/conversão correspondentes, sem
   reaproveitar coeficientes/dobras de outra variante.
3. Registrar as funções pelos mesmos IDs imutáveis usados pelo catálogo.
4. Adicionar e executar os exemplos de referência aprovados por protocolo/sexo,
   incluindo tolerâncias e critérios de aplicação. Os vetores de pesquisa sem
   aprovação não satisfazem esse aceite.

Essa sequência é uma dependência pendente, não trabalho executado nesta entrega.
Se uma aprovação for cadastrada sem o método correspondente, o motor continua
fechado para finalização. Não usar injeção de funções de teste como forma de liberar
avaliações reais.

## Snapshot, precisão e apresentação

Quando as definições aprovadas e seus métodos estão resolvidos, o snapshot inclui:
protocolo/versão, sexo da equação, método, conversão, versão do motor, referência de
critérios, referências bibliográficas e `appliedRules`. Esta última é uma cópia de
critérios, faixas, entradas/dobras necessárias e versões usadas, preservando os
valores históricos sem depender de consulta futura a metadados mutáveis.
Snapshot não significa avaliação finalizada; resultados e completude precisam ser
conferidos antes de persistir. Não há snapshot científico aprovado para as versões
`pending-v1`.

A aritmética usa `number`/binary64 sem arredondamento intermediário.
`presentCalculation` produz outra cópia, arredondando densidade em 5 casas,
razões em 3 e demais resultados em 2. Não altera a saída original nem suas regras.
As funções futuras de persistência devem usar a saída original, respeitando a
precisão da BACK-03. Não usar o objeto arredondado para calcular massas ou séries.
As classificações continuam null, independentemente de haver resultado numérico.

O contrato OpenAPI foi atualizado para 1.2.0 para incluir `appliedRules` no snapshot;
a prévia ainda não foi implementada. O catálogo permanece com o mesmo estado
científico pendente.

## Validação e limite do aceite

Os testes exercitam valores conhecidos de IMC/RCQ/RCA, datas/aniversários/anos
bissextos, dia em São Paulo, medidas incompletas, dados inválidos, nulidade,
precisão, alteração de medidas/datas, seleção de dobras e bloqueio das oito
variantes reais. Funções artificiais sem significado clínico, registradas apenas
nos testes, verificam despacho de versões, snapshot, conversão, massas e domínios.
Isso testa a infraestrutura, não valida equações antropométricas reais.

```sh
npm test -- --runInBand --watchman=false \
  src/anthropometry/calculation/calculation-engine.service.spec.ts
```

Sem aprovação da BACK-02, não é possível concluir o aceite das equações definitivas
ou afirmar coincidência com exemplos profissionalmente aprovados por protocolo.
A documentação e o código mantêm essa pendência explícita, enquanto as partes
independentes podem ser integradas à prévia na BACK-06.

Resultado da verificação nesta entrega: 115 testes passaram, incluindo 42 do
motor; 11 testes de integração de banco ficaram ignorados nesta execução sem
variável de integração. TypeScript e ESLint dos arquivos alterados passaram.
Os oito resultados foram conferidos contra o OpenAPI e suas referências resolvidas.
Nenhum banco de desenvolvimento ou produção foi alterado nesta task.
