---
name: jf-anthropometry-back12-student-access
description: "Implementar consultas de avaliação antropométrica no app Foltz (BACK-12): última publicação, histórico, detalhes e PDF, identificando o aluno pelo token e impedindo acesso a terceiros."
---

# BACK-12 - Consultas do aluno

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-10 e contratos de leitura BACK-01.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Forneça resumo da última avaliação publicada, histórico paginado, detalhe de avaliação/versão e acesso ao PDF. Escolha a última por data da avaliação, com desempate definido, e não apenas por data de publicação.
- Identifique o aluno pela autenticação verificada. Não permita trocar de aluno por parâmetro; valide propriedade para cada ID de avaliação e documento solicitado.
- Exclua rascunhos e versões finalizadas ainda não publicadas de todas as respostas do aluno, inclusive evolução e URLs de PDF.
- Retorne protocolo/versão, unidades, resultados, medidas e parecer nos DTOs necessários às abas Resumo, Histórico e Evolução; não exponha entidades inteiras com relações pessoais desnecessárias.
- Teste tokens ausentes/inválidos, aluno sem avaliações, histórico publicado, acesso a IDs de terceiros e documentos não publicados.

## Aceite

Aluno acessa apenas suas avaliações publicadas e seus documentos; resumo e histórico têm ordenação consistente e não vazam versões internas.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
