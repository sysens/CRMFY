/**
 * OpenAPI 3.0 Specification for EduCRM API
 * 
 * Bu fayl barcha API endpointlarini dokumentatsiya qiladi
 */

import type { OpenAPIV3 } from 'openapi-types'

export const openApiSpec: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: {
    title: 'EduCRM API',
    description: `
# EduCRM API Documentation

Education CRM tizimi uchun RESTful API.

## Autentifikatsiya

Barcha autentifikatsiya qilingan endpointlar session cookie talab qiladi.
Mutating operatsiyalar (POST, PUT, PATCH, DELETE) uchun \`X-CSRF-Token\` header majburiy.

## Rate Limiting

| Endpoint Type | Limit | Window |
|---------------|-------|--------|
| Login | 5 requests | 60s |
| Register | 3 requests | 60s |
| API (general) | 100 requests | 60s |
| Search | 30 requests | 60s |
| Export | 2 requests | 3600s |

## Error Responses

Barcha xatolar quyidagi formatda qaytariladi:

\`\`\`json
{
  "error": "Error message",
  "details": {}
}
\`\`\`
    `,
    version: '1.0.0',
    contact: {
      name: 'EduCRM Support',
      email: 'support@educrm.uz',
    },
  },
  servers: [
    {
      url: '/api',
      description: 'API Server',
    },
  ],
  tags: [
    { name: 'Auth', description: 'Autentifikatsiya endpointlari' },
    { name: 'Contacts', description: 'Kontaktlar bilan ishlash' },
    { name: 'Deals', description: 'Bitimlar bilan ishlash' },
    { name: 'Leads', description: 'Lidlar bilan ishlash' },
    { name: 'Tasks', description: 'Vazifalar bilan ishlash' },
    { name: 'Pipelines', description: 'Pipeline va Stage boshqaruvi' },
    { name: 'Dashboard', description: 'Dashboard statistikasi' },
    { name: 'Inbox', description: 'Xabarlar va suhbatlar' },
    { name: 'Settings', description: 'Sozlamalar' },
    { name: 'Admin', description: 'Admin funksiyalari' },
  ],
  components: {
    securitySchemes: {
      sessionAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'session',
        description: 'Session cookie autentifikatsiya',
      },
      csrfToken: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
        description: 'CSRF token mutating operatsiyalar uchun',
      },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', description: 'Xato xabari' },
          details: { type: 'object', description: 'Qo\'shimcha tafsilotlar' },
        },
        required: ['error'],
      },
      Pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
          total: { type: 'integer' },
          totalPages: { type: 'integer' },
        },
      },
      User: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          email: { type: 'string', format: 'email' },
          name: { type: 'string', nullable: true },
          avatarUrl: { type: 'string', nullable: true },
          isAdmin: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Workspace: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          hasBranches: { type: 'boolean' },
          autoAssignLeads: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Contact: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          name: { type: 'string', nullable: true },
          email: { type: 'string', format: 'email', nullable: true },
          phone: { type: 'string', nullable: true },
          ownerId: { type: 'string', nullable: true },
          leadSourceId: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          deletedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      ContactCreate: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          phone: { type: 'string' },
          ownerId: { type: 'string' },
          leadSourceId: { type: 'string' },
          utmSource: { type: 'string' },
          utmMedium: { type: 'string' },
          utmCampaign: { type: 'string' },
        },
      },
      Deal: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          title: { type: 'string' },
          valueCents: { type: 'integer' },
          currency: { type: 'string', default: 'USD' },
          status: { type: 'string', enum: ['open', 'won', 'lost'] },
          priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
          pipelineId: { type: 'string' },
          stageId: { type: 'string' },
          contactId: { type: 'string', nullable: true },
          ownerId: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          closedAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      DealCreate: {
        type: 'object',
        required: ['title', 'pipelineId', 'stageId'],
        properties: {
          title: { type: 'string', minLength: 1 },
          pipelineId: { type: 'string' },
          stageId: { type: 'string' },
          contactId: { type: 'string' },
          ownerId: { type: 'string' },
          valueCents: { type: 'integer' },
          currency: { type: 'string' },
          leadSourceId: { type: 'string' },
        },
      },
      Lead: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          title: { type: 'string', nullable: true },
          name: { type: 'string', nullable: true },
          email: { type: 'string', format: 'email', nullable: true },
          phone: { type: 'string', nullable: true },
          status: { type: 'string', default: 'NEW' },
          ownerId: { type: 'string', nullable: true },
          leadSourceId: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Task: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          title: { type: 'string', nullable: true },
          description: { type: 'string', nullable: true },
          type: { type: 'string', enum: ['call', 'meet', 'message', 'email'] },
          dueAt: { type: 'string', format: 'date-time' },
          isDone: { type: 'boolean', default: false },
          ownerId: { type: 'string' },
          dealId: { type: 'string', nullable: true },
          contactId: { type: 'string', nullable: true },
        },
      },
      TaskCreate: {
        type: 'object',
        required: ['title', 'type', 'dueAt'],
        properties: {
          title: { type: 'string', minLength: 1 },
          description: { type: 'string' },
          type: { type: 'string', enum: ['call', 'meet', 'message', 'email'] },
          dueAt: { type: 'string', format: 'date-time' },
          dealId: { type: 'string' },
          contactId: { type: 'string' },
          assigneeIds: { type: 'array', items: { type: 'string' } },
        },
      },
      Pipeline: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          name: { type: 'string' },
          stages: {
            type: 'array',
            items: { $ref: '#/components/schemas/Stage' },
          },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Stage: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          pipelineId: { type: 'string' },
          name: { type: 'string' },
          color: { type: 'string' },
          order: { type: 'integer' },
          stageType: { type: 'string', enum: ['normal', 'won', 'lost'] },
        },
      },
      Conversation: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          workspaceId: { type: 'string' },
          contactId: { type: 'string' },
          channelAccountId: { type: 'string' },
          provider: { type: 'string', enum: ['telegram', 'whatsapp', 'instagram', 'facebook', 'email'] },
          externalId: { type: 'string' },
          unreadCount: { type: 'integer' },
          lastMessageAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      Message: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          conversationId: { type: 'string' },
          direction: { type: 'string', enum: ['in', 'out'] },
          text: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'sent', 'failed'] },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      DashboardStats: {
        type: 'object',
        properties: {
          pipelines: { type: 'array', items: { type: 'object' } },
          allPipelines: { type: 'array', items: { $ref: '#/components/schemas/Pipeline' } },
          allBranches: { type: 'array', items: { type: 'object' } },
          tasks: { type: 'object' },
          managers: { type: 'array', items: { type: 'object' } },
          leadSources: { type: 'array', items: { type: 'object' } },
          branches: { type: 'array', items: { type: 'object' } },
          wonValueCents: { type: 'integer' },
          winRate: { type: 'number' },
          unsortedCount: { type: 'integer' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['name', 'email', 'password'],
        properties: {
          name: { type: 'string', minLength: 2 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
    },
    responses: {
      Unauthorized: {
        description: 'Autentifikatsiya kerak',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Unauthorized' },
          },
        },
      },
      Forbidden: {
        description: 'Ruxsat yo\'q',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Forbidden: Missing permission' },
          },
        },
      },
      NotFound: {
        description: 'Resurs topilmadi',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Not found' },
          },
        },
      },
      BadRequest: {
        description: 'Noto\'g\'ri so\'rov',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
          },
        },
      },
      RateLimited: {
        description: 'Juda ko\'p so\'rov',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' },
            example: { error: 'Too many requests' },
          },
        },
        headers: {
          'Retry-After': {
            description: 'Qayta urinish vaqti (soniyalarda)',
            schema: { type: 'integer' },
          },
        },
      },
    },
  },
  paths: {
    // Auth endpoints
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Tizimga kirish',
        description: 'Email va parol bilan autentifikatsiya',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Muvaffaqiyatli kirish',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user: { $ref: '#/components/schemas/User' },
                    workspace: { $ref: '#/components/schemas/Workspace' },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '429': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Ro\'yxatdan o\'tish',
        description: 'Yangi foydalanuvchi yaratish',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Muvaffaqiyatli ro\'yxatdan o\'tish',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user: { $ref: '#/components/schemas/User' },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '429': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Tizimdan chiqish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        responses: {
          '200': {
            description: 'Muvaffaqiyatli chiqish',
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/auth/csrf': {
      get: {
        tags: ['Auth'],
        summary: 'CSRF token olish',
        description: 'Mutating operatsiyalar uchun CSRF token',
        responses: {
          '200': {
            description: 'CSRF token',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    token: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/me': {
      get: {
        tags: ['Auth'],
        summary: 'Joriy foydalanuvchi ma\'lumotlari',
        security: [{ sessionAuth: [] }],
        responses: {
          '200': {
            description: 'Foydalanuvchi ma\'lumotlari',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    user: { $ref: '#/components/schemas/User' },
                    workspace: { $ref: '#/components/schemas/Workspace' },
                    membership: { type: 'object' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    // Contacts endpoints
    '/contacts': {
      get: {
        tags: ['Contacts'],
        summary: 'Kontaktlar ro\'yxati',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Qidiruv so\'zi' },
          { name: 'ownerId', in: 'query', schema: { type: 'string' } },
          { name: 'leadSourceId', in: 'query', schema: { type: 'string' } },
          { name: 'includeArchived', in: 'query', schema: { type: 'boolean', default: false } },
        ],
        responses: {
          '200': {
            description: 'Kontaktlar ro\'yxati',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Contact' },
                    },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Contacts'],
        summary: 'Yangi kontakt yaratish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ContactCreate' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Kontakt yaratildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Contact' },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/contacts/{id}': {
      get: {
        tags: ['Contacts'],
        summary: 'Kontakt ma\'lumotlari',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Kontakt',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Contact' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        tags: ['Contacts'],
        summary: 'Kontaktni yangilash',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ContactCreate' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Kontakt yangilandi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Contact' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      delete: {
        tags: ['Contacts'],
        summary: 'Kontaktni o\'chirish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Kontakt o\'chirildi' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    // Deals endpoints
    '/deals': {
      get: {
        tags: ['Deals'],
        summary: 'Bitimlar ro\'yxati',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'pipelineId', in: 'query', schema: { type: 'string' } },
          { name: 'stageId', in: 'query', schema: { type: 'string' } },
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'won', 'lost'] } },
          { name: 'ownerId', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Bitimlar ro\'yxati',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Deal' },
                    },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Deals'],
        summary: 'Yangi bitim yaratish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/DealCreate' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Bitim yaratildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Deal' },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/deals/kanban': {
      get: {
        tags: ['Deals'],
        summary: 'Kanban board data',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'pipelineId', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'ownerId', in: 'query', schema: { type: 'string' } },
          { name: 'branchId', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 100 } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Kanban data',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    columns: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'string' },
                          name: { type: 'string' },
                          color: { type: 'string' },
                          deals: {
                            type: 'array',
                            items: { $ref: '#/components/schemas/Deal' },
                          },
                          totalDeals: { type: 'integer' },
                          totalValue: { type: 'integer' },
                        },
                      },
                    },
                    nextCursor: { type: 'string', nullable: true },
                    hasMore: { type: 'boolean' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
        },
      },
    },
    '/deals/{id}': {
      get: {
        tags: ['Deals'],
        summary: 'Bitim ma\'lumotlari',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Bitim',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Deal' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        tags: ['Deals'],
        summary: 'Bitimni yangilash',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/DealCreate' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Bitim yangilandi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Deal' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      delete: {
        tags: ['Deals'],
        summary: 'Bitimni o\'chirish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Bitim o\'chirildi' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/deals/{id}/move-stage': {
      post: {
        tags: ['Deals'],
        summary: 'Bitimni boshqa stage\'ga ko\'chirish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['stageId'],
                properties: {
                  stageId: { type: 'string' },
                  position: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Bitim ko\'chirildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Deal' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    // Leads endpoints
    '/leads': {
      get: {
        tags: ['Leads'],
        summary: 'Lidlar ro\'yxati',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'ownerId', in: 'query', schema: { type: 'string' } },
          { name: 'leadSourceId', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'Lidlar ro\'yxati',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Lead' },
                    },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Leads'],
        summary: 'Yangi lid yaratish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  name: { type: 'string' },
                  email: { type: 'string', format: 'email' },
                  phone: { type: 'string' },
                  leadSourceId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Lid yaratildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Lead' },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/leads/{id}/convert': {
      post: {
        tags: ['Leads'],
        summary: 'Lidni deal\'ga o\'girish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['pipelineId', 'stageId'],
                properties: {
                  pipelineId: { type: 'string' },
                  stageId: { type: 'string' },
                  title: { type: 'string' },
                  valueCents: { type: 'integer' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Lid konvertatsiya qilindi',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    deal: { $ref: '#/components/schemas/Deal' },
                    contact: { $ref: '#/components/schemas/Contact' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    // Tasks endpoints
    '/tasks': {
      get: {
        tags: ['Tasks'],
        summary: 'Vazifalar ro\'yxati',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'isDone', in: 'query', schema: { type: 'boolean' } },
          { name: 'ownerId', in: 'query', schema: { type: 'string' } },
          { name: 'dealId', in: 'query', schema: { type: 'string' } },
          { name: 'contactId', in: 'query', schema: { type: 'string' } },
          { name: 'dueStart', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'dueEnd', in: 'query', schema: { type: 'string', format: 'date' } },
        ],
        responses: {
          '200': {
            description: 'Vazifalar ro\'yxati',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Task' },
                    },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Tasks'],
        summary: 'Yangi vazifa yaratish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/TaskCreate' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Vazifa yaratildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Task' },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    // Pipelines endpoints
    '/pipelines': {
      get: {
        tags: ['Pipelines'],
        summary: 'Pipeline\'lar ro\'yxati',
        security: [{ sessionAuth: [] }],
        responses: {
          '200': {
            description: 'Pipeline\'lar',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    pipelines: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Pipeline' },
                    },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Pipelines'],
        summary: 'Yangi pipeline yaratish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 1 },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Pipeline yaratildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Pipeline' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
        },
      },
    },

    // Dashboard endpoints
    '/dashboard/stats': {
      get: {
        tags: ['Dashboard'],
        summary: 'Dashboard statistikasi',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'period', in: 'query', schema: { type: 'string', enum: ['today', 'week', 'month', 'quarter', 'year', 'all', 'custom'] } },
          { name: 'pipelineId', in: 'query', schema: { type: 'string' } },
          { name: 'branchId', in: 'query', schema: { type: 'string' } },
          { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'tzOffsetMinutes', in: 'query', schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            description: 'Dashboard statistikasi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/DashboardStats' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '429': { $ref: '#/components/responses/RateLimited' },
        },
      },
    },

    // Inbox endpoints
    '/inbox/conversations': {
      get: {
        tags: ['Inbox'],
        summary: 'Suhbatlar ro\'yxati',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'provider', in: 'query', schema: { type: 'string' } },
          { name: 'assignedToId', in: 'query', schema: { type: 'string' } },
          { name: 'unreadOnly', in: 'query', schema: { type: 'boolean' } },
        ],
        responses: {
          '200': {
            description: 'Suhbatlar',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Conversation' },
                    },
                    pagination: { $ref: '#/components/schemas/Pagination' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/inbox/conversations/{id}/messages': {
      get: {
        tags: ['Inbox'],
        summary: 'Suhbat xabarlari',
        security: [{ sessionAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'cursor', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
        ],
        responses: {
          '200': {
            description: 'Xabarlar',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Message' },
                    },
                    nextCursor: { type: 'string', nullable: true },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      post: {
        tags: ['Inbox'],
        summary: 'Xabar yuborish',
        security: [{ sessionAuth: [], csrfToken: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['text'],
                properties: {
                  text: { type: 'string', minLength: 1 },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Xabar yuborildi',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Message' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    // Health check
    '/health': {
      get: {
        tags: ['Admin'],
        summary: 'Health check',
        responses: {
          '200': {
            description: 'Tizim holati',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
                    timestamp: { type: 'string', format: 'date-time' },
                    checks: {
                      type: 'object',
                      properties: {
                        database: { type: 'object' },
                        redis: { type: 'object' },
                        pusher: { type: 'object' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
}

export default openApiSpec
