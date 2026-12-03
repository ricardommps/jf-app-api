---
name: jf-anthropometry-back11-admin-history
description: "Implementar histórico administrativo de avaliações antropométricas Foltz (BACK-11), com detalhes, filtros e paginação por aluno, respeitando o vínculo do profissional."
---

# BACK-11 - Histórico administrativo

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-03 e BACK-07; contratos BACK-01.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Disponibilize listagem e detalhes para o profissional autorizado, incluindo estados, datas, versões, resultados resumidos e disponibilidade do PDF.
- Filtre por aluno, período da avaliação, status e protocolo. Ordene de modo determinístico por data da avaliação e desempate por ID/versão; não confunda com data de publicação.
- Faça paginação e limite de resultados conforme as convenções do projeto. Evite carregar todas as medições em cada item de uma lista resumida.
- Valide autorização antes de retornar dados de um aluno ou versão; perfil administrativo isolado não substitui verificação do vínculo.
- Separe este contrato das consultas do aluno: o painel pode consultar rascunhos, mas o app não.

## Aceite

Histórico paginado com filtros corretos, detalhamento por versão e ausência de dados de alunos sem vínculo autorizado.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
