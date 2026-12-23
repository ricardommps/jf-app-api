# Atividades Garmin e finalização da corrida

Backend da importação de atividades, busca por data dentro do treino selecionado e finalização. O fluxo de recebimento por compartilhamento foi removido. Esta entrega não envia treinos prescritos à Garmin.

## Ativação

1. Aplicar `CreateGarminActivities1797494400000` depois da migration de conexão, antes de publicar o código. A aplicação não roda migrations automaticamente. Esta alteração de busca por data não cria migration nova; pressupõe as migrations Garmin existentes.
2. Publicar a API. Não há novas variáveis: usa `GARMIN_TOKEN_ENCRYPTION_KEY` e `GARMIN_WEBHOOK_SECRET` já configuradas.
3. Em API Tools Garmin cadastrar **POST** `https://jf-app-api.vercel.app/api/v2/garmin/webhooks/SEU_SEGREDO/activities` para `activities`, `activityDetails`, `manuallyUpdatedActivities` e `activityFiles` (FIT). Manter notificações de consentimento em `/garmin/webhooks/SEU_SEGREDO`.
4. Configurar um agendador externo para fazer **POST** em `/api/v2/garmin/webhooks/SEU_SEGREDO/process-files`, por exemplo a cada minuto. Esse endpoint não deve ser cadastrado como webhook Garmin. Cada chamada processa no máximo dois arquivos; ajustar a frequência ao volume. Não colocar o segredo no Git ou logs. Sem esse agendador, cada notificação nova também tenta processar pendências, mas não há garantia de nova tentativa automática após o último evento.

O HTTP200 do webhook ocorre após persistir os eventos. Downloads usam `waitUntil` na Vercel, com fila durável PostgreSQL, leases e cinco tentativas. O processo drena até dois arquivos por invocação e limita a 45 tentativas/minuto entre instâncias. Callback expira localmente em 23h (Garmin disponibiliza por 24h, com download de uso único). O arquivo cifrado é guardado antes da leitura e apagado após sucesso, erro definitivo ou revogação. Uma queda entre o download e a persistência ainda pode perder aquele FIT: retorna indisponível sem inventar PSE; métricas JSON continuam utilizáveis.

Starter recebe atividades novas por push. Não busca histórico nem baixa páginas públicas Garmin. Uma alteração manual sem `activityId` só é aplicada se o `summaryId` já for conhecido; não aproxima por data/distância.

## Fluxo do app

Todos os endpoints abaixo exigem JWT de aluno. O backend obtém `customer.id` do JWT verificado; não aceita um customerId no body.

1. `POST /api/v2/garmin/activities/match`

```json
{"workoutId":"aaaaaaaa-1111-4111-8111-111111111111","workoutSource":"workouts","outdoor":false,"page":1,"pageSize":30}
```

Confere a propriedade/visibilidade do treino. Busca as corridas disponíveis na data principal (`date_published`) e somente sem resultados nela usa `workout_date_other`. Com `executionDate: "2026-12-16"`, consulta exclusivamente esse dia. Compara o dia local Garmin (`activity_date`), não a data UTC. Outdoor filtra corrida de rua, trilha, pista e ultracorrida; Indoor inclui esteira, corrida indoor e virtual.

A resposta contém `items,total,page,pageSize,matchedDate,primaryDate,alternativeDate,workoutSource,connected`. Exige seleção no app quando `total > 1`. Atividades já associadas a uma finalização são excluídas. Um treino com finalização anterior não recebe sugestão automática, mantendo a finalização manual existente.

Sem conexão/permissão, sem correspondência ou com erro de consulta, o app permite preenchimento manual. Os antigos endpoints `/activities/resolve` e `/activities/{id}/candidates` foram removidos. Publicar a API atualizada antes de distribuir o novo app.

2. `activity.prefill` contém nomes e formatos do formulário atual: `distanceInMeters` historicamente significa **km × 100**, `paceInSeconds` representa **MMSS**, `durationInSeconds` segundos. Já `activity.metrics` usa SI: metros, segundos, segundos/km, bpm, passos/minuto. Não converter duas vezes. `prefill.executionDay` é o instante real da atividade, `date` a data local; preservar a diferença em atividades perto da meia-noite.

3. `POST /api/v2/garmin/activities/{id}/finalize`

```json
{
  "workoutId":"aaaaaaaa-1111-4111-8111-111111111111",
  "workoutSource":"workouts",
  "executionDate":"2026-12-16",
  "outdoor":false,
  "rpe":6.5,
  "comments":"Comentário informado pelo aluno",
  "distanceMeters":10000,
  "timerSeconds":3000,
  "paceSecondsPerKm":300
}
```

`executionDate` enviado pelo novo app deve coincidir com o dia local da atividade. A finalização guarda esse dia no mesmo formato de calendário usado pelo formulário manual; o instante exato continua na atividade Garmin. Permite ao aluno selecionar uma data diferente do agendamento sem alterar as datas previstas. O backend revalida a permissão Garmin e preserva os campos do formulário Indoor (`intensities`, `unitMeasurement`, aquecimento/desaquecimento).

