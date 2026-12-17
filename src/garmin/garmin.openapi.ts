import { garminActivityPaths } from './activities/garmin-activities.openapi';
const json = (schema: object) => ({ 'application/json': { schema } });
const error = (description: string) => ({ description });
const protectedOperation = {
  tags: ['Garmin'],
  security: [{ bearerAuth: [] }],
};
const statusSchema = {
  type: 'object',
  required: [
    'configured',
    'connected',
    'status',
    'permissions',
    'canImportActivities',
    'canExportWorkouts',
    'connectedAt',
    'updatedAt',
  ],
  properties: {
    configured: { type: 'boolean' },
    connected: { type: 'boolean' },
    status: {
      type: 'string',
      enum: ['disconnected', 'connected', 'reconnect_required'],
    },
    permissions: { type: 'array', items: { type: 'string' } },
    canImportActivities: { type: 'boolean' },
    canExportWorkouts: { type: 'boolean' },
    connectedAt: { type: 'string', format: 'date-time', nullable: true },
    updatedAt: { type: 'string', format: 'date-time', nullable: true },
  },
};
const commonErrors = {
  '403': error('JWT de aluno ausente, inválido ou perfil sem permissão.'),
  '404': error('Aluno inexistente ou inativo.'),
  '502': error(
    'Falha na comunicação Garmin, sem detalhes ou credenciais do provedor.',
  ),
  '503': error('Configuração Garmin ausente ou inválida.'),
};

export const garminContract = {
  openapi: '3.0.3',
  info: {
    title: 'Foltz — Conexão Garmin',
    version: '1.1.0',
    description:
      'Conexão de contas e importação de atividades Garmin, seleção e finalização de treinos. Envio de treinos prescritos ainda não disponível. Nenhuma resposta pública contém tokens Garmin.',
  },
  servers: [{ url: '/api/v2' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  paths: {
    ...garminActivityPaths,
    '/garmin/connect': {
      post: {
        ...protectedOperation,
        operationId: 'garminConnect',
        summary:
          'Inicia conexão do próprio aluno com PKCE e state de uso único (10 minutos).',
        description:
          'Use o JWT do aluno, não o login administrativo. Abrir a URL retornada no navegador de autorização. Uma nova tentativa invalida a anterior. Não recebe customerId nem URL de retorno do cliente.',
        responses: {
          '200': {
            description: 'URL de autorização e prazo.',
            content: json({
              type: 'object',
              required: ['url', 'expiresAt'],
              properties: {
                url: { type: 'string', format: 'uri' },
                expiresAt: { type: 'string', format: 'date-time' },
              },
            }),
          },
          ...commonErrors,
        },
      },
    },
    '/garmin/callback': {
      get: {
        tags: ['Garmin'],
        operationId: 'garminCallback',
        security: [],
        summary: 'Retorno público da Garmin, protegido por state e PKCE.',
        parameters: [
          {
            in: 'query',
            name: 'state',
            required: true,
            schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' },
          },
          ...['code', 'error', 'error_description'].map((name) => ({
            in: 'query',
            name,
            schema: { type: 'string' },
          })),
        ],
        responses: {
          '200': {
            description:
              'Conectado, se GARMIN_APP_RETURN_URI não foi configurado.',
            content: json({
              type: 'object',
              properties: {
                connected: { type: 'boolean' },
                reason: { type: 'string' },
              },
            }),
          },
          '302': {
            description:
              'Retorna apenas provider, connected e reason para a URI fixa configurada no servidor; nunca inclui código ou tokens.',
          },
          '400': error(
            'State ausente, inválido, expirado, reutilizado ou autorização sem sucesso.',
          ),
        },
      },
    },
    '/garmin/status': {
      get: {
        ...protectedOperation,
        operationId: 'garminStatus',
        summary: 'Consulta conexão e permissões locais, sem chamadas à Garmin.',
        responses: {
          '200': {
            description: 'Estado da conexão.',
            content: json(statusSchema),
          },
          ...commonErrors,
        },
      },
    },
    '/garmin/refresh': {
      post: {
        ...protectedOperation,
        operationId: 'garminRefresh',
        summary: 'Atualiza permissões e renova tokens expirados no servidor.',
        responses: {
          '200': {
            description: 'Estado atualizado; pode exigir nova conexão.',
            content: json(statusSchema),
          },
          ...commonErrors,
        },
      },
    },
    '/garmin/disconnect': {
      delete: {
        ...protectedOperation,
        operationId: 'garminDisconnect',
        summary:
          'Revoga registro Garmin e remove credenciais e autorizações pendentes.',
        description:
          'Idempotente. Se não houver credenciais válidas para revogação, remove o vínculo local e retorna remoteRevoked=false: oriente o aluno a remover a conexão também no Garmin Connect. Em falhas temporárias remotas, mantém o vínculo para nova tentativa.',
        responses: {
          '200': {
            description: 'Resultado da desconexão.',
            content: json({
              type: 'object',
              required: ['connected', 'remoteRevoked'],
              properties: {
                connected: { type: 'boolean', enum: [false] },
                remoteRevoked: { type: 'boolean' },
              },
            }),
          },
          ...commonErrors,
        },
      },
    },
    '/garmin/webhooks/{secret}': {
      post: {
        tags: ['Garmin'],
        operationId: 'garminConsentNotification',
        security: [],
        summary:
          'Recebe somente desconexão e mudanças de permissões (não atividades).',
        description:
          'Cadastrar URL HTTPS com segredo aleatório nos endpoints deregistrations e userPermissionsChange em API Tools. Tratar URL como credencial. Eventos repetidos são aceitos; permissões antigas não substituem eventos mais recentes.',
        parameters: [
          {
            in: 'path',
            name: 'secret',
            required: true,
            schema: { type: 'string', minLength: 32, maxLength: 128 },
          },
        ],
        requestBody: {
          required: true,
          content: json({
            type: 'object',
            properties: {
              deregistrations: {
                type: 'array',
                maxItems: 200,
                items: {
                  type: 'object',
                  required: ['userId'],
                  properties: { userId: { type: 'string' } },
                },
              },
              userPermissionsChange: {
                type: 'array',
                maxItems: 200,
                items: {
                  type: 'object',
                  required: ['userId', 'permissions', 'changeTimeInSeconds'],
                  properties: {
                    userId: { type: 'string' },
                    permissions: { type: 'array', items: { type: 'string' } },
                    changeTimeInSeconds: { type: 'integer', minimum: 0 },
                    summaryId: { type: 'string' },
                  },
                },
              },
            },
          }),
        },
        responses: {
          '200': {
            description: 'Notificação aplicada.',
            content: json({
              type: 'object',
              properties: { received: { type: 'boolean' } },
            }),
          },
          '400': error('Notificação vazia ou inválida.'),
          '401': error('Segredo inválido.'),
          '503': error('Segredo de webhook não configurado.'),
        },
      },
    },
  },
};
