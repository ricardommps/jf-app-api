# BACK-15 - Notificação de avaliação publicada

Funcionalidade opcional explicitamente solicitada. Integra os registros existentes
em notifications, a leitura/formatação V2 em NotificationService e o transporte
existente FirebaseService/Expo. Não adiciona endpoints de envio público ou telas.
Não importa o NotificationModule inteiro para o módulo clínico, evitando dependências
circulares com CustomerModule/UserModule; usa o mesmo NotificationEntity e o
FirebaseService já registrado no AppModule através de um adaptador tardio ModuleRef.

## Evento, destinatário e contrato V2

Somente a transição efetiva finalized -> published, já validada com PDF pronto,
persiste uma notificação e uma outbox na mesma transação. Se essa transação falha,
ambas são revertidas e nenhum transporte é chamado. Registro interno só fica
visível a outras conexões após commit; o teste de envio confere isso com PostgreSQL.
Push é tentado após o commit e aguardado com limite próprio de5 segundos. Falha nessa
fase nunca desfaz publicação válida nem muda seu retorno HTTP200.

Tipo: anthropometric-assessment. Variante: anthropometric-assessment-published.
Destinatário: customer.id da avaliação exclusivamente em recipient_id;
recipient_user_id=null. Título: Avaliação disponível. Conteúdo: Sua avaliação
antropométrica já está disponível. Sem medidas, nomes, resultados, tokens ou URLs
privadas no aviso/push. Não é feedback, treino, financeiro ou pacote de aulas.

O aluno recebe o item pela rota existente GET `/api/v2/notification/v2`, que filtra
seu recipient_id. Os endpoints V2 de leitura/marcação permanecem os existentes.
As permissões administrativas legadas desses endpoints não foram ampliadas; o
acesso ao conteúdo clínico continua exigindo autorização nas rotas da BACK-12.
APIs genéricas de criação/envio/edição recusam o tipo reservado e não permitem
retargetar um item desse tipo. Marcar como lida e excluir são permitidos.

Metadata do produtor, também documentada no OpenAPI1.12.0:

```json
{
  "event":"assessment-published",
  "assessmentId":1,
  "assessmentVersion":1,
  "publicationEventId":"00000000-0000-4000-8000-000000000001",
  "referenceDate":"2026-10-15",
  "icon":"notification",
  "actionLabel":"Marcar como lida",
  "actionKind":"mark-as-read",
  "openingContract":{
    "status":"pending-app-support",
    "resourcePath":"/api/v2/anthropometry/me/assessments/1"
  }
}
```

link/navigation são null, sem jfapp:// inventado. A inspeção do app confirmou que
a navegação V2 atual não contém tela de avaliação antropométrica. A ação funcional
hoje é marcar como lida, com ícone genérico existente. openingContract declara o
recurso autenticado do backend, não uma rota implementada do app. O futuro cliente
precisa tratar tipo/variante, abrir sua tela, consultar esse recurso com JWT e
conferir a versão atualmente visível. Não deve usar o evento para acessar versão
oculta: a BACK-12 continua bloqueando histórico substituído.

O push usa title/body genéricos e data.params JSON com type/event/assessmentId/
assessmentVersion/publicationEventId/notificationId, sem screen/url falsos. A
abertura direta da avaliação pelo push fica pendente da implementação do app.
Nenhum arquivo do jfapp foi modificado nesta task.

## Deduplicação durável

Chave `anthropometry:<assessmentId>:v<version>:published`, única e persistida em
anthropometry_notification_outbox, também com assessment_version_id único.
A reserva e gravação usam lock transacional; não há insert duplicado no replay.
A outbox mantém sua identidade mesmo quando o item notifications é excluído
(FK SET NULL), impedindo que replay recrie o aviso. Exclusão da outbox é bloqueada
por trigger; não compartilha a retenção temporária de24h de Idempotency-Key.

Replay da publicação, chave nova, chamadas concorrentes ou expiração do ledger
não duplicam item/evento/dispatch. Reabrir não notifica. Uma nova versão só recebe
outro aviso quando efetivamente publicada. Draft, preview, finalize e PDF/retry
não criam evento. Sem backfill de versões publicadas antes da feature: replay de
publicação histórica sem evento não cria notificações retroativas.

## Entrega e recuperação

Estados da outbox:

| Estado | Significado e recuperação |
| --- | --- |
| pending |Publicação/evento confirmados, ainda sem tentativa; replay de publish pode retomar |
| sending |Claim exclusivo com lease20s, até3 tentativas de preparação |
| sent |Transporte retornou200; aceitação, não comprovante de leitura/entrega no dispositivo |
| failed |Falha anterior à fronteira de envio; replay autorizado pode retentar até3 vezes |
| suppressed |Push bloqueado, sem dispositivos, aviso lido/excluído ou publicação substituída; não reenviar |
| uncertain |Envio já iniciado com resultado desconhecido; não reenviar automaticamente |

A publicação atual já concluída pode ser repetida pela rota publish, com JWT do
profissional vinculado, Idempotency-Key e expectedRevision: a idempotência da
versão é mantida e somente o evento existente é consultado. Não é necessário
endpoint novo de retry ou scheduler para esta arquitetura. Nenhum GET dispara push.
Sem nova chamada após interrupção, um pending não é processado por worker automático;
o item interno, porém, já está disponível ao aluno pela leitura V2.

