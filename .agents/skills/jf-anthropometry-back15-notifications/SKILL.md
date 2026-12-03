---
name: jf-anthropometry-back15-notifications
description: "Implementar a task opcional BACK-15 de notificações de avaliação antropométrica publicada da Foltz, quando solicitada. Use para evento de publicação e payload; não para classificar avaliações como feedback ou notificar rascunhos."
---

# BACK-15 - Notificação de publicação (opcional)

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Publicação BACK-10 concluída e inclusão explícita desta funcionalidade no escopo da solicitação.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Integre ao serviço de notificações V2 existente com tipo próprio, por exemplo anthropometric-assessment, e metadados de avaliação/versão. Não use feedback, variantes de feedback nem metadados de pacotes.
- Notifique somente após publicação concluída com PDF pronto, direcionando exclusivamente ao aluno da avaliação.
- Defina uma chave de deduplicação por avaliação/versão/evento e persista a prevenção de duplicatas para retentativas.
- Falha na entrega de push não deve desfazer uma publicação válida; use recuperação e registro de falha proporcionais à arquitetura existente.
- Planeje a rota de abertura como contrato com o app e não invente uma rota já funcional. Preserve o bloqueio de push local e teste o transporte com mocks, sem enviar mensagens reais aos alunos.

## Aceite

Evento de publicação gera uma única notificação do tipo próprio para o destinatário correto; rascunhos e retentativas não geram avisos duplicados.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
