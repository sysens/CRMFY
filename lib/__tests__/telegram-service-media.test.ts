import bigInt from "big-integer"
import type { Redis } from "ioredis"
import { Api, type TelegramClient } from "telegram"
import { CustomFile } from "telegram/client/uploads"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const s3Send = vi.fn()

vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: {} }))
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class {
    send = s3Send
  },
  PutObjectCommand: class {
    constructor(public input: Record<string, unknown>) {}
  },
}))

const publish = vi.fn()
const publisher = {
  status: "ready",
  publish,
  get: vi.fn(async () => null),
  setex: vi.fn(async () => "OK"),
}

const lastPayload = () => JSON.parse(publish.mock.calls.at(-1)?.[1] as string) as Record<string, unknown>

async function useClient(client: Record<string, unknown>) {
  const { activeClients } = await import("../../telegram-service/state")
  activeClients.set("acc-1", { connected: true, ...client } as unknown as TelegramClient)
}

beforeEach(() => {
  vi.clearAllMocks()
  publish.mockResolvedValue(1)
  s3Send.mockResolvedValue({})
  // If the SDK mock ever stops applying, uploads must fail locally instead of reaching R2.
  vi.stubEnv("R2_ACCOUNT_ID", "127.0.0.1:1/")
  vi.stubEnv("R2_ACCESS_KEY_ID", "key")
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "secret")
  vi.stubEnv("R2_BUCKET_NAME", "bucket")
  vi.stubEnv("R2_PUBLIC_DOMAIN", "https://cdn.test")
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("telegram-service send", () => {
  const peer = new Api.InputPeerUser({ userId: bigInt(42), accessHash: bigInt(7) })

  it("matnni Markdown'siz yuboradi", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const sendMessage = vi.fn(async () => ({ id: 9 }))
    await useClient({ getInputEntity: vi.fn(async () => peer), sendMessage })

    const text = "O`quv to`lovi **5 mln** so`m"
    await handleSendMessage(publisher as unknown as Redis, { channelAccountId: "acc-1", chatId: "42", text, messageId: "m-1" })

    expect(sendMessage).toHaveBeenCalledWith(peer, { message: text, parseMode: false })
    expect(lastPayload()).toMatchObject({ messageId: "m-1", success: true, externalMessageId: 9 })
  })

  it("ilovani asl nomi bilan fayl sifatida yuboradi", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const sendFile = vi.fn(async (_peer: unknown, _params: { file: CustomFile }) => ({ id: 9 }))
    await useClient({ getInputEntity: vi.fn(async () => peer), sendFile })
    vi.stubGlobal("fetch", vi.fn(async () => new Response("docx", {
      headers: {
        "content-disposition": `inline; filename="_______ 1.docx"; filename*=UTF-8''${encodeURIComponent("Шартнома 1.docx")}`,
      },
    })))

    await handleSendMessage(publisher as unknown as Redis, {
      channelAccountId: "acc-1",
      chatId: "42",
      text: "`izoh`",
      messageId: "m-1",
      media: { url: "https://cdn.test/uploads/ws-1/abc/-1.docx" },
    })

    const params = sendFile.mock.calls[0]?.[1]
    expect(params).toMatchObject({ caption: "`izoh`", parseMode: false })
    expect(params?.file).toBeInstanceOf(CustomFile)
    expect(params?.file).toMatchObject({ name: "Шартнома 1.docx", size: 4 })
  })

  it("yuklab bo'lmagan ilova uchun xato qaytaradi", async () => {
    const { handleSendMessage } = await import("../../telegram-service/handlers/send")
    const sendFile = vi.fn()
    await useClient({ getInputEntity: vi.fn(async () => peer), sendFile })
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })))

    await handleSendMessage(publisher as unknown as Redis, {
      channelAccountId: "acc-1",
      chatId: "42",
      text: "",
      messageId: "m-1",
      media: { url: "https://cdn.test/uploads/ws-1/abc/a.docx" },
    })

    expect(sendFile).not.toHaveBeenCalled()
    expect(lastPayload()).toMatchObject({ messageId: "m-1", success: false })
  })
})

