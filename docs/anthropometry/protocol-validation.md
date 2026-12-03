> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-02 — Dossiê de validação dos protocolos

Data da pesquisa: 2026-11-02. Estado: evidências preparadas, aprovação profissional
pendente para todas as variantes. Nenhum protocolo está liberado para uso na API.
Este documento não diagnostica alunos e não substitui a aprovação do responsável.

## Entrega e relação com BACK-01

A [BACK-01](./contracts.md) existe e define quatro protocolos, duas variantes por
sexo, unidades e bloqueio de finalização sem protocolo aprovado. Esta entrega
prepara a matriz de evidências e os cálculos de referência; não altera esse bloqueio.

Arquivos complementares:

- [protocol-evidence.json](./protocol-evidence.json): fontes, localização das
  equações, nove candidatas e pendências. Oito combinações previstas e uma
  alternativa feminina de Petroski; todas `pending`, `usable:false`.
- [reference-cases.json](./reference-cases.json): nove exemplos exclusivamente
  sintéticos, resultados com 50 dígitos significativos e tolerâncias propostas.
- [verify_reference_cases.py](./verify_reference_cases.py): conferência matemática
  independente da API, usando apenas a biblioteca padrão do Python.

Esses arquivos são documentação de pesquisa. Não importá-los em `src` como
catálogo aprovado, não tratá-los como autorização para executar BACK-05.
`candidateVersion` identifica a transcrição de pesquisa, não uma versão científica
aprovada. Não foram criados serviços, DTOs, entidades, endpoints ou migrations.

## Método de pesquisa e qualidade da evidência

Foi consultado o original publicado de Jackson–Pollock masculino, o resumo do
original feminino, artigo original de Guedes, estudo original de validação de
Petroski/Pires Neto, reprodução do trabalho de Siri e transcrição pública da tese
de Petroski. Para equações reproduzidas, a procedência é explicitada; uma tabela
que cita outro autor não equivale à consulta da tabela original de desenvolvimento.

Fontes primárias de validação podem documentar a fórmula que utilizaram, mas não
comprovam, sozinhas, a fidelidade ao original ou a adequação à população Foltz.
Não foram adotados coeficientes de calculadoras, apostilas ou descrições geradas
por IA nas plataformas. Textos de terceiros localizados na busca serviram somente
para identificar divergências e buscar os trabalhos originais.

Limitações de acesso registradas: PDF do editor de Jackson1978 retornou429 no
download local, mas o texto/tabela estava acessível no navegador de pesquisa;
texto completo de Jackson1980 indisponível na editora; link institucional da tese
no NUTESES retornou502. A tese foi lida em transcrição de cópia de terceiro:
ainda precisa de conferência visual em fac-símile confiável, sobretudo tabelas4/9.
PDFs consultados não foram copiados para o Git; bibliografia e localizadores
permanecem abaixo e no JSON.

## Matriz por protocolo e sexo

As idades abaixo são faixas observadas/publicadas nas referências consultadas,
não faixas autorizadas para o produto. Nenhuma extrapolação está aprovada.

| Candidata | Soma de dobras (mm) | Termo idade | Faixa candidata | Evidência / pendência |
| --- | --- | --- | --- | --- |
| JP3 masculino, 1978 eq.5 | peitoral, abdominal, coxa | sim | 18–61 | Original, Tabela4 p.501; técnica e aprovação pendentes. |
| JP3 feminino, 1980 | tríceps, suprailíaca, coxa | sim | 18–55 | Original acessível em resumo; coeficientes reproduzidos em estudo de validação; conferir original completo. |
| JP7 masculino, 1978 eq.1 | peitoral, axilar média, tríceps, subescapular, abdominal, suprailíaca, coxa | sim | 18–61 | Original, Tabela4 p.501; técnica e aprovação pendentes. |
| JP7 feminino, 1980 | mesmas sete medidas acima | sim | 18–55 | Divergência de coeficiente entre reproduções; conferir original completo. |
| Guedes3 masculino, 1985 | tríceps, suprailíaca, abdominal | não | 17–27 | Reprodução no anexoV da tese de Petroski; obter tabela original de desenvolvimento. |
| Guedes3 feminino, 1985 | subescapular, suprailíaca, coxa | não | 17–29, em disputa | Faixas17–27/17–29/18–29 aparecem nas fontes; não resolver por suposição. |
| Petroski4 masculino, 1995 M7 | subescapular, tríceps, suprailíaca, panturrilha medial | sim | 18–66, a conferir | Tabela9 da tese, p.81; conferir fac-símile e divergência com18–61 em material derivado. |
| Petroski4 feminino, 1995 F9 | subescapular, tríceps, suprailíaca, panturrilha medial | sim, mais peso/altura | 18–51 | Tabela4 da tese, p.68; escolha da variante e fac-símile pendentes. |
| Petroski4 feminino, 1995 F11 (alternativa) | axilar média, suprailíaca, coxa, panturrilha medial | sim | 18–51 | Outra equação da mesma tabela; não é substituta transparente de F9. |

