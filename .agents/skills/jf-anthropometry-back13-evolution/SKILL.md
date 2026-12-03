---
name: jf-anthropometry-back13-evolution
description: "Implementar evolução e comparações antropométricas Foltz (BACK-13), com séries por período/indicador, unidades, protocolo e versão, para painel e app."
---

# BACK-13 - Evolução e comparações

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

BACK-03 e BACK-05; consultas/autorização BACK-11 e BACK-12.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Retorne pontos por data da avaliação, valor, unidade e identificação do protocolo/versão para peso, composição corporal, perimetrias, IMC, RCQ e RCA.
- Suporte período, indicador e comparação de duas ou mais avaliações. Datas iguais e versões exigem regra de desempate para não duplicar uma medição histórica no gráfico.
- Para percentual de gordura e resultados derivados, sinalize ou separe métodos e versões incompatíveis. Medidas diretas podem ser comparadas independentemente do protocolo.
- Diferencie diferença absoluta, variação relativa e pontos percentuais: 15,2% para 11,3% representa -3,9 p.p. Não una valores ausentes por zero nem divida por base zero.
- Aplique o mesmo escopo de acesso das consultas de origem: aluno vê só suas publicações; painel respeita o vínculo do profissional. Entregue dados, não gráficos renderizados como fonte primária.

## Aceite

Séries cronológicas e comparações matematicamente corretas, com ausências e incompatibilidades explícitas e sem vazamento de rascunhos para o aluno.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
