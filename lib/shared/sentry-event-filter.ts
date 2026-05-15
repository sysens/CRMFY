interface SentryFrameLike {
  filename?: string
  absPath?: string
}

interface SentryExceptionValueLike {
  type?: string
  value?: string
  stacktrace?: {
    frames?: ReadonlyArray<SentryFrameLike>
  }
}

export interface SentryErrorEventLike {
  message?: string
  exception?: {
    values?: ReadonlyArray<SentryExceptionValueLike>
  }
}

const EXTENSION_CONNECTION_ERROR = "Could not establish connection. Receiving end does not exist."
const EXTENSION_ALLOWED_ERROR = "Cannot read properties of undefined (reading 'allowed')"

const EXTENSION_FRAME_PREFIXES = [
  "chrome-extension://",
  "moz-extension://",
  "safari-web-extension://",
] as const

function exceptionMessages(event: SentryErrorEventLike): string[] {
  const messages: string[] = []
  if (event.message) {
    messages.push(event.message)
  }

  for (const value of event.exception?.values ?? []) {
    if (value.value) {
      messages.push(value.value)
    }
  }

  return messages
}

function eventHasMessage(event: SentryErrorEventLike, message: string): boolean {
  return exceptionMessages(event).some((value) => value.includes(message))
}

function frameSource(frame: SentryFrameLike): string {
  return frame.filename ?? frame.absPath ?? ""
}

function isInjectedScriptFrame(frame: SentryFrameLike): boolean {
  const source = frameSource(frame)
  return (
    source === "app:///script.js" ||
    EXTENSION_FRAME_PREFIXES.some((prefix) => source.startsWith(prefix))
  )
}

function hasInjectedScriptFrame(event: SentryErrorEventLike): boolean {
  return (event.exception?.values ?? []).some((value) =>
    (value.stacktrace?.frames ?? []).some(isInjectedScriptFrame)
  )
}

export function shouldDropClientSentryEvent(event: SentryErrorEventLike): boolean {
  if (eventHasMessage(event, EXTENSION_CONNECTION_ERROR)) {
    return true
  }

  return eventHasMessage(event, EXTENSION_ALLOWED_ERROR) && hasInjectedScriptFrame(event)
}