JP masculino deriva de adultos, com amostras de desenvolvimento e validação.
JP feminino envolve mulheres adultas; o resumo original recomenda cautela acima
de40 anos. Isso não autoriza criar um corte automático em40 nem liberar toda
pessoa de18–55 somente pela idade. Guedes estudou universitários; Petroski,
adultos das regiões central do RS e litorânea de SC. O responsável deve avaliar a
aplicabilidade à população atendida, inclusive condições não representadas nos
estudos. Crianças, gestação e situações clínicas especiais não estão liberadas
por esta pesquisa. Não criar classificações ou correções por conta própria.

## Equações candidatas transcritas

Convenções: `D` em g/cm³ (numericamente igual a g/mL), `S` é a soma específica da
linha anterior em mm, `I` idade em anos, `P` peso em kg, `H` altura em cm.
`S²` significa quadrado da soma, nunca soma dos quadrados. `log10` é base10,
nunca logaritmo natural. Nenhuma equação abaixo está aprovada para produção.

| Candidata | Densidade corporal candidata |
| --- | --- |
| JP3 M | `D = 1.1093800 - 0.0008267*S + 0.0000016*S² - 0.0002574*I` |
| JP3 F | `D = 1.0994921 - 0.0009929*S + 0.0000023*S² - 0.0001392*I` |
| JP7 M | `D = 1.11200000 - 0.00043499*S + 0.00000055*S² - 0.00028826*I` |
| JP7 F | `D = 1.0970 - 0.00046971*S + 0.00000056*S² - 0.00012828*I` |
| Guedes3 M | `D = 1.17136 - 0.06706*log10(S)` |
| Guedes3 F | `D = 1.16650 - 0.07063*log10(S)` |
| Petroski M7 | `D = 1.10726863 - 0.00081201*S + 0.00000212*S² - 0.00041761*I` |
| Petroski F9 | `D = 1.02902361 - 0.00067159*S + 0.00000242*S² - 0.00026073*I - 0.00056009*P + 0.00054649*H` |
| Petroski F11 | `D = 1.19547130 - 0.07513507*log10(S) - 0.00041072*I` |

As localizações e as limitações de cada transcrição estão em `protocol-evidence.json`.
Os números de equação de um artigo/anexo não devem virar identificador global:
por exemplo, “equação5” só identifica JP3 masculino em sua tabela de1978.

## Divergências e decisões que precisam ser resolvidas

1. **Petroski feminino F9 versus F11.** F9 usa peso e altura além da idade e
   dobras; F11 é logarítmica e troca subescapular/tríceps por axilar média/coxa.
   O resumo da tese destaca M7/F9. Proposta para discussão: usar M7/F9 na primeira
   versão, sem ativar até aprovação. Se escolhida F11, gravar essa identidade na
   versão de protocolo. Nunca mudar apenas os coeficientes mantendo as dobras.
2. **JP7 feminino.** A Tabela2 p.69 de Petroski/Pires Neto1995 mostra
   `0.0004671`; o anexoIX da tese e a Tabela1 do estudo de Temple et al. publicado
   online em2014 apresentam `0.00046971`. O exemplo deste dossiê usa a segunda
   candidata para comparação, sem declarar o primeiro valor errata confirmada.
   Requer conferência no original1980. A diferença está no coeficiente linear
   da soma, não no coeficiente de idade.
3. **Guedes feminino.** O resumo do artigo original fala em17–27 para a amostra;
   o anexoVI da tese reproduz17–29, e a tabela do estudo de validação indica18–29.
   O JSON preserva17–29 como candidata com conflito explícito. O catálogo da
   BACK-04 deve manter limites liberados `null` até uma decisão documentada.
4. **Petroski masculino.** A Tabela9 da tese é intitulada18–66. A faixa18–61,
   frequente em referências derivadas, não deve ser copiada automaticamente.
   Conferir também amostra de regressão versus amostra total, e não usar a faixa
   de JP1978 como se fosse a de Petroski.
5. **Técnica/lado.** Nomes iguais de dobra não garantem mesmo sítio anatômico.
   `suprailiac` precisa de definição de ponto/orientação por protocolo;
   `calf` em Petroski é panturrilha medial. Não substituir uma técnica por outra
   sem nova versão e avaliação de comparabilidade.

