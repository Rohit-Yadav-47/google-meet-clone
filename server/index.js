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

// Check if a room exists (used before joining)
app.get("/api/rooms/:roomId", (req, res) => {
  const room = getRoom(req.params.roomId);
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
app.post("/api/rooms", (req, res) => {
  const room = createRoom(null, null);
  console.log(`[Room] Created ${room.id} via REST`);
  res.json({ roomId: room.id });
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
