const json = (schema: object) => ({ 'application/json': { schema } });
const success = {
  description: 'Resposta sem tokens ou URLs de download Garmin.',
  content: json({ type: 'object', additionalProperties: true }),
};
const errors = {
  '400': { description: 'Payload, URL ou identificador inválido.' },
  '403': { description: 'JWT de aluno inválido ou aluno inativo.' },
  '404': { description: 'Atividade/treino não pertence ao aluno.' },
  '409': { description: 'Atividade/treino já vinculado ou não elegível.' },
};
const secured = {
  tags: ['Garmin atividades'],
  security: [{ bearerAuth: [] }],
  responses: { '200': success, ...errors },
};
const id = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
};
const pagination = [
  {
    name: 'page',
    in: 'query',
    schema: { type: 'integer', minimum: 1, default: 1 },
  },
  {
    name: 'pageSize',
    in: 'query',
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
  },
];
const secret = {
  name: 'secret',
  in: 'path',
  required: true,
  description: 'GARMIN_WEBHOOK_SECRET; nunca expor em logs.',
  schema: { type: 'string' },
};
const nullableNumber = (max: number) => ({
  type: 'number',
  minimum: 0,
  maximum: max,
  nullable: true,
});
export const garminActivityPaths = {
  '/garmin/activities': {
    get: {
      ...secured,
      operationId: 'garminActivities',
      summary: 'Lista atividades do próprio aluno, mais recentes primeiro.',
      parameters: pagination,
    },
  },
  '/garmin/activities/resolve': {
    post: {
      ...secured,
      operationId: 'garminResolveActivity',
      summary: 'Resolve texto/link compartilhado do Garmin Connect.',
      description:
        'Não consulta a página pública. Retorna pending_sync com retryAfterSeconds, ready com atividade e candidatos, unsupported_activity ou already_finalized. PSE ausente é null; workoutFeel não é comentário.',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['sharedText'],
          additionalProperties: false,
          properties: {
            sharedText: {
              type: 'string',
              maxLength: 5000,
              example:
                'Minha corrida: https://connect.garmin.com/modern/activity/12345678901',
            },
          },
        }),
      },
    },
  },
  '/garmin/activities/{id}': {
    get: {
      ...secured,
      operationId: 'garminActivity',
      summary: 'Métricas em SI, PSE, sensação e prefill para formulário atual.',
      parameters: [id],
    },
  },
  '/garmin/activities/{id}/candidates': {
    get: {
      ...secured,
      operationId: 'garminActivityCandidates',
      summary: 'Treinos pendentes do dia de execução e anteriores, paginados.',
      description:
        'Usa a data local da atividade e a data reagendada do treino quando houver. autoSelect somente com um único candidato no dia. Um treino atrasado sempre exige seleção.',
      parameters: [id, ...pagination],
    },
  },
  '/garmin/activities/{id}/finalize': {
    post: {
      ...secured,
      operationId: 'garminFinalizeActivity',
      summary: 'Vincula a atividade e finaliza um treino do próprio aluno.',
      description:
        'Idempotente para o mesmo vínculo. Outra atividade/treino gera 409. Campos editáveis omitidos usam Garmin, null limpa, zero explícito é preservado. Data realizada vem da atividade; agendamento permanece intacto. Comentários são informados pelo aluno.',
      parameters: [id],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['workoutId', 'workoutSource'],
          additionalProperties: false,
          properties: {
            workoutId: { type: 'string' },
            workoutSource: { type: 'string', enum: ['workouts', 'workout'] },
            rpe: { ...nullableNumber(10), multipleOf: 0.1 },
            comments: { type: 'string', maxLength: 5000 },
            outdoor: { type: 'boolean' },
            distanceMeters: nullableNumber(1e7),
            timerSeconds: nullableNumber(2592000),
            paceSecondsPerKm: nullableNumber(3600),
          },
        }),
      },
    },
  },
  '/garmin/webhooks/{secret}/activities': {
    post: {
      tags: ['Garmin atividades'],
      operationId: 'garminActivityWebhook',
      summary:
        'Push activities, activityDetails, manuallyUpdatedActivities e activityFiles.',
      description:
        'Máximo 200 eventos e 2MiB. Persiste antes do HTTP200; agenda download FIT depois. Tipos de consentimento continuam no webhook original. activityFiles aceita somente FIT; callback deve ser Garmin HTTPS. Não enviar o segredo em documentação ou logs.',
      parameters: [secret],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          additionalProperties: { type: 'array', items: { type: 'object' } },
        }),
      },
      responses: {
        '200': success,
        '400': errors['400'],
        '401': { description: 'Segredo inválido.' },
      },
    },
  },
  '/garmin/webhooks/{secret}/process-files': {
    post: {
      tags: ['Garmin atividades'],
      operationId: 'garminProcessFiles',
      summary:
        'Drena até dois arquivos pendentes com limite global de downloads.',
      description:
        'Endpoint interno para agendador externo via POST; não cadastrar como webhook Garmin. Filas sobrevivem reinicializações. Sem agendador, novas notificações e resolve também drenam a fila.',
      parameters: [secret],
      responses: {
        '200': success,
        '401': { description: 'Segredo inválido.' },
      },
    },
  },
};