## Conversão da densidade e indicadores independentes

Candidata de conversão separada: **Siri1961, equação10, p.230**, conferida em
fac-símile da reprodução1993:

```text
f = 4.950 / D - 4.500                (fração de peso)
bodyFatPercentage = 100*f = 495/D - 450
fatMassKg = weightKg * bodyFatPercentage / 100
fatFreeMassKg = weightKg - fatMassKg
```

Essa escolha precisa de aprovação própria e versão independente da equação de
densidade. Não alternar Siri/Brozek silenciosamente. A massa livre de gordura
não equivale a massa muscular; não renomeá-la nos gráficos/PDFs. Não corrigir
percentual negativo/>100 para0/100: o futuro motor deve sinalizar inválido.
A precisão matemática dos exemplos não é a acurácia biológica do método.

IMC = peso(kg)/altura(m)²; RCQ = cintura(cm)/quadril(cm);
RCA = cintura(cm)/altura(cm). Não confundir abdômen com cintura. A BACK-01 usa
cm: converter altura para metros apenas no IMC. Os índices independentes podem
ser preparados sem liberar equações de gordura; as classificações continuam
`null` até referências/limites aprovados. Proposta de coleta de cintura/quadril:
procedimento oficial WHO STEPS, ainda sujeito à adoção profissional. Não inferir
cutoffs de risco a partir do simples cálculo de uma razão.

## Mensuração e dados a congelar

O profissional deve definir por versão: localização/orientação de cada dobra,
lado, posição do avaliado, instrumento, repetições e regra de consolidação.
A tese de Petroski descreve coleta no lado direito com três repetições e uso de
média ou dois valores coincidentes. Isso é evidência dessa técnica, não autorização
para aplicar a mesma regra a todos os protocolos.

A entrada atual recebe um valor consolidado por medida, não três tentativas.
O formulário precisa informar o método e o profissional consolidar antes de
salvar. Se for necessário armazenar tentativas, adicionar contrato específico em
revisão posterior; não descartar leituras silenciosamente. Circunferências de
braços, coxas e panturrilhas permanecem bilaterais; a dobra `calf` é campo distinto
da circunferência `rightCalf`/`leftCalf`.

Na aprovação, congelar: protocolo, variante (incluindo F9/F11), fonte/edição,
coeficientes, conjunto de medidas, técnica de coleta, idade/método de idade,
conversão de densidade, versão do motor e decisão profissional. O snapshot da
BACK-01 pode ligar técnica/variante à versão imutável do catálogo; caso a técnica
seja selecionável por avaliação, revisar o contrato antes da BACK-03/04.

Idade em anos completos na data da avaliação é uma decisão técnica da BACK-01;
a adoção exata em cada equação deve constar no aceite, sem supor que “anos” no
artigo esclarece sozinho idade fracionária versus completa. Guedes não ter termo
idade na fórmula não remove a restrição de população/idade do protocolo.

## Exemplos sintéticos e tolerâncias

Todos os exemplos usam idade23, peso70kg, altura175cm e nove dobras em mm:
subescapular12; tríceps10; bíceps6; peitoral8; axilar média9; abdominal15;
suprailíaca14; coxa18; panturrilha10. Cada candidata soma somente suas dobras.
Esses valores não representam aluno ou caso publicado e não aprovam aplicabilidade.

| Candidata | Soma mm | D calculada (8 casas, apenas apresentação) | Gordura % (8 casas, apenas apresentação) |
| --- | --- | --- | --- |
| JP3 M | 41 | 1.07225470 | 11.64404782 |
| JP3 F | 42 | 1.05864590 | 17.57844148 |
| JP7 M | 86 | 1.07202868 | 11.74137804 |
| JP7 F candidata0.00046971 | 86 | 1.05779626 | 17.95400846 |
| Guedes3 M | 39 | 1.06466321 | 14.93576235 |
| Guedes3 F | 44 | 1.05042294 | 21.23875760 |
| Petroski M7 | 46 | 1.06479706 | 14.87731662 |
| Petroski F9 | 46 | 1.05368385 | 19.78038052 |
| Petroski F11 alternativa | 51 | 1.05772634 | 17.98494420 |

O JSON contém também massas gorda/livre de gordura, sem arredondamento de
intermediários. Os valores são serializados como strings para preservar os dígitos
de referência; isso não muda os números JSON definidos para respostas da API.

Referência: Decimal, precisão50. Comparação de referência guardada: erro absoluto
até1e-35. Para futuro cálculo binary64: soma e densidade até1e-10; gordura e massas
até1e-8 (nas respectivas unidades). São tolerâncias técnicas propostas para estes
vetores, muito menores que as casas exibidas na API; não são tolerância clínica
nem erro padrão dos estudos. Exigir também valores finitos e conservação
`fatMassKg+fatFreeMassKg=weightKg`, sem arredondamento intermediário.

