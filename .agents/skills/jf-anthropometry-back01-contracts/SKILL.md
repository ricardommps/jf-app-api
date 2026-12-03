---
name: jf-anthropometry-back01-contracts
description: "Definir ou revisar os contratos de API e regras da Avaliação Antropométrica V2 da Foltz (BACK-01). Use para especificação de campos, unidades, estados e respostas; não para implementar todos os serviços."
---

# BACK-01 - Contratos e regras

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Documento V2 e estado atual da API.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Inspecione DTOs, entidades, autenticação e convenções de Swagger no repositório. Defina um módulo próprio atendendo painel e app.
- Especifique aluno, avaliador, data, nascimento e sexo utilizado na equação, peso, altura, perimetrias e nove dobras. Separe lados e braços contraídos/relaxados. Escolha unidades canônicas e precisão; diferencie ausência de zero.
- Defina rascunho, finalizada e publicada, prévia sem persistência, histórico, PDF e evolução. Especifique erros por campo, paginação, datas e diferenças em pontos percentuais.
- Registre que os quatro protocolos são Jackson & Pollock 3/7, Guedes e Petroski, com versões e critérios por sexo/idade. Fórmulas e classificações continuam pendentes até validação profissional.
- Entregue contratos revisáveis, exemplos sintéticos e decisões pendentes. Esta task define interfaces; não desenvolve automaticamente as demais tasks.

## Aceite

Contratos cobrem cadastro, prévia, finalização, publicação, documentos e consultas administrativas/do aluno sem decisões científicas inventadas.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
