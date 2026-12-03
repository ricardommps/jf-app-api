# Regras da assessoria — implementação de 02/12/2026

Estado atual: catálogo `foltz-2026-12-02-v1`, motor `anthropometry-engine-v2`, PDF `foltz-anthropometry-2`, contrato OpenAPI 2.0.0. Este documento atualiza as pendências históricas das BACK-02/05; os arquivos de pesquisa originais permanecem identificados como pesquisa, sem falsificar aceites antigos.

## Decisões fornecidas pelo usuário, em nome de Joana Foltz

- Primeira avaliação: comparar protocolos na prévia; escolher um antes de finalizar. Só o escolhido é persistido como resultado definitivo e aparece no PDF/app, inclusive na primeira avaliação. Nenhuma média entre métodos.
- Próximas avaliações: manter o código e a versão do protocolo da última avaliação consolidada do aluno. Caso deixe de ser aplicável à idade/sexo informados, exigir nova escolha. A verificação ocorre novamente na finalização, sob o lock do aluno; dois rascunhos concorrentes não consolidam escolhas diferentes.
- A escolha passa a valer na finalização, mesmo antes de publicação. Rascunhos e prévias não mudam a escolha. O registro é derivado do histórico imutável, ordenado por finalizedAt/id, sem coluna de preferência duplicada. Não importa avaliações antigas externas nem recalcula histórico.
- Todas as 15 perimetrias e nove dobras são obrigatórias para finalizar, incluindo braços bilaterais relaxados e contraídos. O rascunho e a prévia permitem preenchimento parcial. Um cálculo possível não dispensa as outras medidas.
- Coleta de dobras no lado direito, adipômetro, duas leituras. Se iguais, usar o valor; se diferentes, terceira leitura e mediana das três. O servidor recebe apenas o valor final, sem simular novas leituras ou calcular uma mediana de valores que não recebe.
- Interpretação, conclusão e notas permanecem livres/opcionais. Sem texto clínico automático.
- Classificar somente IMC, RCQ e RCE. Percentual de gordura, soma, densidade e massas ficam sem classificação.
- Guedes M 17–27; Guedes F 18–29; JP M 18–61; JP F 18–55; Petroski M7 M 18–66; Petroski F9 F 18–51. Idade completa na data civil da avaliação, extremos inclusivos. F11 não registrada no motor. Faixas são as decisões da assessoria; não são apresentadas como nova validação científica.
- Siri: `495/D - 450`; massas derivadas sem arredondamento intermediário, sem confundir massa livre de gordura com massa muscular. Resultados fora de 0–100% são inválidos, sem ajuste silencioso.

## Classificações

As imagens/limites foram fornecidos pela assessoria nesta conversa. Embora Joana tenha mencionado ACSM 11ª edição, as tabelas enviadas não trazem comprovação bibliográfica de página/edição. Por isso o código usa a versão `foltz-classification-2026-12-02-v1`, não uma atribuição inventada ao ACSM.

IMC, valor bruto: `<18.5` baixo peso; `[18.5,25)` normal; `[25,30)` sobrepeso; `[30,35)` obesidade I; `[35,40)` II; `>=40` III.

RCE (`waistHeightRatio`, chave preservada para compatibilidade): cintura/estatura, ambas em cm. Valor bruto `<0.50` menor risco; `>=0.50` atenção. Regra confirmada para todas as idades/sexos. O PDF mostra RCE.

RCQ: cintura/quadril; arredondar half-up em duas casas antes de classificar, como solicitado. Tabela por sexo/idade adulta. Mulheres 40–49: até 0.73 baixo; 0.74–0.79 moderado; 0.80–0.87 alto; >=0.88 muito alto. As demais linhas reproduzem as tabelas enviadas. A tabela começa com adultos; aos 17 anos, RCQ numérico disponível mas classificação null, sem inventar corte pediátrico. Os códigos/labels/descrição/versão são congelados em cada resultado. Nenhum GET recalcula a classificação.

## Fontes das equações e limites da consulta

Não foi usada calculadora de internet como autoridade. A biblioteca numérica tem oito funções versionadas e uma conversão separada.

