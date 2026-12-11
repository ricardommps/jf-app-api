> Atualização de 09/12/2026: consultas em lote, filtro last e massa corporal no histórico estão documentados em [mobile-integration.md](mobile-integration.md).

# BACK-12 - Consultas do aluno

Base `/api/v2/anthropometry/me`, apenas papel User. Identidade é o customer.id do
JWT verificado pelo guard existente (confirmado no login de aluno), nunca query,
corpo ou ID de profissional. Admin/Root usam as rotas administrativas e recebem403
nessas rotas. Token ausente, inválido/expirado, tipo de identidade incorreto ou ID
fora do intervalo:403. Customer inexistente:404. Sem publicação:200 null/vazio.

## Rotas e projeções

- GET latest: `{assessment:null}` sem publicação; senão AssessmentStudent completo,
  mesmo DTO do detalhe, com maior assessmentDate e desempates id lógico/versão desc.
- GET assessments: `{items,pagination}` só das publicações visíveis próprias, uma
  versão por avaliação lógica. Query page/pageSize/from/to; defaults1/20, tamanho
  máximo100, page máximo2147483647. Datas civis válidas/inclusivas; ordem igual à
  última. Count conta avaliações lógicas visíveis, não versões internas.
- GET assessments/:id: AssessmentStudent da versão publicada atualmente visível.
- GET assessments/:id/pdf: PdfAccess, status e downloadPath relativo privado.
  downloadUrl/expiresAt=null. Nenhuma geração ou URL pública.
- GET assessments/:id/pdf/file: application/pdf, attachment com ID e versão real
  resolvida. Exige Bearer novamente, confere conteúdo/tamanho/SHA-256. Usa os mesmos
  locks de customer/versão do PDF e da publicação; resolve a versão visível dentro
  da transação, sem janela entre selecionar o ID e reautorizar a versão.

Exemplo de histórico: `/api/v2/anthropometry/me/assessments?page=1&pageSize=20&from=2026-10-01&to=2026-10-31`.

ID ausente, estrangeiro, draft/finalized ou versão sem publicação visível:404.
Nenhuma rota retorna URL/metadados de documento não publicado. Queries extras
(customerId/status/protocol/version/isVisibleToStudent etc.) são rejeitadas com400.
Latest, detalhe e PDF não aceitam query alguma. Não há endpoint para escolher uma
versão oculta. As rotas versionadas de PDF da BACK-09 também continuam exigindo
propriedade + publicação visível para User. Endpoints administrativos rejeitam User.

AssessmentStudent contém identificação mínima do snapshot (aluno e avaliador:
id/nome), data/medidas/sexo/peso/altura em data, idade, resultados/unidades,
protocolo/versões/regras/referências científicas, observações/parecer/conclusão,
PDF e datas finalizedAt/publishedAt previstas no contrato. Sem revision,
reopenReason, isVisibleToStudent, createdAt/updatedAt ou entidades pessoais completas.
O snapshot científico é projetado por campos explícitos; não espalha JSON arbitrário.

Histórico contém apenas resumos de identidade/data/protocolo/resultados/PDF. Não
carrega medidas, textos profissionais ou bytes. Usa lotes restritos à página, sem
N+1. Latest/detalhe e histórico usam REPEATABLE READ: autorização e dados da resposta
são lidos no mesmo snapshot. Mudanças em requisições posteriores são novas leituras.
Campos científicos e resultados são os congelados, sem recálculo ou nova aprovação.
Trocar nomes/peso/altura do cadastro não altera o histórico salvo.

## Publicação e acesso

Durante edição, a publicação anterior permanece visível. Draft e finalized novos
são excluídos de todas as respostas e acessos PDF. Após publicar a substituta, só
ela é retornada; a versão antiga permanece administrativa e não é reativada por
replay. PDF solicitado por rota /me resolve a publicação atual em cada chamada;
se ela mudar entre status e download, o download identifica a versão autorizada
no filename. O conteúdo de versões ocultas não é servido.

Respostas JSON: Cache-Control no-store. Arquivos: private, no-store e nosniff.
A verificação de vínculo profissional não é necessária para o dono ler a própria
publicação; alterar o responsável não transfere a propriedade do aluno. Não há
notificações ou mutações por leitura. Aprovação dos protocolos reais permanece
pendente; esta etapa não habilita equações nem publica automaticamente.

Evolução/comparação estão implementadas na [BACK-13](evolution.md), em rotas
próprias. Aplicam a mesma propriedade/publicação visível. Seus filtros não são
aceitos nas rotas de histórico/detalhe; rascunhos e versões internas ficam excluídos.

## Dependências e validação

Sem nova migration. Usa BACK-03, ledger BACK-07, PDF BACK-09 e publicação BACK-10.
Testes com PostgreSQL local descartável, schema exclusivo, JWT real e fixtures
sintéticas: nenhum dado real ou arquivo .env, nenhuma mutação no banco do app.

Cenários: vazio, draft/finalized com PDF já pronto ainda inacessível, DTOs públicos,
ordenação por avaliação com publicação retroativa, desempate/paginação/período,
editar e substituir publicação, token ausente/inválido/expirado, papéis e IDs
inválidos, tentativa de acesso a terceiros inclusive com mesmo profissional,
queries de identidade/versão, download privado e consultas resumidas limitadas.

Executar `npx jest --runInBand` com ANTHROPOMETRY_TEST_DATABASE_URL apontando para
PostgreSQL local **descartável**. Os testes não usam o banco normal do app.

Validação concluída em 02/11/2026: 303 testes passaram em 15 suítes, incluindo
34 cenários das consultas do aluno. Lint dos arquivos alterados, TypeScript, build,
referências/operationIds/parâmetros do OpenAPI 1.9.0 e diff --check passaram.
Nenhuma migration ou mutação foi executada no banco do app.
