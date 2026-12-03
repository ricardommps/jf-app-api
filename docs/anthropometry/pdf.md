> Atualização de 02/12/2026: regras e estado atual em [clinical-implementation.md](clinical-implementation.md). As entregas e pendências descritas abaixo registram o estado histórico de cada BACK.

# BACK-09 - PDF privado da avaliação

Implementação: PDFKit 0.17.2, modelo `foltz-anthropometry-1`, fontes Noto Sans
regular/negrito com licença OFL nos assets. Sem navegador, Python ou downloads
em runtime. Nest copia os assets para dist/src; Vercel inclui os mesmos assets no
entrypoint TypeScript. Deploy atual limita a invocação a 30 segundos.

## Fonte e conteúdo

O relatório lê exclusivamente a versão consolidada, medidas, oito resultados e
snapshot científico gravados pela BACK-08. Não consulta catálogo vigente, perfis
atuais ou motor de cálculo. Campos: identificação, data/nascimento/idade, sexo da
equação, peso/altura, protocolo/versão, resultados/unidades, perimetria, nove
dobras, observações, parecer, conclusão, métodos e referências. Medida opcional
ausente aparece como Não aferido, nunca como zero. Apenas arredondamento de
apresentação compartilhado com a API. Não atribui nova classificação clínica.

Snapshot incompleto impede a criação do documento (422 INCOMPLETE_ASSESSMENT).
Protocolos reais continuam pendentes de validação científica; nenhum foi liberado
por esta task. Exemplos e cálculos positivos dos testes são artificiais.

## Persistência e operação

Aplicar a migration `1793653600000-CreateAnthropometryPdfFiles` após BACK-03/07.
Esta task a valida em PostgreSQL descartável; não a aplica no banco do app.
Não modificar migrations já executadas para adicionar armazenamento.

`anthropometric_documents` continua sendo a identidade/estado, com unicidade por
versão e template imutável. A nova tabela `anthropometry_pdf_files` armazena bytes
privados bytea, hash da fonte consolidada e claim/lease de execução. Não existe
URL pública, bucket ou credencial nova. O provider interno é postgres e a chave
é o UUID opaco do documento; esses campos não saem nas respostas. A tabela é
acessada por SQL parametrizado, sem SELECT de bytes nos detalhes/listagens.
O armazenamento aumenta o volume do banco e dos backups; a interface de download
pode ser mantida numa migração futura para object storage privado.

Limites: 2 MiB por arquivo, 20 páginas e verificação de duração no renderizador.
O lease dura 20 segundos. O relatório é textual e não carrega imagens externas.
Datas de metadados vêm de finalizedAt; ordem de campos/resultados, fontes e modelo
são fixos. Mesma fonte/modelo/dependências produzem bytes iguais (testado). Arquivo
pronto é servido dos bytes gravados, mesmo com mudança futura de renderizador.
Template antigo não disponível falha com TEMPLATE_UNAVAILABLE e não troca de
modelo silenciosamente. Alteração do template exige novo identificador e manter
renderizador antigo enquanto houver jobs pendentes desse modelo.

## Fluxo HTTP

Base: `/api/v2/anthropometry/assessments/:id/versions/:version`.

1. Profissional solicita POST `pdf/retry`, `{expectedRevision: 2}`, Bearer e
   Idempotency-Key. Somente finalized/published; valida vínculo e snapshot.
2. Commit do pending e da resposta idempotente antes da renderização. A invocação
   aguarda a tentativa; não cria Promise solta dependente de servidor permanente.
   HTTP 202 retorna o resumo aceito, que pode ainda indicar pending.
3. GET `pdf` retorna estado mais recente e downloadPath quando ready.
4. GET `pdf/file` com Bearer retorna application/pdf, attachment e no-store.
   Aluno só lê sua própria versão published+visível. Ausente/estrangeira:404.
   Sem arquivo pronto:409. Conteúdo ausente/integridade inválida:503.

GET de status é somente leitura. A geração não publica nem envia notificação.
Finalização/reabertura não criam arquivo automaticamente. Rotas `/me` e a ação de
publicar pertencem à BACK-12 e [BACK-10](publication.md), respectivamente.
A publicação já está implementada; o endpoint versionado aplica a autorização
por aluno para futuras versões publicadas.

## Falhas, concorrência e retomada

Documento/arquivo têm identidade única. Um claim token com lease impede tentativas
simultâneas; locks seguem versão/documento/arquivo. Renderização fora da transação.
A conclusão valida o token para impedir que worker substituído sobrescreva outro.
Bytes e estado ready são gravados atomicamente. Triggers proíbem sobrescrever ou
excluir bytes prontos, trocar fonte/template/versão e criar PDF sobre rascunho.
SHA-256 e byteSize são conferidos antes de cada download.

Falha de renderização persiste failed com código sanitizado, sem stack/credenciais.
Nova Idempotency-Key faz failed -> pending no mesmo documento/template, incrementa
attempts e tenta novamente. Repetir a chave antiga devolve o resumo original; pode
retomar apenas documento ainda pending, nunca reiniciar failed ou sobrescrever ready.
Chave igual com payload diferente:409. Revisão inválida:409; acesso é validado antes
de recuperar a resposta idempotente. A revisão da avaliação não muda ao gerar PDF.

Se a invocação morrer, o documento permanece pending. Após expirar lease, repetir
POST com chave antiga (ou nova) retoma o mesmo documento. Não há worker/scheduler
contínuo neste deploy: retomada depende de chamada explícita do cliente. GET não
inicia trabalho. Falha de banco na conclusão deixa pending e permite essa retomada.

## Validação

Integração com JWT e PostgreSQL isolado: migration up/down/up, PDF real,
determinismo, histórico, acesso por aluno/vínculo, cache, falha sanitizada,
retentativa, idempotência, concorrência, lease expirado e textos longos em português.
Amostras sintéticas renderizadas e inspecionadas com a skill PDF; sem dados reais.
Execução opt-in: ANTHROPOMETRY_TEST_DATABASE_URL em PostgreSQL local descartável;
ANTHROPOMETRY_PDF_QA_DIR opcional recebe as amostras dos testes.

Referências de implementação: [PDFKit](https://pdfkit.org/docs/getting_started.html),
[fontes](https://pdfkit.org/docs/text.html),
[limites Vercel](https://vercel.com/docs/functions/limitations),
[Noto Sans](https://github.com/notofonts/noto-fonts).

Resultado da execução desta etapa: 218 testes passaram (suíte completa, incluindo
os testes opt-in de PostgreSQL); lint dos arquivos alterados, TypeScript e build
passaram. O renderizador compilado produziu bytes idênticos aos do teste. Inspeção
visual das amostras de 3 e 6 páginas confirmou acentos, unidades, paginação e
ausência de cortes/sobreposições. Referências internas do OpenAPI foram conferidas.
