import { inspect } from 'node:util'
import { notifyTelegramServiceErrorAlert, type AlertArg } from './error-alerts'

function formatArgs(args: unknown[]): string {
  if (args.length === 0) return ''
  return ` ${args.map((value) => inspect(value, { depth: 5, colors: false, breakLength: Infinity })).join(' ')}`
}

function writeLog(stream: NodeJS.WriteStream, level: string, message: string, args: unknown[]): void {
  stream.write(`[${level}] ${message}${formatArgs(args)}\n`)
  if (level === 'ERROR') {
    notifyTelegramServiceErrorAlert(message, args.map(toAlertArg))
  }
}

function toAlertArg(value: unknown): AlertArg {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null ||
    value instanceof Error ||
    typeof value === 'object'
  ) {
    return value
  }

  return String(value)
}

export const logger = {
  info: (message: string, ...args: unknown[]) => writeLog(process.stdout, 'INFO', message, args),
  warn: (message: string, ...args: unknown[]) => writeLog(process.stderr, 'WARN', message, args),
  error: (message: string, ...args: unknown[]) => writeLog(process.stderr, 'ERROR', message, args),
  debug: (message: string, ...args: unknown[]) => {
    if (process.env.DEBUG === 'true') {
      writeLog(process.stdout, 'DEBUG', message, args)
    }
  },
}
