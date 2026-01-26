import pino from "pino";

const isDev = process.env.NODE_ENV === "development";
const isVercel = !!process.env.VERCEL;

// Vercel serverless environment da transport ishlamaydi
// Oddiy console logging ishlatamiz
let logger: pino.Logger;

if (isVercel) {
  // Vercel uchun oddiy pino (transport siz)
  logger = pino({
    level: process.env.LOG_LEVEL || "info",
    base: {
      env: process.env.NODE_ENV,
      service: "crm-api",
    },
    formatters: {
      level: (label: string) => ({ level: label }),
    },
    redact: {
      paths: [
        "password",
        "accessToken",
        "refreshToken",
        "accessTokenEncrypted",
        "sessionSecret",
        "*.password",
        "*.token",
        "*.secret",
        "*.apiKey",
        "*.apiSecret",
        "req.headers.authorization",
        "req.headers.cookie",
        "email",
        "phone",
        "*.email",
        "*.phone",
        "user.email",
        "user.phone",
        "contact.email",
        "contact.phone",
        "data.email",
        "data.phone",
        "body.email",
        "body.phone",
        "body.password",
        "ipAddress",
        "*.ipAddress",
        "ip",
        "*.ip",
        "creditCard",
        "*.creditCard",
        "ssn",
        "*.ssn",
        "dateOfBirth",
        "*.dateOfBirth",
        "address",
        "*.address",
      ],
      censor: "[REDACTED]",
    },
  });
} else {
  // Local development uchun transport bilan
  const targets: pino.TransportTargetOptions<Record<string, any>>[] = [];

  if (isDev) {
    targets.push({
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname",
      },
      level: "debug",
    });
  } else {
    targets.push({
      target: "pino/file",
      options: {
        destination: "./logs/app.log",
        mkdir: true,
      },
      level: "info",
    });
  }

  const transport = pino.transport({ 
    targets,
  });

  logger = pino(
    {
      level: process.env.LOG_LEVEL || (isDev ? "debug" : "info"),
      base: {
        env: process.env.NODE_ENV,
        service: "crm-api",
      },
      formatters: {
        level: (label: string) => ({ level: label }),
      },
      redact: {
        paths: [
          "password",
          "accessToken",
          "refreshToken",
          "accessTokenEncrypted",
          "sessionSecret",
          "*.password",
          "*.token",
          "*.secret",
          "*.apiKey",
          "*.apiSecret",
          "req.headers.authorization",
          "req.headers.cookie",
          "email",
          "phone",
          "*.email",
          "*.phone",
          "user.email",
          "user.phone",
          "contact.email",
          "contact.phone",
          "data.email",
          "data.phone",
          "body.email",
          "body.phone",
          "body.password",
          "ipAddress",
          "*.ipAddress",
          "ip",
          "*.ip",
          "creditCard",
          "*.creditCard",
          "ssn",
          "*.ssn",
          "dateOfBirth",
          "*.dateOfBirth",
          "address",
          "*.address",
        ],
        censor: "[REDACTED]",
      },
    },
    transport
  );
}

export { logger };

export function createChildLogger(context: Record<string, unknown>) {
  return logger.child(context);
}

export function logRequest(
  method: string,
  path: string,
  statusCode: number,
  durationMs: number,
  userId?: string
) {
  logger.info({
    type: "http_request",
    method,
    path,
    statusCode,
    durationMs,
    userId,
  });
}

export function logDatabaseQuery(
  operation: string,
  model: string,
  durationMs: number,
  success: boolean
) {
  const level = durationMs > 100 ? "warn" : "debug";
  logger[level]({
    type: "db_query",
    operation,
    model,
    durationMs,
    success,
    slow: durationMs > 100,
  });
}

export function logExternalApiCall(
  service: string,
  endpoint: string,
  statusCode: number,
  durationMs: number,
  success: boolean
) {
  logger.info({
    type: "external_api",
    service,
    endpoint,
    statusCode,
    durationMs,
    success,
  });
}

export function logSecurityEvent(
  event: string,
  userId: string | undefined,
  ip: string | undefined,
  details?: Record<string, unknown>
) {
  logger.warn({
    type: "security_event",
    event,
    userId,
    ip,
    ...details,
  });
}

export function logBusinessEvent(
  event: string,
  workspaceId: string,
  userId: string,
  entityType: string,
  entityId: string,
  details?: Record<string, unknown>
) {
  logger.info({
    type: "business_event",
    event,
    workspaceId,
    userId,
    entityType,
    entityId,
    ...details,
  });
}
