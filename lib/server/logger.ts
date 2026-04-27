import pino from "pino";
import {
  createTelegramErrorAlertStream,
  notifyProcessErrorAlert,
} from "./error-alerts";

const isDev = process.env.NODE_ENV === "development";
const shouldPrettyPrint = isDev;

const loggerOptions: pino.LoggerOptions = {
  level: process.env.LOG_LEVEL || (isDev ? "debug" : "info"),
  base: {
    env: process.env.NODE_ENV,
    service: process.env.SERVICE_NAME || "crm-api",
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
};

let logger: pino.Logger;
const errorAlertStream = createTelegramErrorAlertStream();

if (shouldPrettyPrint) {
  const transport = pino.transport({
    targets: [
      {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "SYS:standard",
          ignore: "pid,hostname",
        },
        level: "debug",
      },
    ],
  });

  logger = errorAlertStream
    ? pino(
        loggerOptions,
        pino.multistream([
          { level: "debug", stream: transport },
          { level: "error", stream: errorAlertStream },
        ])
      )
    : pino(loggerOptions, transport);
} else {
  logger = errorAlertStream
    ? pino(
        loggerOptions,
        pino.multistream([
          { level: loggerOptions.level || "info", stream: process.stdout },
          { level: "error", stream: errorAlertStream },
        ])
      )
    : pino(loggerOptions);
}

registerProcessErrorAlertHandlers();

export { logger };

export function createChildLogger(context: Record<string, unknown>) {
  return logger.child(context);
}

function registerProcessErrorAlertHandlers(): void {
  const globalState = globalThis as typeof globalThis & {
    __crmfyTelegramErrorAlertHandlersRegistered?: boolean
  };
  if (globalState.__crmfyTelegramErrorAlertHandlersRegistered) return;
  globalState.__crmfyTelegramErrorAlertHandlersRegistered = true;

  process.on("uncaughtException", (error) => {
    notifyProcessErrorAlert("Uncaught exception", error);
  });

  process.on("unhandledRejection", (reason) => {
    if (reason instanceof Error) {
      notifyProcessErrorAlert("Unhandled promise rejection", reason);
      return;
    }

    notifyProcessErrorAlert("Unhandled promise rejection", new Error(String(reason)));
  });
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