- Jackson/Pollock masculino: [artigo original, DOI 10.1079/BJN19780152](https://doi.org/10.1079/BJN19780152). PDF original baixado da Cambridge e Tabela 4, p.501, conferida: equação 5 para três dobras; equação 1 para sete. Somar primeiro as dobras, depois elevar a soma ao quadrado.
- Jackson/Pollock/Ward feminino: [original, PMID 7402053](https://pubmed.ncbi.nlm.nih.gov/7402053/), [cópia pública do original](https://www.scribd.com/document/652192263/jackson1980-pdf), Tabela 4 p.178; texto OCR imperfeito. Conferência cruzada com anexos IX/X da tese de Petroski. JP7 usa 0.00046971 conforme confirmação explícita da assessoria. Não declarar que a diferença em todas as reproduções é uma errata editorial confirmada.
- Petroski: [tese de 1995 em cópia pública](https://pt.scribd.com/document/8955761/Tese-Edio-Petroski). Texto da Tabela 4, p.68, F9 e Tabela 9, p.81, M7, incluindo as variáveis e coeficientes. Não se trata de cópia institucional autenticada; essa limitação é mantida. F9 usa peso/altura além de soma e idade.
- Guedes: [artigo original descritivo de 1985](https://periodicos.ufsm.br/kinesis/article/view/8617) consultado em PDF. Ele não substitui a dissertação de desenvolvimento das equações de 1985, cujo fac-símile completo não foi localizado. As duas fórmulas foram conferidas na publicação dos próprios autores [Guedes e Guedes, O estudo da composição corporal, Revista da Fundação de Esporte e Turismo 2(2):15–20, 1990, p.17](https://livrozilla.com/doc/556193/o-estudo-da-composi%C3%A7%C3%A3o-corporal---boletim-brasileiro-de-e...) e nos anexos V/VI de Petroski. Isso é explicitamente uma republicação autoral, não alegação de extração da dissertação original. O exemplo publicado (soma 32.4 mm, peso 74.8 kg; gordura 12.6%, massa gorda 9.4 kg e livre 65.4 kg, apresentados em uma casa) também é testado.
- Siri: equação 10, p.230, 1961, [registro da reprodução de 1993](https://pubmed.ncbi.nlm.nih.gov/8286893/), transcrição já documentada na BACK-02.

As decisões da Joana foram comunicadas pelo usuário; não se inventou número de registro profissional, assinatura ou avaliação independente feita por ela dos vetores de teste. Os oito vetores matemáticos sintéticos são calculados por Decimal (50 dígitos) e confrontados com as funções reais. Isso comprova fidelidade matemática às transcrições, não acurácia clínica individual.

## Consumir a API

1. `GET /api/v2/anthropometry/protocols`: quatro versões atuais ativas; `includeInactive=true` também traz as quatro `pending-v1` preservadas. O catálogo informa coleta e `requiredForFinalization`.
2. `POST /api/v2/anthropometry/preview`: mesmo corpo da criação, sem `protocol` na comparação inicial. `selection` informa preferência e motivo; `alternatives` traz os candidatos com resultados, faltas e motivos de indisponibilidade. Protocolo fora da faixa nunca gera percentual válido. Essa lista é transitória e não é salva.
3. Escolher `protocol:{code,version:"foltz-2026-12-02-v1"}`. A prévia passa a retornar só essa escolha em `results`, com `alternatives:[]`.
4. `POST /assessments` com JWT e Idempotency-Key. Omissão de protocolo em uma nova avaliação preenche a escolha anterior se aplicável. Rascunhos permitem campos ausentes; a finalização os exige.
5. `POST /assessments/{id}/versions/{version}/finalize` com expectedRevision, JWT e Idempotency-Key. Verifica as 24 medidas, equação/idade, cálculo, revisão e continuidade na mesma transação. Se outra escolha já foi consolidada concorrentemente, retorna 422 `PROTOCOL_SELECTION_LOCKED`.
6. Solicitar PDF (`pdf/retry`), consultar até ready e publicar com a revisão atual. Fluxo de PDF/publicação/notificação existente preservado. Aluno vê só o protocolo definitivo e todas as medidas.

Versões pending-v1 não viram aprovadas retroativamente. Ao retomar um rascunho antigo, faça PATCH explícito com o novo par código/versão e revisão atual. PDFs prontos permanecem imutáveis. O renderer preserva suporte ao template anterior para pendências antigas.

Não há migration nova: as tabelas existentes já têm protocolo por versão, 24 medidas e classificação jsonb. As quatro migrations de antropometria anteriores continuam pré-requisito do destino. Nenhuma foi aplicada no banco da aplicação durante esta implementação.

Esta entrega modifica a API. O front e o app precisam consumir alternatives/selection, obrigar as medidas e apresentar as classificações retornadas; nenhuma tela desses repositórios foi alterada.

## Validação executada

455 testes passaram em 23 suítes, incluindo todas as integrações com PostgreSQL 15 descartável local (sem banco do app). Oito equações confrontadas com vetores Decimal de 50 dígitos; exemplo publicado pelos próprios Guedes confrontado em uma casa decimal; limites inclusivos, 24 medidas individualmente ausentes, classificação nas fronteiras, gordura sem classificação, aniversário que invalida a escolha e corrida entre duas escolhas iniciais.

Fluxo HTTP com equação real: catálogo/prévia/criação/finalização/PDF/publicação/leitura do aluno, com respostas conferidas contra OpenAPI. Testes anteriores de autorização, concorrência, rollback, idempotência, histórico, evolução e notificações continuam passando. Nenhum push real enviado.

TypeScript sem emissão, ESLint, build Nest e git diff --check passaram. PDF sintético gerado com o código compilado e três páginas inspecionadas visualmente. Exemplos atuais disponíveis em Swagger e `examples/clinical-assessment.json`; customerId é sintético e deve ser substituído.
