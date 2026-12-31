import { fileTypeFromBuffer } from "file-type"
import { describe, expect, it } from "vitest"

import { createVoiceFile, encodeWaveform } from "@/lib/client/voice-file"
import { isAllowedDetectedUploadFileType, isVoiceRecording } from "@/lib/shared/upload-policy"

const OPUS_HEAD = [...Buffer.from("OpusHead"), 1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0]

/** Firefox yozadigan ko'rinish: har paket alohida Ogg sahifasida */
function oggRecording(packets: number[][]): Uint8Array {
  return Uint8Array.from(
    packets.flatMap((packet) => [
      ...Buffer.from("OggS"),
      ...Array<number>(22).fill(0),
      Math.floor(packet.length / 255) + 1,
      ...Array<number>(Math.floor(packet.length / 255)).fill(255),
      packet.length % 255,
      ...packet,
    ])
  )
}

describe("voice file", () => {
  it("is a real Ogg Opus file that the upload API lets through, with the sound untouched", async () => {
    const audio = [[0x78, 1, 2, 3], [0x78, ...Array<number>(255).fill(7)], [0x78, ...Array<number>(600).fill(9)]]
    const recording = oggRecording([OPUS_HEAD, [...Buffer.from("OpusTags"), 0, 0, 0, 0, 0, 0, 0, 0], ...audio])

    const file = createVoiceFile(recording, [0.1, 0.9])
    const bytes = Buffer.from(await file.arrayBuffer())

    expect(isVoiceRecording(".ogg", file.type)).toBe(true)
    expect(isAllowedDetectedUploadFileType(await fileTypeFromBuffer(bytes))).toBe(true)
    const lastPage = bytes.lastIndexOf("OggS")
    expect(bytes[lastPage + 5]).toBe(4)
    expect(bytes.readBigInt64LE(lastPage + 6)).toBe(3n * 960n)
    expect(bytes.subarray(-audio.flat().length).equals(Buffer.from(audio.flat()))).toBe(true)
  })

  it("has the checksum that players look at", async () => {
    // Python'ning `ogg` hujjatidagi usul bilan alohida hisoblangan: maydon nol bo'lganda sahifaning CRC-32 (0x04c11db7)
    const bytes = Buffer.from(await createVoiceFile(oggRecording([OPUS_HEAD, [1], [0x78, 1]]), []).arrayBuffer())
    const page = bytes.subarray(0, 28 + OPUS_HEAD.length)
    const expected = page.readUInt32LE(22)
    const zeroed = Buffer.from(page)
    zeroed.writeUInt32LE(0, 22)
    let crc = 0
    for (const byte of zeroed) {
      for (let bit = 7; bit >= 0; bit -= 1) {
        const top = (crc >>> 31) ^ ((byte >> bit) & 1)
        crc = ((crc << 1) ^ (top ? 0x04c11db7 : 0)) >>> 0
      }
    }
    expect(expected).toBe(crc)
  })

  it("refuses a recording without Opus sound", () => {
    expect(() => createVoiceFile(Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x80]), [])).toThrow("No Opus audio")
  })

  it("draws the loudest moment as the highest bar", () => {
    const bars = [...Buffer.from(encodeWaveform([0, 0.25, 0.5]), "base64")]
    const bar = (index: number) =>
      (((bars[(index * 5) >> 3] | ((bars[((index * 5) >> 3) + 1] ?? 0) << 8)) >> ((index * 5) % 8)) & 31)
    expect([bar(0), bar(50), bar(99)]).toEqual([0, 16, 31])
  })
})
