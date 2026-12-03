---
name: jf-anthropometry-back05-calculation-engine
description: "Implementar o motor de cálculo antropométrico da Foltz (BACK-05), com IMC, RCQ, RCA, densidade corporal, gordura e massas. Use apenas equações cientificamente documentadas e aprovadas para implementação."
---

# BACK-05 - Motor de cálculo

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-01 e BACK-04; conclusão científica da BACK-02 é necessária para liberar equações definitivas.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Desenvolva funções testáveis para normalização, idade na data da avaliação, seleção das dobras, densidade, conversão em gordura e cálculo de massas; mantenha IMC, RCQ e RCA independentes do protocolo de gordura.
- Recalcule no servidor; nunca aceite resultados do cliente como definitivos. Valide dados finitos, domínios matemáticos, unidade, divisões e aplicação da equação.
- Ausência de medida não equivale a zero. Retorne resultado indisponível com motivo quando faltarem entradas; não ajuste resultados inválidos silenciosamente.
- Guarde protocolo, versão e critérios usados. Preserve precisão interna e arredonde na apresentação/contrato conforme definido.
- Teste usando os exemplos aprovados por protocolo/sexo, limites, unidades e mudanças na data de nascimento/data da avaliação. Não crie classificações de risco sem critérios aprovados.

## Aceite

Cálculos coincidem com exemplos de referência e retornam falhas explicáveis para entradas incompletas, inválidas ou fora da aplicabilidade.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
