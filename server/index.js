require("dotenv").config();

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const { registerSocketHandlers } = require("./socket");
const { createRoom, getRoom, getRoomParticipants } = require("./rooms");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  maxHttpBufferSize: 1e7, // 10MB for larger payloads
});

// Serve static files
app.use(express.static(path.join(__dirname, "..", "public")));
app.use(express.json());

// ── API Routes ──

// Room ID format: xxx-xxxx-xxx (hex segments)
const ROOM_ID_RE = /^[a-f0-9]{3}-[a-f0-9]{4}-[a-f0-9]{3}$/;

// Check if a room exists (used before joining)
app.get("/api/rooms/:roomId", (req, res) => {
  const { roomId } = req.params;

  if (!ROOM_ID_RE.test(roomId)) {
    return res.status(400).json({ error: "Invalid room ID format" });
  }

  const room = getRoom(roomId);
  if (!room) {
    return res.status(404).json({ error: "Room not found" });
  }
  res.json({
    id: room.id,
    participantCount: room.participants.size,
    createdAt: room.createdAt,
  });
});

// Create a new room (REST — no socket needed, so navigation won't kill the room)
app.post("/api/rooms", (_req, res) => {
  const room = createRoom(null, null);
  console.log(`[Room] Created ${room.id} via REST`);
  res.status(201).json({ roomId: room.id });
});

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

// SPA routing: serve meeting page for room URLs
app.get("/meeting/:roomId", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "meeting.html"));
});

// Fallback to index
app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

// ── Global error handler ──
app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON in request body" });
  }
  console.error("[Server] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// ── Register Socket.IO handlers ──
registerSocketHandlers(io);

// ── Start server ──
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  🎥 Google Meet Clone running at:`);
  console.log(`  ➜  Local:   http://localhost:${PORT}`);
  console.log(`  ➜  Network: http://${getLocalIP()}:${PORT}\n`);
});

function getLocalIP() {
  const os = require("os");
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}
