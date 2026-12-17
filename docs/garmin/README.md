# Conexão Garmin

Implementa conexão de contas. A importação de atividades, PSE via FIT e finalização de corrida estão descritas em [Atividades Garmin](activities.md), incluindo a nova migration e configuração dos webhooks. Não conclui treinos automaticamente nem envia treinos prescritos ou agendamentos.

## Configuração e publicação

1. Aplicar a migration `CreateGarminConnections1797408000000` no ambiente desejado com o procedimento normal do projeto. A aplicação não executa migrations automaticamente. Ela cria `garmin_connections` e `garmin_oauth_attempts`; não modifica avaliações nem treinos.
2. Configurar as variáveis indicadas em `environment.example` no arquivo ignorado `.env.development.local` e na Vercel, conforme o ambiente a testar. Credenciais e chaves de criptografia não devem entrar no Git, no app mobile ou em logs.
3. Usar `GARMIN_REDIRECT_URI` exatamente igual ao registrado no portal. Para testar o callback na API local, será necessário registrar e configurar um endereço HTTPS de desenvolvimento acessível ao navegador. O callback de produção não grava conexões no banco local.
4. Publicar a API e cadastrar no API Tools da Garmin a URL `https://jf-app-api.vercel.app/api/v2/garmin/webhooks/SEU_SEGREDO` nos tipos de notificação de desconexão (`deregistrations`) e mudança de permissões (`userPermissionsChange`). A URL é uma credencial e não deve ser publicada ou incluída em logs de monitoramento. A documentação fornecida não define assinatura do payload; nesta entrega o endpoint usa uma URL HTTPS com segredo de alta entropia. Novos domínios podem depender da análise da Garmin.
5. Os tipos de atividade usam outra URL, terminada em `/activities`. Seguir [a configuração de atividades](activities.md) antes de habilitá-los. O endpoint original aceita somente consentimento.
6. Deixar `GARMIN_APP_RETURN_URI` vazio até existir a rota correspondente no aplicativo. Sem essa variável, o callback exibe JSON. Depois, configurar uma URI fixa, por exemplo `jfapp:///garmin`, somente quando essa rota for implementada. URLs recebidas de usuários não são aceitas como destino de retorno.

Swagger em `/api/v2/docs`: selecionar **Garmin — Conexão**. Contrato JSON em `/api/v2/garmin/docs-json`. O contrato antropométrico permanece em `/api/v2/docs-json`.

## Endpoints

Os endpoints do aluno exigem `Authorization: Bearer JWT_DO_ALUNO` (`typeUser=1`). O identificador vem exclusivamente do JWT verificado, e corresponde a `customer.id`. Logins administrativos não podem conectar a conta de outro aluno.

| Método | Endpoint | Uso |
| --- | --- | --- |
| POST | `/api/v2/garmin/connect` | Retorna `{ url, expiresAt }`. Abrir a URL no navegador de autorização. Não recebe body, customerId ou redirectUri. |
| GET | `/api/v2/garmin/callback` | Retorno Garmin com state e code, ou erro de consentimento. |
| GET | `/api/v2/garmin/status` | Consulta estado e permissões locais. Não expõe Garmin user ID ou tokens. |
| POST | `/api/v2/garmin/refresh` | Renova tokens expirados e consulta permissões atuais; devolve apenas o estado. |
| DELETE | `/api/v2/garmin/disconnect` | Revoga registro remoto e remove credenciais e autorizações pendentes locais. |
| POST | `/api/v2/garmin/webhooks/{secret}` | Processa desconexão e mudança de permissões. |

Status de exemplo:

```json
{
  "configured": true,
  "connected": true,
  "status": "connected",
  "permissions": ["ACTIVITY_EXPORT", "WORKOUT_IMPORT"],
  "canImportActivities": true,
  "canExportWorkouts": true,
  "connectedAt": "2026-12-16T12:00:00.000Z",
  "updatedAt": "2026-12-16T12:00:00.000Z"
}
```

`canImportActivities` e `canExportWorkouts` indicam permissões concedidas, não que essas funcionalidades já estejam implementadas. O aluno pode conectar sem conceder ambas as permissões. `reconnect_required` indica credenciais expiradas ou rejeitadas; será necessário iniciar nova autorização. Revogar apenas uma permissão não equivale a desconectar toda a conta.

A desconexão é idempotente. Falha temporária na revogação remota retorna 502 e mantém o vínculo para permitir nova tentativa; eventual token recém-renovado é preservado. Se não houver credenciais válidas para revogar o registro, o vínculo local é removido e `remoteRevoked=false`: orientar o aluno a remover a conexão também nas configurações do Garmin Connect. A remoção do vínculo elimina credenciais de jobs pendentes, mas não exclui atividades e finalizações previamente confirmadas.

## Segurança e execução na Vercel

- PKCE S256 e state aleatórios; banco armazena somente hash do state e verifier criptografado. Prazo de dez minutos; uma nova tentativa substitui a anterior. Autorizações expiradas são inutilizáveis; a tentativa anterior é removida na próxima conexão do mesmo aluno.
- State é consumido em uma transação antes da chamada remota, inclusive quando há falha ou recusa. Callback antigo não restabelece uma conexão após desconexão ou nova tentativa.
- Tokens cifrados com AES-256-GCM, nonce aleatório e contexto autenticado por aluno e tipo de credencial. A chave de criptografia é independente do segredo Garmin e do JWT. Não trocar a chave sem migrar/reconectar os vínculos.
- Uma conta Garmin pode estar vinculada a apenas um aluno. Colisões não transferem o vínculo.
- Travas de linha PostgreSQL coordenam a renovação entre instâncias serverless. O último refresh token recebido substitui o anterior. Há margem de dez minutos na expiração. Não há temporizador em memória ou tarefa que dependa de uma instância permanecer ativa: a renovação é feita sob demanda.
- O serviço `getValidAccessToken` é exclusivamente interno, para as futuras chamadas ao provedor. Não há rota que retorne tokens ao aluno. `POST /refresh` permite validar a renovação sem expor credenciais.
- Os callbacks usam `Cache-Control: no-store` e `Referrer-Policy: no-referrer`. As exceções remotas são sanitizadas; não registrar erros Axios completos, códigos, verificadores, tokens ou payloads Garmin em logs/Sentry.
- Notificações de consentimento atualizam/removem registros em transação. Mudanças de permissões com data anterior à última processada são ignoradas. Desconexão repetida ou usuário desconhecido são aceitos sem criar vínculos.
- As credenciais da organização não devem ser enviadas a terceiros. Dados reais e derivados da Garmin não devem ser fornecidos a ferramentas de IA. Os testes usam dados sintéticos e cliente remoto simulado.

## Validação

```sh
npx jest src/garmin src/documentation/swagger.spec.ts --runInBand
npm run build
```

Teste de ciclo e concorrência com PostgreSQL real:

```sh
GARMIN_DB_TEST=1 npx jest src/garmin/garmin.integration.spec.ts --runInBand
```

Esse teste lê exclusivamente `.env.development.local`, exige host local, cria um schema aleatório com dados sintéticos e remove esse schema ao final. Não altera tabelas reais, não usa produção nem chama a Garmin. Verifica autorização, replays, concorrência, criptografia, rotação de tokens e falhas posteriores, notificações e migration up/down.

Teste real com conta Garmin: configurar as variáveis e callback acessível, aplicar a migration, iniciar com JWT do aluno, autorizar no navegador, consultar status, atualizar permissões e desconectar. Esse passo depende das credenciais reais e não foi realizado automaticamente.
