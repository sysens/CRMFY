import { createServer } from "http"
import { Server } from "socket.io"
import { Redis } from "ioredis"

const httpServer = createServer()
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
})

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379"
const allowInsecureTls = process.env.REDIS_TLS_INSECURE === "true"
const redisOptions = redisUrl.startsWith('rediss://') ? {
  tls: { rejectUnauthorized: !allowInsecureTls },
  maxRetriesPerRequest: 3,
  retryStrategy: (times: number) => {
    if (times > 3) return null
    return Math.min(times * 200, 2000)
  }
} : {}

const redis = new Redis(redisUrl, redisOptions)
const subRedis = new Redis(redisUrl, redisOptions)

subRedis.subscribe("realtime:events")

subRedis.on("message", (channel, message) => {
  if (channel === "realtime:events") {
    const { workspaceId, event, payload } = JSON.parse(message)
    io.to(`workspace:${workspaceId}`).emit(event, payload)
  }
})

io.on("connection", (socket) => {
  const workspaceId = socket.handshake.query.workspaceId as string
  if (workspaceId) {
    socket.join(`workspace:${workspaceId}`)
    console.log(`Socket ${socket.id} joined workspace:${workspaceId}`)
  }

  socket.on("typing", (data) => {
    socket.to(`workspace:${workspaceId}`).emit("typing", data)
  })

  socket.on("disconnect", () => {
    console.log(`Socket ${socket.id} disconnected`)
  })
})

const PORT = process.env.SOCKET_PORT || 3001
httpServer.listen(PORT, () => {
  console.log(`Socket.io server running on port ${PORT}`)
})
