---
name: jf-anthropometry-back03-database
description: "Criar entidades TypeORM e migrations PostgreSQL para avaliações antropométricas da Foltz (BACK-03). Use para persistência de avaliações, medidas, resultados e PDFs; não para alterar o domínio de pacotes."
---

# BACK-03 - Banco e migrations

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Contratos BACK-01; confira como as migrations atuais são carregadas.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Modele avaliação, medições individuais, resultados versionados e documentos. Preserve aluno, autor, data da avaliação e dados pessoais relevantes à equação como fotografia daquele momento.
- Registre protocolo e versão, dados de entrada, resultados, parecer e estado de publicação. Avaliações antigas não devem mudar quando o perfil ou fórmulas forem atualizados.
- Use precisão decimal e unidades documentadas. Meça cintura separada de abdômen, lados direito/esquerdo e condições contraído/relaxado.
- Adicione índices por aluno/data/status, restrições e controle de versão para concorrência. Defina exclusão e integridade preservando o histórico publicado.
- Prepare migrations compatíveis com o padrão do repositório e verifique em banco de teste. O projeto não executa migrations automaticamente ao iniciar; confira a configuração atual antes de orientar o deploy.

## Aceite

Schema persiste cada medida e sua unidade, histórico e documento por versão, com migrations verificadas e sem depender de gráficos prontos como fonte dos dados.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