Antes do transporte, confere publicação ainda visível, destinatário/tipo corretos,
item não lido e política de push. Claim expirado sem dispatch_started_at pode ser
retomado. FirebaseService recebe callback opcional beforeDispatch (os chamadores
antigos continuam com2 argumentos), aguardado imediatamente antes do Expo enviar.
O callback valida token/lease/estado e persiste dispatch_started_at. Tarefa antiga
que retomar após timeout/substituição do claim é impedida de enviar.

Se houver exceção/timeout depois dessa fronteira, ou claim expirado com envio já
iniciado, registra uncertain/PUSH_OUTCOME_UNKNOWN e não repete o transporte.
Isso evita reenviar cegamente quando a confirmação foi perdida. Não é promessa de
exactly-once no dispositivo: Expo/rede podem ter resultado externo desconhecido.
A garantia persistente é um item V2 por evento e nenhuma repetição automática após
cruzar a fronteira de envio. O aluno ainda tem o aviso na caixa do app.

Falha segura antes da fronteira registra PUSH_PREPARATION_FAILED; máximo3 tentativas.
Depois disso mantém failed para diagnóstico, sem loop infinito. Códigos de supressão:
PUSH_DISABLED, NO_DEVICE_TOKENS, PUBLICATION_SUPERSEDED, NOTIFICATION_ALREADY_READ,
NOTIFICATION_UNAVAILABLE. Falha de banco após o commit é capturada e registrada com
mensagem genérica; evento permanece para consulta/retomada conforme a fronteira.
Nenhum erro bruto do transporte/credencial é gravado em metadata ou retornado ao aluno.

Consulta operacional somente leitura, sem expor conteúdo clínico:

```sql
SELECT id,event_key,push_status,attempts,error_code,claim_until,dispatch_started_at,completed_at
FROM anthropometry_notification_outbox
WHERE push_status IN ('pending','sending','failed','uncertain')
ORDER BY created_at;
```

Não apagar eventos ou zerar dispatch_started_at para forçar reenvio. O trigger
preserva essa fronteira; uncertain requer diagnóstico do transporte, sem retry
automático inseguro. Eventos sent/suppressed/uncertain não voltam a enviar por replay.

## Bloqueio local e preferências

Foi preservada e compartilhada a política existente: DISABLE_PUSH_NOTIFICATIONS=true,
NODE_ENV development/local/test, ou ENV_FILE_PATH terminando em .env.development.local.
A outbox verifica antes de acessar o adaptador; o FirebaseService mantém a mesma
barreira antes de consultar tokens. O item V2 é persistido mesmo com push local
bloqueado, com status suppressed/PUSH_DISABLED e attempts0. Não há preferências
individuais de push no CustomerEntity/fluxo atual para reaproveitar ou inventar.

## Migration e implantação

Nova migration1793657200000-CreateAnthropometryNotificationOutbox, após BACK-03/07/09.
Exige notifications V2 existente, inclusive recipient_user_id/metadata/link nullable
(migrations legadas1762873200000/1785000000000). Verifica as colunas requeridas
antes de criar a tabela, com erro explícito se faltarem. Não altera tabelas antigas
nem insere notificações retroativas. O down remove somente outbox/trigger/função;
notificações já criadas permanecem na caixa, sem mecanismo de retry até reaplicar.

Aplicar migrations no pipeline antes de habilitar esta versão da API, usando os
comandos compilados de [integration.md](integration.md). migration:run aplica todas
as pendentes; conferir destino e migration:show. Não aplicar esta etapa no banco do
app durante testes. A publicação passa a depender da gravação transacional do
evento: falha nessa gravação antes do commit faz rollback, diferente da falha de
entrega do push depois do commit, que preserva published.

## Validação e limites

Testes HTTP/JWT/PostgreSQL com publicação e outbox reais, listagem/formatação V2
real, Firebase/Expo transportados somente por mocks. Cobre destinatário correto,
visibilidade após commit, concorrência, TTL da chave, falhas/retentativas, fencing,
claims expirados, estados incertos, local/política, ausência de dispositivos,
marcação/exclusão, nova versão, item antigo e proteção contra criação/retarget.
Testes Firebase verificam ordem do callback e bloqueio de Expo quando ele rejeita.
A cadeia de4 migrations também é aplicada/revertida/reaplicada via executor TypeORM.

As suítes anteriores isolam o novo produtor por mock; esta suíte específica faz a
integração real da persistência e leitura V2, sempre sem enviar a alunos reais.
Protocolos científicos reais continuam pendentes; fixtures positivas são artificiais.
Não foram executados deploy Vercel, migração no banco do app, push real, comprovante
Expo de dispositivo ou navegação da futura tela do aluno.

Resultado em02/11/2026:387 testes passaram em21 suítes, incluindo19 cenários de
notificações V2/outbox e os testes Firebase com mocks. TypeScript, build, lint dos
arquivos alterados/módulo, contratos OpenAPI e diff --check passaram. As quatro
migrations foram aplicadas/revertidas/reaplicadas no banco descartável; dependência
de metadata V2 ausente também foi testada. Claim expirado na terceira preparação
é encerrado como failed, sem deixar sending indefinidamente. Nenhum push real ou
migration no banco do app; cluster de testes encerrado ao concluir.
