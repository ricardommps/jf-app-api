---
name: jf-anthropometry-back14-integration
description: "Documentar e validar a integração do backend antropométrico Foltz (BACK-14), cobrindo contratos Swagger, testes de referência, autorização, transições, PDF e consultas de evolução."
---

# BACK-14 - Documentação e integração

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Funcionalidades pertinentes das BACK-01 a BACK-13; valide o que estiver implementado e informe o restante.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Documente as rotas reais, exemplos sintéticos, unidades, precisão, estados, versões, erros por campo e contratos de publicação/documento.
- Verifique testes de referência por protocolo/sexo aprovado; não substitua validação científica por testes que apenas repetem a implementação.
- Execute cenários integrados de rascunho, prévia, finalização, PDF, publicação e consulta pelo aluno, incluindo falhas, revisões, repetição de operações e conflitos.
- Inclua tentativas de acesso a outros alunos/rascunhos e comparações de protocolos incompatíveis. Use banco de teste e documentos sintéticos para as verificações.
- Confira build, migrations e compatibilidade de implantação. Registre o que foi executado, limitações reais e comandos necessários ao deploy, sem apresentar etapas não executadas como validadas.

## Aceite

Documentação corresponde ao código; fluxo e falhas relevantes estão verificados; equações pendentes e requisitos ausentes ficam identificados.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
