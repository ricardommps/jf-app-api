---
name: jf-anthropometry-back04-protocol-catalog
description: "Implementar o catálogo de protocolos da Avaliação Antropométrica Foltz (BACK-04), expondo dobras obrigatórias, sexo, idade, unidades, critérios e versões para o formulário dinâmico."
---

# BACK-04 - Catálogo de protocolos

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Contratos BACK-01 e evidências/regras da BACK-02.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Forneça os quatro protocolos com códigos estáveis, nomes, versões e estado de validação. Separe campos obrigatórios por sexo utilizado na equação.
- Permita registrar dobras adicionais das nove previstas, mas identifique quais efetivamente participam do cálculo.
- Retorne unidades, necessidade de idade e critérios de aplicação que o front consiga apresentar. O backend também deve aplicar essas regras.
- Mantenha o catálogo e o motor de cálculo ligados à mesma definição versionada; não replique regras divergentes em DTOs e serviços.
- Se a validação científica estiver pendente, exponha essa situação e indisponibilidade do cálculo, sem publicar fórmulas inventadas ou permitir publicação baseada nelas.

## Aceite

Consulta permite montar o formulário correto para cada protocolo/sexo e distinguir equações validadas de pendentes.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
