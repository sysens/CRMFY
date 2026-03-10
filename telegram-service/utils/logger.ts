import { inspect } from 'node:util'

function formatArgs(args: unknown[]): string {
  if (args.length === 0) return ''
  return ` ${args.map((value) => inspect(value, { depth: 5, colors: false, breakLength: Infinity })).join(' ')}`
}

function writeLog(stream: NodeJS.WriteStream, level: string, message: string, args: unknown[]): void {
  stream.write(`[${level}] ${message}${formatArgs(args)}\n`)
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
