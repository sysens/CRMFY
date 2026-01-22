# EduCRM API Documentation

## Base URL
```
https://your-domain.com/api
```

## Authentication
All authenticated endpoints require a valid session cookie. The session is managed via Redis and includes CSRF protection.

### Headers
```
Content-Type: application/json
X-CSRF-Token: <csrf_token>  // Required for POST, PUT, PATCH, DELETE
```

---

## Endpoints

### Authentication

#### POST /api/auth/login
Login with email and password.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

**Response:** `200 OK`
```json
{
  "user": {
    "id": "clx...",
    "email": "user@example.com",
    "name": "John Doe"
  },
  "workspace": {
    "id": "clx...",
    "name": "My Workspace"
  }
}
```

**Errors:**
- `401` - Invalid credentials
- `429` - Rate limited (max 5 attempts/minute)

---

#### POST /api/auth/logout
Logout current user.

**Response:** `200 OK`
```json
{ "success": true }
```

---

#### POST /api/auth/register
Register a new user.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "password123",
  "name": "John Doe"
}
```

**Response:** `201 Created`

---

### Contacts

#### GET /api/contacts
List contacts with pagination and filtering.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `limit` | number | Items per page (default: 20) |
| `offset` | number | Pagination offset |
| `q` | string | Search query |
| `includeArchived` | boolean | Include archived contacts |
| `leadSourceId` | string | Filter by lead source |

**Response:** `200 OK`
```json
{
  "contacts": [...],
  "total": 100,
  "nextOffset": 20
}
```

---

#### POST /api/contacts
Create a new contact.

**Request:**
```json
{
  "name": "John Doe",
  "phone": "+998901234567",
  "email": "john@example.com",
  "ownerId": "clx...",
  "leadSourceId": "clx...",
  "customFields": [
    { "fieldId": "clx...", "value": "Some value" }
  ]
}
```

**Response:** `201 Created`

---

#### GET /api/contacts/:id
Get a single contact.

**Response:** `200 OK`

---

#### PATCH /api/contacts/:id
Update a contact.

**Request:**
```json
{
  "name": "Updated Name",
  "archived": false
}
```

**Response:** `200 OK`

---

#### DELETE /api/contacts/:id
Permanently delete a contact.

**Response:** `204 No Content`

---

### Deals

#### GET /api/deals
List deals with pagination.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `pipelineId` | string | Filter by pipeline |
| `stageId` | string | Filter by stage |
| `ownerId` | string | Filter by owner |
| `status` | string | 'open', 'won', 'lost' |

**Response:** `200 OK`

---

#### POST /api/deals
Create a new deal.

**Request:**
```json
{
  "title": "New Deal",
  "value": 10000,
  "pipelineId": "clx...",
  "stageId": "clx...",
  "contactId": "clx..."
}
```

---

### Inbox

#### GET /api/inbox/conversations
List conversations.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `unreadOnly` | boolean | Only unread |
| `archived` | boolean | Include archived |

---

#### POST /api/inbox/conversations/:id/messages
Send a message.

**Request:**
```json
{
  "text": "Hello!"
}
```

---

### Dashboard

#### GET /api/dashboard/stats
Get dashboard statistics.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `period` | string | 'today', 'week', 'month', 'quarter', 'year' |
| `pipelineId` | string | Filter by pipeline |
| `branchId` | string | Filter by branch |

---

## Error Responses

All errors follow this format:
```json
{
  "error": "Error message",
  "code": "ERROR_CODE",
  "issues": { "field": ["error1", "error2"] }  // For validation errors
}
```

### Error Codes
| Code | Status | Description |
|------|--------|-------------|
| `UNAUTHORIZED` | 401 | Authentication required |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `NOT_FOUND` | 404 | Resource not found |
| `BAD_REQUEST` | 400 | Invalid request |
| `VALIDATION_ERROR` | 400 | Validation failed |
| `RATE_LIMITED` | 429 | Too many requests |
| `CONFLICT` | 409 | Resource conflict |
| `INTERNAL_ERROR` | 500 | Server error |

---

## Rate Limits

| Endpoint Type | Limit | Window |
|--------------|-------|--------|
| Login | 5 | 60s |
| Register | 3 | 60s |
| API (general) | 100 | 60s |
| Search | 30 | 60s |
| Export | 2 | 1 hour |
| Webhook | 200 | 60s |
