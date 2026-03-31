import { describe, expect, it } from "vitest"

import { readUploadedFileToBuffer } from "@/lib/server/upload/read-uploaded-file"

describe("readUploadedFileToBuffer", () => {
  it("reads a blob stream into a buffer", async () => {
    const file = new File(
      [Buffer.from("hello "), Buffer.from("world")],
      "greeting.txt",
      { type: "text/plain" }
    )

    const result = await readUploadedFileToBuffer(file)

    expect(result.toString("utf8")).toBe("hello world")
  })

  it("fails when the read exceeds the configured max bytes", async () => {
    const file = new File([Buffer.from("abcdef", "utf8")], "large.txt", {
      type: "text/plain",
    })

    await expect(
      readUploadedFileToBuffer(file, { maxBytes: 4 })
    ).rejects.toThrow("UPLOAD_FILE_TOO_LARGE_WHILE_READING")
  })
})