describe("telegram-service media", () => {
  it.each([
    [{ fileName: "../Паспорт №1.pdf", mediaType: "application/pdf" }, "document_123_Паспорт_1.pdf", "application/pdf", "inline"],
    [{ fileName: "diplom.docx", mediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, "document_123_diplom.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "attachment"],
    [{ fileName: "page.html", mediaType: "text/html" }, "document_123_page.html", "application/octet-stream", "attachment"],
    [{ fileName: "document_123", mediaType: "audio/ogg" }, "document_123", "audio/ogg", undefined],
    [{ mediaType: "video_note" }, "document_123", "video/mp4", undefined],
    [{}, "document_123", "application/octet-stream", undefined],
  ])("hujjat %j o'z nomi va turi bilan saqlanadi", async (sent, storedName, contentType, disposition) => {
    const { handleDownloadMedia } = await import("../../telegram-service/handlers/download-media")
    await useClient({ downloadFile: vi.fn(async () => Buffer.from("data")) })

    await handleDownloadMedia(publisher as unknown as Redis, {
      channelAccountId: "acc-1",
      workspaceId: "ws-1",
      requestId: "r-1",
      fileId: "123_456_cmVm",
      ...sent,
    })

    const input = s3Send.mock.calls[0]?.[0].input as Record<string, string | undefined>
    expect(input).toMatchObject({ Key: `ws-1/telegram/${storedName}`, ContentType: contentType })
    expect(input.ContentDisposition?.split(";")[0]).toBe(disposition)
    expect(lastPayload()).toMatchObject({
      success: true,
      url: `https://cdn.test/ws-1/telegram/${encodeURIComponent(storedName)}`,
    })
  })

  it("rasmni o'zida bor eng katta o'lchamda so'raydi", async () => {
    const { extractMediaInfo } = await import("../../telegram-service/utils/utils")
    const { handleDownloadMedia } = await import("../../telegram-service/handlers/download-media")
    const downloadFile = vi.fn(async (_location: Api.InputPhotoFileLocation) => Buffer.from("data"))
    await useClient({ downloadFile })
    const photo = new Api.Photo({
      id: bigInt(5),
      accessHash: bigInt(-6),
      fileReference: Buffer.from("ref"),
      date: 1,
      dcId: 2,
      sizes: [
        new Api.PhotoStrippedSize({ type: "i", bytes: Buffer.alloc(900) }),
        new Api.PhotoSize({ type: "m", w: 320, h: 320, size: 100 }),
        new Api.PhotoSizeProgressive({ type: "x", w: 600, h: 600, sizes: [50, 400] }),
      ],
    })
    const info = extractMediaInfo({ media: new Api.MessageMediaPhoto({ photo }) } as Api.Message)
    expect(info).toMatchObject({ fileId: "photo_5_-6_cmVm_x", fileSize: 400 })

    // The second id was saved before the size was part of it.
    for (const fileId of [info?.fileId ?? "", "photo_5_-6_cmVm"]) {
      await handleDownloadMedia(publisher as unknown as Redis, {
        channelAccountId: "acc-1",
        workspaceId: "ws-1",
        requestId: "r-1",
        fileId,
      })
    }

    expect(downloadFile.mock.calls.map(([location]) => location.thumbSize)).toEqual(["x", "y"])
    expect(downloadFile.mock.calls[0]?.[0].fileReference.toString()).toBe("ref")
  })

  it("hujjat hajmini fayl kaliti bilan birga beradi, juda kattasini yuklamaydi", async () => {
    const { extractMediaInfo } = await import("../../telegram-service/utils/utils")
    const { handleDownloadMedia } = await import("../../telegram-service/handlers/download-media")
    const downloadFile = vi.fn()
    await useClient({ downloadFile })
    const size = 200 * 1024 * 1024
    const document = new Api.Document({
      id: bigInt(7),
      accessHash: bigInt(8),
      fileReference: Buffer.from("ref"),
      date: 1,
      mimeType: "video/mp4",
      size: bigInt(size),
      dcId: 2,
      attributes: [],
    })
    const info = extractMediaInfo({ media: new Api.MessageMediaDocument({ document }) } as Api.Message)
    expect(info).toMatchObject({ fileId: `7_8_cmVm_${size}`, fileSize: size })

    await handleDownloadMedia(publisher as unknown as Redis, {
      channelAccountId: "acc-1",
      workspaceId: "ws-1",
      requestId: "r-1",
      fileId: info?.fileId ?? "",
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(lastPayload()).toMatchObject({ success: false, code: "FILE_TOO_LARGE" })
  })

  it("lokatsiya va so'rovnomani o'qiladigan matnga aylantiradi", async () => {
    const { getMessageText } = await import("../../telegram-service/utils/utils")
    const geo = new Api.GeoPoint({ long: 69.24, lat: 41.31, accessHash: bigInt(1) })
    const mapLink = "https://www.google.com/maps?q=41.31,69.24"

    expect(getMessageText({ message: "", media: new Api.MessageMediaGeo({ geo }) })).toBe(`Joylashuv: ${mapLink}`)
    expect(
      getMessageText({
        message: "",
        media: new Api.MessageMediaVenue({ geo, title: "Ofis", address: "Amir Temur 1", provider: "", venueId: "", venueType: "" }),
      })
    ).toBe(`Joylashuv: Ofis, Amir Temur 1\n${mapLink}`)
    expect(
      getMessageText({
        message: "",
        media: new Api.MessageMediaPoll({
          poll: new Api.Poll({
            id: bigInt(1),
            question: new Api.TextWithEntities({ text: "Qachon kelasiz?", entities: [] }),
            answers: [],
          }),
          results: new Api.PollResults({}),
        }),
      })
    ).toBe("So'rovnoma: Qachon kelasiz?")
    expect(getMessageText({ message: "salom", media: undefined })).toBe("salom")
  })
})
