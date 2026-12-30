import { afterEach, expect, it, vi } from "vitest"

vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { sendHttpsmsMessage } from "@/lib/server/httpsms-client"

const send = (response: Response) => {
  vi.stubGlobal("fetch", vi.fn(async () => response))
  return sendHttpsmsMessage({ apiKey: "key", from: "+998900000001", to: "+998900000002", content: "Salom" })
}

afterEach(() => vi.unstubAllGlobals())

it("counts an SMS as sent only when httpSMS returns its id", async () => {
  await expect(send(Response.json({ data: { id: "sms-1" } }))).resolves.toMatchObject({ id: "sms-1" })
  await expect(send(new Response("<html></html>"))).rejects.toMatchObject({ status: 200, message: expect.stringContaining("tasdiqlamadi") })
  await expect(send(Response.json(null))).rejects.toThrow("tasdiqlamadi")
})

it("tells the caller why httpSMS refused", async () => {
  await expect(send(Response.json({ message: "wrong key" }, { status: 401 }))).rejects.toMatchObject({ status: 401, message: "wrong key" })
})
