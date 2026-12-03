---
name: jf-anthropometry-back07-drafts
description: "Implementar criação, consulta e edição de rascunhos antropométricos Foltz (BACK-07), incluindo medidas, protocolo e parecer, com controle de acesso e concorrência."
---

# BACK-07 - Rascunhos

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Contratos BACK-01, schema BACK-03 e catálogo BACK-04.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Salve dados básicos, perimetria, dobras extras e interpretação/conclusão com preenchimento incompleto permitido no rascunho.
- Valide tipos e unidades das medidas presentes, diferenciando limpar um campo de omiti-lo no PATCH. Dados incompletos não autorizam valores inválidos.
- Verifique o vínculo do profissional com o aluno a cada operação, não apenas o perfil do token. O avaliador vem da identidade autenticada.
- Salve alterações relacionadas de forma consistente e implemente controle de versão/conflito para evitar perda de edições simultâneas.
- Rascunhos não aparecem nas consultas do aluno nem geram publicação/notificações. Não estenda edição direta a versões já publicadas.

## Aceite

Rascunhos podem ser retomados sem perda de medidas, ficam restritos ao profissional autorizado e detectam conflitos de edição.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
