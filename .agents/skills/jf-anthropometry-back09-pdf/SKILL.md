---
name: jf-anthropometry-back09-pdf
description: "Implementar geração e armazenamento privado de PDFs antropométricos da Foltz (BACK-09), vinculados à versão consolidada da avaliação, incluindo falhas e reprocessamento."
---

# BACK-09 - PDF da avaliação

## Contexto

- Repositório alvo: `/Users/ricardomatta/Documents/Joana/foltz/jf-app-api` (NestJS, TypeORM e PostgreSQL). O caminho antigo `Joana/2025/api/jf-app-api` estava desatualizado; confirme o caminho atual antes de editar.
- Consumidores: `jfassessoria` e `jfapp`, ambos em `/Users/ricardomatta/Documents/Joana/foltz`. O backend `jfassessoria-api` também existe; não duplique a funcionalidade nele por conveniência.
- Fonte de requisitos: V2 da avaliação antropométrica discutida nesta conversa. Se for necessário conferir o documento, o arquivo original estava em `/Users/ricardomatta/Downloads/V2 - Avaliação Antropométrica.pdf`; os dados e telas ilustrativos não aprovam fórmulas científicas.
- Esta skill cobre a task indicada. Pedido de análise continua sendo análise; criação/instalação desta skill não inicia implementação, migrações ou publicação. Preserve as alterações existentes e confira as instruções locais do repositório.

## Pré-requisitos

Schema BACK-03 e avaliação consolidada pela BACK-08; contratos BACK-01.

Confirme a existência dos artefatos necessários; a numeração das tasks não prova que uma dependência foi concluída. Não execute tasks anteriores automaticamente.

## Trabalho desta task

- Gere o relatório a partir do snapshot consolidado: identificação, medidas, dobras, protocolo/versão, resultados, parecer e conclusão. Não recalcule usando fórmulas atuais ao reabrir PDF antigo.
- Verifique o mecanismo de geração compatível com a implantação atual. O serviço Cloudinary existente trata imagens; não presuma que ele já fornece armazenamento privado de PDFs. Confira os limites de execução configurados no deploy.
- Registre versão do modelo, chave privada do arquivo e estado da geração (pendente, pronta, falha). Permita retentativa consistente sem arquivos ou versões duplicados.
- Entregue o PDF após autorização por aluno/profissional, via stream autenticado ou URL temporária apropriada. Separe geração de publicação.
- Aplique a skill PDF disponível ao inspecionar documentos ou validar relatórios. Verifique visualmente paginação, tabelas, acentos e unidades com dados sintéticos. Não use dados pessoais reais nos testes.

## Aceite

Documento legível e reproduzível por versão, acesso privado e recuperação de falhas; nenhum PDF é publicado a partir de dados incompletos.

Ao concluir, descreva as alterações, a validação realizada e as dependências que ainda impedem o aceite.
