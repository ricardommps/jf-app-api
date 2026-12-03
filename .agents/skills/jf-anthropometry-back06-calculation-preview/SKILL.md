---
name: jf-anthropometry-back06-calculation-preview
description: "Criar o endpoint de prévia da avaliação antropométrica Foltz (BACK-06), usado para recalcular resultados durante o preenchimento sem salvar ou publicar uma avaliação."
---

# BACK-06 - Prévia dos resultados

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Contratos BACK-01 e motor BACK-05; use o catálogo BACK-04.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Receba as entradas e use exatamente o mesmo motor da finalização. Valide o acesso do profissional ao aluno quando o contrato receber um aluno.
- Retorne indicadores disponíveis, unidades, protocolo/versão, campos faltantes e erros estruturados por campo.
- Calcule os indicadores independentes que já tenham entradas suficientes; não invente composição corporal quando o protocolo estiver pendente ou faltar dobra obrigatória.
- Não persista avaliação, gere PDF ou envie notificações nesta operação. Mantenha a resposta determinística para a mesma entrada e versão.
- Diferencie dados parciais esperados de entradas inválidas conforme o contrato, e documente exemplos para atualização do formulário.

## Aceite

Front recebe resultados parciais e pendências sem efeitos de publicação, usando as mesmas regras dos resultados definitivos.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
