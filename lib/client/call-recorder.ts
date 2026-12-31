import { createVoiceFile, findRecorderType } from "@/lib/client/voice-file"

/**
 * Qo'ng'iroqdagi ikkala ovozni bitta faylga yozadi. Hammasi operatorning brauzerida bo'ladi:
 * suhbatdoshga boradigan ovoz va ulanish o'zgarmaydi.
 */
export class CallRecorder {
  private readonly context = new AudioContext()
  private readonly mix = new MediaStreamAudioDestinationNode(this.context, { channelCount: 1 })
  private readonly recorder: MediaRecorder
  private remote: MediaStreamAudioSourceNode | undefined

  constructor(microphone: MediaStream) {
    this.recorder = new MediaRecorder(this.mix.stream, { mimeType: findRecorderType(), audioBitsPerSecond: 24_000 })
    this.context.createMediaStreamSource(microphone).connect(this.mix)
  }

  /** Qayta kelishuvda suhbatdoshning ovozi yangi oqimda keladi: eskisining o'rnini oladi */
  setRemote(stream: MediaStream): void {
    this.remote?.disconnect()
    this.remote = this.context.createMediaStreamSource(stream)
    this.remote.connect(this.mix)
  }

  start(): void {
    this.recorder.start()
  }

  pause(): void {
    this.recorder.pause()
  }

  close(): void {
    void this.context.close()
  }

  finish(): Promise<File> {
    return new Promise((resolve, reject) => {
      this.recorder.ondataavailable = ({ data }) => {
        this.close()
        data
          .arrayBuffer()
          .then((bytes) => resolve(createVoiceFile(new Uint8Array(bytes), [])))
          .catch(reject)
      }
      this.recorder.stop()
    })
  }
}