`workoutSource` é `workouts` (UUID atual) ou `workout` (ID numérico legado, enviado como string). Campos editáveis são opcionais: omitido usa Garmin, `null` limpa o campo, zero explícito é preservado. Comentários são opcionais. A transação salva finalização e comentário e marca o treino como finalizado. Após confirmar a transação, reutiliza o serviço existente para notificar o professor quando não há pendências de corrida, com a mesma regra da finalização manual. Uma mesma atividade só pode finalizar um treino; repetir o mesmo vínculo devolve o mesmo `finishedId` sem sobrescrever edições. Conflitos retornam 409. A API genérica `/finished` não aceita criar vínculos Garmin.

`GET /api/v2/garmin/activities` lista as atividades próprias, com paginação até 100 por página. `GET /activities/{id}` consulta uma atividade. Nenhuma resposta inclui tokens, callback de download ou arquivo bruto.

## PSE e sensação

Activity API JSON 2.1 não documenta PSE/comentários. O FIT pode conter `session.workout_rpe` (Borg CR10 multiplicado por dez): `70` vira `7`, `65` vira `6,5`, `0` permanece zero. Ausência/sentinela inválida vira `null`. Não inferir PSE pela frequência cardíaca. `workout_feel` é sensação 0–100 e permanece separado; não é um comentário nem substitui a PSE. Disponibilidade depende do relógio e do arquivo fornecido.

`recordedRpe` preserva o valor Garmin; `rpe` da finalização pode ser alterado pelo aluno. Um FIT recebido depois da finalização atualiza a atividade, sem reescrever a PSE já confirmada. Comentário textual segue informado pelo aluno.

O decoder rejeita CRC inválido, arquivo acima de 4MiB, sessão não corrida, múltiplas sessões e divergência de início superior a um minuto. Faz download somente de HTTPS `apis.garmin.com/wellness-api/rest/activityFile`, com `Authorization: Bearer` do usuário Garmin, sem redirects ou credenciais Foltz. O token da query do callback não substitui o access token OAuth. Revogação remove credenciais de jobs pendentes e impede novos downloads; não declara excluir o histórico já confirmado.

Exibir atribuição Garmin e dispositivo quando disponível. Não enviar payloads, métricas reais, tokens ou URLs secretas a IA, logs de erro ou Sentry. Todos os testes usam dados sintéticos.

## Verificação

```sh
GARMIN_DB_TEST=1 npx jest src/garmin src/documentation/swagger.spec.ts --runInBand
npm run build
```

Os testes PostgreSQL exigem host local, criam schema temporário e copiam somente a estrutura de tabelas existentes. Sequências são isoladas. Não alteram registros ou sequências dos alunos. Swagger: `/api/v2/docs`, contrato `/api/v2/garmin/docs-json`.

## Checagem da publicação do fluxo por data

Após publicar, executar `node scripts/check-garmin-deployment.cjs https://jf-app-api.vercel.app`. A checagem é somente de leitura: confere o contrato OpenAPI e espera 401/403 ao chamar `/activities/match` sem credenciais. Um 404 não é aceitável: significa que o fluxo por data ainda não está publicado. A existência dos webhooks e de linhas em `garmin_activities` não comprova que esta rota está disponível. Não usar tokens de alunos em logs ou no script.

Uma corrida com resumo JSON recebido já pode preencher distância, tempo, pace e link mesmo se o FIT está em `pending` ou `retry`. Esses estados podem deixar PSE e métricas exclusivas do arquivo indisponíveis, mas não bloqueiam a busca por data. A validação local cobre essa situação sem utilizar dados de alunos.

## Recuperação de FIT pendente

O download usa `GarminService.getValidAccessToken` para renovar o token quando necessário, somente após validar o destino Garmin. Nunca enviar token Foltz, logar URL de callback, cabeçalhos ou resposta do provedor. Um arquivo já baixado é reutilizado sem novo download nem nova consulta OAuth. Os códigos `GARMIN_FILE_HTTP_401`, `GARMIN_FILE_TOKEN_FAILED`, `GARMIN_FILE_DOWNLOAD_FAILED`, `GARMIN_FILE_PERSIST_FAILED`, `GARMIN_FILE_DECODE_FAILED` e `GARMIN_FILE_SAVE_RESULT_FAILED` distinguem as etapas sem dados sensíveis.

A busca `/activities/match` também agenda, em segundo plano, até dois jobs elegíveis somente do aluno autenticado; isso inclui alunos cujo treino já foi finalizado. Mantém o limite de tentativas, `retry_at`, lease e rate limit. O agendador externo continua necessário para processar sem depender de o aluno abrir o app. A correção não requer migration nem novas variáveis. Após publicar, uma consulta do aluno ou o endpoint já existente de `process-files` permite tentar novamente callbacks ainda válidos. Não redefinir tentativas nem inventar autoavaliações; callbacks expirados ou usados podem precisar de reenvio pela ferramenta Garmin.
