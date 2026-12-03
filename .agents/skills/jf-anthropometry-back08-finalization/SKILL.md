---
name: jf-anthropometry-back08-finalization
description: "Implementar finalização, reabertura e versionamento de avaliações antropométricas Foltz (BACK-08). Use para transições de estado e preservação do histórico, sem confundir finalizar com publicar."
---

# BACK-08 - Finalização e versões

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-03, BACK-05 e BACK-07; regras da BACK-01.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Ao finalizar, valide campos obrigatórios, aplicabilidade e estado de aprovação da equação, e recalcule no servidor a partir das medidas salvas.
- Consolide entradas, resultados, protocolo/versão, idade na data e parecer em uma versão consistente. Uma falha não pode deixar finalização parcial.
- Finalização não libera a avaliação ao aluno. Publicação pertence à BACK-10.
- Alterações relevantes invalidam cálculos consolidados e exigem revisão/finalização. Para dados já publicados, preserve o snapshot/documento e gere uma revisão em vez de sobrescrever o histórico.
- Controle repetição da operação e concorrência. Teste transições inválidas, reabertura, atualização de perfil e mudanças futuras no catálogo.

## Aceite

Somente dados válidos geram versão finalizada; revisões não reescrevem resultados nem documentos publicados anteriormente.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
