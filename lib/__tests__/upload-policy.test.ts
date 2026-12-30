import { describe, expect, it } from "vitest"

import { getUploadFileError, MAX_UPLOAD_FILE_SIZE_BYTES } from "@/lib/shared/upload-policy"

describe("getUploadFileError", () => {
  it.each([
    { name: "rasm.JPG", type: "image/jpeg", size: 10 },
    { name: "shartnoma.pdf", type: "", size: MAX_UPLOAD_FILE_SIZE_BYTES },
  ])("accepts $name", (file) => {
    expect(getUploadFileError(file)).toBeNull()
  })

  it.each([
    { name: "video.mp4", type: "video/mp4", size: 10 },
    { name: "hujjat.docx", type: "", size: 10 },
    { name: "rasm.png", type: "image/webp", size: 10 },
    { name: "nomsiz", type: "", size: 10 },
  ])("rejects the unsupported file $name", (file) => {
    expect(getUploadFileError(file)).toContain("faqat JPG, PNG va PDF")
  })

  it("rejects a file over the size limit", () => {
    expect(
      getUploadFileError({ name: "katta.pdf", type: "application/pdf", size: MAX_UPLOAD_FILE_SIZE_BYTES + 1 })
    ).toContain("10 MB")
  })
})
