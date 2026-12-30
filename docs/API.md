# CRMFY API Documentation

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
Login with email and password. Sessions on other devices stay active; only the previous session of the same browser is replaced.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "password123",
  "rememberMe": false
}
```

Without `rememberMe` the session cookie has no expiry date and ends when the browser is closed.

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

`workspace` and `membership` are `null` for a user without any workspace; the app then opens `/onboarding/workspace`.

**Errors:**
- `401` - Invalid credentials
- `403` - Invalid CSRF token, or the user is not a member of the requested `workspaceId`
- `429` - Too many failed logins (10 per account or 30 per IP in 15 minutes; successful logins are not counted). The wait in seconds is in `retryAfter` and in the `Retry-After` header. A password reset clears the account limit.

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
  "password": "Str0ng-password!",
  "name": "John Doe",
  "workspaceName": "Alfa Savdo",
  "industry": "retail",
  "timezone": "Asia/Tashkent",
  "defaultCurrency": "UZS"
}
```

Only `email` and `password` are required. Unknown or missing `industry`, `timezone` and `defaultCurrency` fall back to `general`, `UTC` and `USD`. A blank `workspaceName` becomes `My Workspace`.

**Response:** `200 OK`

**Errors:**
- `400` - Invalid input, weak password, email domain not allowed, or the email cannot be registered
- `429` - More than 3 attempts per hour from one IP. Requests rejected for invalid input, a weak password or the email domain are not counted.
- `500` - Server error. When the account was created but automatic sign-in failed, the message says so and the user can log in.

---

### Workspaces

#### GET /api/me/workspaces
List the workspaces of the current user, oldest membership first.

**Response:** `200 OK`
```json
{
  "currentWorkspaceId": "clx...",
  "workspaces": [{ "id": "clx...", "name": "My Workspace" }]
}
```

#### POST /api/me/workspaces
Switch the current session to another workspace of the user.

**Request:**
```json
{ "workspaceId": "clx..." }
```

**Response:** `200 OK`; `404 Not Found` when the user is not a member of that workspace.

---

### Contacts

#### GET /api/contacts
List contacts with pagination and filtering.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `limit` | number | Items per page (default: 20) |
| `offset` | number | Pagination offset |
| `q` | string | Search in name, email, phone (any formatting) and messenger accounts |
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

At least one of `name`, `phone`, `email` or `identities` is required. When a contact with the same phone, email or identity exists and the user may edit it, only its empty fields (custom fields included) are filled and `deduped` is `true`.

When the `tr_residence` module is enabled, `randevuRegistrationNumber`, `randevuDocumentNumber`, `randevuPhone` and `randevuEmail` are accepted too; otherwise they are ignored.

**Response:** `200 OK` with `{ "contact": {...}, "deduped": false }`; `400 Bad Request` for an empty contact or a phone that is not a number (9-15 digits); `409 Conflict` with `code: "CONTACT_EXISTS"` when the matching contact may not be edited by the user. `existingId` is included only if the user may view that contact.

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
  "email": null,
  "archived": false
}
```

Omitted fields stay unchanged. `phone`, `email`, `ownerId` and `leadSourceId` accept `null` to clear the value.

All changes are saved together or not at all.

**Response:** `200 OK`; `400 Bad Request` when a changed `phone` is not a number (9-15 digits); `403 Forbidden` when a user without `contacts:edit_all` clears or reassigns the owner; `409 Conflict` when another active contact already uses the phone or email.

---

#### DELETE /api/contacts/:id
Move a contact to the trash.

**Response:** `200 OK` with `{ "ok": true }`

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

`stageId` must belong to a deals pipeline. A stage of a leads or applications pipeline returns `400`; the same rule applies when a deal is updated or moved in bulk, and to `POST /api/leads/:id/convert`.

---

### Inbox

#### GET /api/inbox/conversations
List conversations.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `unreadOnly` | boolean | Only unread |
| `includeArchived` | boolean | Only archived conversations. They are hidden without it. Ignored with `blockedOnly` |
| `blockedOnly` | boolean | Only blocked conversations, archived ones included. Blocked conversations are hidden without it |
| `q` | string | Search by contact name, phone, username, chat ID or deal title (max 100 characters). Also applies to `totalCount` and `unreadConversationCount` |

Each conversation has `archivedAt` and `blockedAt` (ISO date or `null`), and the linked `lead` and `deal` (`id`, `title`; `null` when there is none or it is in the trash).

---

#### POST /api/inbox/conversations/:id/messages
Send a message.

**Request:**
```json
{
  "text": "Hello!"
}
```

`text` can be at most 4096 characters and `attachments` at most 10 files. Over the limit the response is `400` with the reason in `error`.

If the message cannot be queued, the response is still `200` and the message has `status: "failed"`.

The response lists every created message in `messages`. Instagram accounts and Facebook accounts connected through Zernio deliver a file and its text separately, so text sent with `attachments` becomes an extra message at the end of the list.

---

#### POST /api/inbox/conversations/:id/messages/:messageId/resend
Queue a failed outgoing message again. Requires `inbox:create`. No request body.

Returns `409` when the message is not in the `failed` status and `503` when the queue is unavailable.

---

### Dashboard

#### GET /api/dashboard/stats
Get dashboard statistics.

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| `period` | string | 'today', 'yesterday', 'last7days' (default), 'thisMonth', 'lastMonth', 'thisYear', 'all', 'custom' (with `startDate` and `endDate`) |
| `pipelineId` | string | Filter by pipeline |
| `branchId` | string | Filter by branch. A deal without its own branch counts under the branch of its owner |

`createdCount`, `createdCountTrend` and `createdValueCents` cover every deal created in the period, also the ones closed since. `totalOpenCount` and `totalOpenValueCents` cover only the ones still open. Money is in `currency`; `otherCurrencyCreatedCount` and `otherCurrencyWonCount` say how many deals in another currency are left out of the sums. `targetStats.chartData[].date` is a workspace-local day (`YYYY-MM-DD`).

`targetStats` is the sales plan of the selected period (the current plan when that period has none); `targetStats.startDate` and `endDate` are the plan's own days, and `chartData[].actual` is `null` for days that have not come yet. `leadSources` covers every deal created in the period; `managers` covers the ones still open. A row with an empty `id` in `leadSources` or `managers` stands for deals without a source or an owner.

---

## Error Responses

All errors follow this format:
```json
{
  "error": "Error message",
  "code": "ERROR_CODE",
  "issues": { "field": ["error1", "error2"] },  // For validation errors
  "permission": "inbox:create"  // When a permission is missing
}
```

`error` and the texts in `issues` are for people, mostly in Uzbek, and the wording may change; in code check the status, `code` or `permission`. `/api/public/*` and some routes without the shared handler answer in English (the web app translates those texts in `lib/shared/api-error-text.ts`).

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
| Login (failed attempts) | 10 per account, 30 per IP | 15 minutes |
| Register | 3 | 1 hour |
| API (general) | 120 | 60s |
| Inbox, analytics, dashboard stats | 300 | 60s |
| Export | 10 | 60s |
