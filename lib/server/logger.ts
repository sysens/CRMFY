import pino from "pino";
import {
  type ErrorAlertLogArg,
  flushErrorAlerts,
  notifyTelegramErrorAlertFromLoggerArgs,
  sanitizeText,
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
  on(eventName: string, listener: (...args: readonly unknown[]) => void): void;
  exit?: (code?: number) => void;
}

type FatalProcessEvent = "uncaughtException" | "unhandledRejection";

/**
 * Fatal process xatosidan keyin o'zini to'xtatishi (va orkestrator qayta
 * ishga tushirishi) kerak bo'lgan background process rollari. Next.js web
 * server (CRMFY_PROCESS_ROLE bo'sh yoki "web") faqat loglaydi — u o'z
 * handlerlariga ega va bitta so'rov xatosi butun serverni o'chirmasligi kerak.
 */
const EXIT_ON_FATAL_PROCESS_ROLES = new Set(["worker", "whatsapp", "telegram", "cron"]);
const FATAL_EXIT_ALERT_FLUSH_TIMEOUT_MS = 3_000;
const FATAL_EXIT_LOG_FLUSH_TIMEOUT_MS = 1_000;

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
  serializers: {
    err: (error: Error) => {
      const serialized = pino.stdSerializers.err(error) as pino.SerializedError & { path?: unknown };
      // A failed fetch keeps the whole address here, and Telegram's contains the bot token.
      if (typeof serialized?.path === "string") serialized.path = sanitizeText(serialized.path);
      return serialized;
    },
  },
  redact: {
    paths: [
      "sessionId",
      "*.sessionId",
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
    handleFatalProcessError("uncaughtException", "Uncaught exception", toError(args[0]), nodeProcess);
  });

  nodeProcess.on("unhandledRejection", (...args) => {
    const error = toError(args[0]);
    if (isExpectedBackgroundTimeout(error)) {
      logger.warn({ err: error }, "Handled expected background timeout rejection");
      return;
    }

    handleFatalProcessError("unhandledRejection", "Unhandled promise rejection", error, nodeProcess);
  });
}

let fatalExitInProgress = false;

function getProcessRole(): string {
  return process.env.CRMFY_PROCESS_ROLE?.trim().toLowerCase() || "web";
}

function shouldExitOnFatalProcessError(event: FatalProcessEvent, role: string): boolean {
  if (!EXIT_ON_FATAL_PROCESS_ROLES.has(role)) return false;

  if (event === "unhandledRejection") {
    const flag = process.env.CRMFY_EXIT_ON_UNHANDLED_REJECTION?.trim().toLowerCase();
    if (flag === "false" || flag === "0" || flag === "off") return false;
  }

  return true;
}

function handleFatalProcessError(
  event: FatalProcessEvent,
  message: string,
  error: Error,
  nodeProcess: NodeProcessLike
): void {
  const processRole = getProcessRole();
  const willExit = shouldExitOnFatalProcessError(event, processRole) && typeof nodeProcess.exit === "function";

  // Har doim stdout'ga fatal log yoziladi (Telegram alert sozlanmagan bo'lsa ham).
  // logMethod hook fatal darajadagi yozuv uchun Telegram alertni ham navbatga qo'yadi.
  writeFatalLog({ err: error, event, processRole, willExit }, message);

  if (!willExit || fatalExitInProgress) return;
  fatalExitInProgress = true;
  void flushAndExit(nodeProcess, 1);
}

function writeFatalLog(context: { err: Error; event: FatalProcessEvent; processRole: string; willExit: boolean }, message: string): void {
  try {
    if (typeof logger.fatal === "function") {
      logger.fatal(context, message);
      return;
    }
    logger.error(context, message);
  } catch {
    // Logger nosoz bo'lsa ham process handler o'zi throw qilmasligi kerak.
  }
}

async function flushAndExit(nodeProcess: NodeProcessLike, exitCode: number): Promise<void> {
  try {
    await flushErrorAlerts(FATAL_EXIT_ALERT_FLUSH_TIMEOUT_MS);
  } catch {
    // ignore — exit baribir bajariladi
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, FATAL_EXIT_LOG_FLUSH_TIMEOUT_MS);
    try {
      if (typeof logger.flush !== "function") {
        clearTimeout(timer);
        resolve();
        return;
      }
      logger.flush(() => {
        clearTimeout(timer);
        resolve();
      });
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });

  nodeProcess.exit?.(exitCode);
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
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
