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

const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379")
const subRedis = new Redis(process.env.REDIS_URL || "redis://localhost:6379")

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
