---
name: jf-anthropometry-back02-protocol-validation
description: "Preparar a validação científica dos protocolos antropométricos da Foltz (BACK-02). Use para reunir referências primárias, equações, critérios e exemplos por sexo; não para diagnosticar alunos nem presumir aprovação profissional."
---

# BACK-02 - Validação dos protocolos

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Requisitos dos quatro protocolos; contratos da BACK-01 quando disponíveis.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Pesquise referências científicas primárias e confronte a edição exata de cada protocolo. Documente equações, coeficientes, sítios de dobras, unidades, faixa de aplicação, exigência de idade e método de conversão da densidade.
- Separe cada combinação protocolo/sexo e a versão da equação. Não trate variantes ou populações diferentes como intercambiáveis.
- Prepare exemplos sintéticos reproduzíveis, resultados sem arredondamento intermediário e tolerâncias numéricas justificadas.
- Separe evidência localizada, divergências e aprovação do profissional responsável. Pesquisa do agente não equivale à aprovação profissional.
- Enquanto faltarem referências ou validação, deixe a equação explicitamente pendente e avance apenas no material que não depende dela. Não preencha coeficientes de memória para destravar cálculos.

## Aceite

Matriz de referências, regras e exemplos para as combinações previstas; divergências e pendências de aprovação explícitas. Esta task fornece evidências, não aprovação clínica.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
