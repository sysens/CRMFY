import pino from "pino";
import {
  type ErrorAlertLogArg,
  notifyProcessErrorAlert,
  notifyTelegramErrorAlertFromLoggerArgs,
} from "./error-alerts";

type LogContextValue =
  | string
  | number
  | boolean
  | bigint
  | null
  | undefined
  | { [key: string]: LogContextValue | readonly LogContextValue[] | undefined }
  | readonly LogContextValue[];

interface NodeProcessLike {
  on(eventName: string, listener: (...args: readonly LogContextValue[]) => void): void;
}

const isDev = process.env.NODE_ENV === "development";
const isEdgeRuntime = detectEdgeRuntime();
const shouldPrettyPrint = isDev && !isEdgeRuntime;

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
  hooks: {
    logMethod(this: pino.Logger, args: Parameters<pino.LogFn>, method: pino.LogFn, level: number) {
      const levelLabel = this.levels.labels[level];
      if (levelLabel === "error" || levelLabel === "fatal") {
        notifyTelegramErrorAlertFromLoggerArgs(levelLabel, args as readonly ErrorAlertLogArg[]);
      }

      method.apply(this, args);
    },
  },
};

const logger: pino.Logger = shouldPrettyPrint
  ? pino(
      loggerOptions,
      pino.transport({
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
      })
    )
  : pino(loggerOptions);

registerProcessErrorAlertHandlers();

export { logger };

export function createChildLogger(context: Record<string, LogContextValue>) {
  return logger.child(context);
}

function registerProcessErrorAlertHandlers(): void {
  if (isEdgeRuntime) return;

  const globalState = globalThis as typeof globalThis & {
    __crmfyTelegramErrorAlertHandlersRegistered?: boolean;
  };
  if (globalState.__crmfyTelegramErrorAlertHandlersRegistered) return;

  const nodeProcess = getNodeProcess();
  if (!nodeProcess) return;

  globalState.__crmfyTelegramErrorAlertHandlersRegistered = true;

  nodeProcess.on("uncaughtException", (...args) => {
    const firstArg = args[0];
    if (firstArg instanceof Error) {
      notifyProcessErrorAlert("Uncaught exception", firstArg);
      return;
    }

    notifyProcessErrorAlert("Uncaught exception", new Error(String(firstArg)));
  });

  nodeProcess.on("unhandledRejection", (...args) => {
    const firstArg = args[0];
    if (firstArg instanceof Error) {
      if (isExpectedBackgroundTimeout(firstArg)) {
        logger.warn({ err: firstArg }, "Handled expected background timeout rejection")
        return;
      }
      notifyProcessErrorAlert("Unhandled promise rejection", firstArg);
      return;
    }

    notifyProcessErrorAlert("Unhandled promise rejection", new Error(String(firstArg)));
  });
}

function isExpectedBackgroundTimeout(error: Error): boolean {
  const enriched = error as Error & { code?: string };
  return (
    enriched.code === "TELEGRAM_TIMEOUT" ||
    /Telegram .* timed out after \d+ms/i.test(error.message)
  );
}

function detectEdgeRuntime(): boolean {
  const edgeRuntime = Reflect.get(globalThis as object, "EdgeRuntime");
  return typeof edgeRuntime === "string";
}

function getNodeProcess(): NodeProcessLike | null {
  const candidate = Reflect.get(globalThis as object, "process");
  if (typeof candidate !== "object" || candidate === null) return null;

  const on = Reflect.get(candidate, "on");
  if (typeof on !== "function") return null;

  return candidate as NodeProcessLike;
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
  const logMethod = durationMs > 100 ? logger.warn : logger.debug;
  logMethod({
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
  details?: Record<string, LogContextValue>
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
  details?: Record<string, LogContextValue>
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