Reprodução (Python3.11+; nenhuma instalação de pacote):

```sh
python3 docs/anthropometry/verify_reference_cases.py
```

O verificador confere os nove vetores em Decimal e float/binary64, referências,
oito combinações, dobras extras excluídas e todos os estados pendentes. Ele não
executa endpoints e não faz testes clínicos. As referências guardadas foram
calculadas a partir das transcrições, não obtidas de uma segunda avaliação
profissional: o aceite ainda precisa de casos de referência calculados/revisados
independentemente pelo responsável.

Casos adicionais exigidos na BACK-05/14: idade mínima/máxima aprovada e fora da
faixa; nascimento/aniversário; dobra obrigatória ausente; zero/negativo/NaN;
logaritmo de soma inválida; altura em cm versus metros; sexo sem variante;
protocolo pendente; troca de protocolo com medidas extras; valor fora do domínio;
JP7 feminino com o coeficiente divergente; F9 com peso/altura distintos. Não
registrar esses testes como executados no backend nesta etapa.

## Registro de aceite profissional ainda necessário

Para cada variante, registrar responsável e identificação profissional pertinente,
data, fonte/edição/tabela conferida, fórmula exata, técnica de coleta, sexo/faixa
etária/população, convenção de idade, conversão, classificação (se houver), casos
independentes com resultados/tolerâncias e decisão. Cada decisão tem resultado
`approved`, `rejected` ou `pending`, com justificativa e versão imutável.
Nenhum desses aceites foi fornecido; não preencher nome, data ou registro por
inferência. Não usar aprovação de uma variante para liberar as outras.

A BACK-02 entrega o dossiê e as pendências. O aceite completo para liberar o motor
continua condicionado a resolver as divergências, conferir os originais faltantes
e obter a aprovação do profissional. Persistência/rascunhos podem avançar dentro
dos contratos existentes; finalização/publicação permanecem bloqueadas enquanto
a variante não estiver aprovada. Não há necessidade de migrar banco nesta task.

## Referências e localizadores

- **JP1978:** [Jackson e Pollock, original no editor](https://www.cambridge.org/core/journals/british-journal-of-nutrition/article/generalized-equations-for-predicting-body-density-of-men/EAB21B1CF3A8360E5F5D43FDB8D4DD17), Tabela4 p.501, equações1/5; métodos pp.498–499.
- **JPW1980:** [Jackson, Pollock e Ward, PMID7402053](https://pubmed.ncbi.nlm.nih.gov/7402053/), original indexado, resumo; texto completo ainda necessário.
- **G1985:** [Guedes, artigo original UFSM](https://periodicos.ufsm.br/kinesis/article/view/8617), DOI10.5902/231654648617; não confundir com a dissertação completa/tabela de desenvolvimento ainda necessária.
- **PPN1995:** [Petroski e Pires Neto, validação original](https://rbafs.org.br/RBAFS/article/view/470), Tabelas1/2 pp.68–69. Reprodução de equações de outros autores.
- **P1995:** [Tese de Petroski em cópia de terceiro](https://pt.scribd.com/document/8955761/Tese-Edio-Petroski), Tabelas4/9 pp.68/81 e anexosV/VI/IX pp.112–116. Transcrição consultada; fac-símile institucional pendente. [Registro bibliográfico CEV](https://cev.org.br/biblioteca/desenvolvimento-validacao-equacoes-generalizadas-para-estimativa-densidade-corporal-adultos/).
- **SIRI1961:** [Reprodução1993 do trabalho de Siri1961](https://rminucleardocs.icaad.ngo/api/files/1610604223371e9ln0x9csni.pdf), equação10 p.230 do original, página5 do PDF. [Registro PMID8286893](https://pubmed.ncbi.nlm.nih.gov/8286893/).
- **WHO-STEPS:** [Manual oficial de medidas físicas](https://www.who.int/docs/default-source/ncds/ncd-surveillance/steps/part3-section5.pdf), seções de cintura/quadril.
- **JCASE2014:** [Temple et al., estudo original de validação](https://www.cambridge.org/core/journals/public-health-nutrition/article/comparison-of-anthropometricbased-equations-for-estimation-of-body-fat-percentage-in-a-normalweight-and-overweight-female-cohort-validation-via-airdisplacement-plethysmography/42879FBA84CCD8DDFC532ED26D344C37), Tabela1, publicação online16/04/2014. Conferência das reproduções JPW, não fonte de desenvolvimento original.
