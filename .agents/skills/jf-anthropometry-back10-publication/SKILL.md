---
name: jf-anthropometry-back10-publication
description: "Implementar publicação de avaliações antropométricas Foltz (BACK-10), liberando ao aluno somente versões finalizadas, com cálculos validados e PDF disponível."
---

# BACK-10 - Publicação

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-08 e BACK-09; regras de acesso da BACK-01.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Diferencie estado da avaliação de estado da geração do PDF. Valide versão finalizada, cálculos aprovados e documento pronto antes de torná-la visível.
- Faça a transição de publicação de forma consistente, verificando novamente a versão para evitar publicar um PDF de dados que já foram editados.
- Torne a publicação idempotente: repetir uma chamada não deve duplicar publicação, arquivo ou eventos.
- Em caso de falha do PDF, preserve o estado correto e a possibilidade de retentar. Revisões anteriores permanecem preservadas.
- Não adicione envio de notificações automaticamente; BACK-15 é opcional. Caso já contratado, emita apenas o evento correspondente à publicação efetivamente concluída.

## Aceite

Somente versões finalizadas com PDF pronto aparecem para o aluno; retentativas e concorrência não produzem versões incoerentes.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
