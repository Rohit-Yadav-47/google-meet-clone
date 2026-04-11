const rooms = require("./rooms");

const MAX_NAME_LENGTH = 50;
const MAX_CHAT_LENGTH = 2000;
const MAX_EMOJI_LENGTH = 32;

function isNonEmptyString(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    console.log(`[Socket] Connected: ${socket.id}`);

    // ── Join Room ──
    socket.on("room:join", (data, callback) => {
      if (typeof callback !== "function") return;
      if (!data || typeof data !== "object") {
        return callback({ success: false, error: "Invalid payload" });
      }

      const { roomId, name } = data;

      if (!isNonEmptyString(roomId)) {
        return callback({ success: false, error: "roomId is required" });
      }

      const sanitizedName =
        isNonEmptyString(name) ? name.trim().slice(0, MAX_NAME_LENGTH) : "Guest";

      const room = rooms.getRoom(roomId);
      if (!room) {
        return callback({ success: false, error: "Room not found" });
      }

      if (room.participants.has(socket.id)) {
        return callback({ success: false, error: "Already in this room" });
      }

      const participant = rooms.joinRoom(roomId, socket.id, sanitizedName);
      socket.join(roomId);

      // Notify existing participants
      socket.to(roomId).emit("participant:joined", {
        participant,
        participants: rooms.getRoomParticipants(roomId),
      });

      // Send existing participants and chat history to the joiner
      const existingParticipants = rooms.getRoomParticipants(roomId).filter(
        (p) => p.id !== socket.id
      );

      console.log(`[Room] ${sanitizedName} joined ${roomId} (${room.participants.size} participants)`);
      callback({
        success: true,
        roomId,
        participant,
        participants: existingParticipants,
        messages: rooms.getMessages(roomId),
        isHost: room.hostId === socket.id,
      });
    });

    // ── WebRTC Signaling: Offer ──
    socket.on("webrtc:offer", (data) => {
      if (!data || typeof data !== "object") return;
      const { to, offer, roomId } = data;
      if (!isNonEmptyString(to) || !offer || !isNonEmptyString(roomId)) return;

      const sender = rooms.getParticipant(roomId, socket.id);
      if (!sender) return;
      io.to(to).emit("webrtc:offer", {
        from: socket.id,
        offer,
        senderName: sender.name,
        senderAudio: sender.audio,
        senderVideo: sender.video,
      });
    });

    // ── WebRTC Signaling: Answer ──
    socket.on("webrtc:answer", (data) => {
      if (!data || typeof data !== "object") return;
      const { to, answer, roomId } = data;
      if (!isNonEmptyString(to) || !answer || !isNonEmptyString(roomId)) return;

      const sender = rooms.getParticipant(roomId, socket.id);
      if (!sender) return;
      io.to(to).emit("webrtc:answer", {
        from: socket.id,
        answer,
        senderName: sender.name,
        senderAudio: sender.audio,
        senderVideo: sender.video,
      });
    });

    // ── WebRTC Signaling: ICE Candidate ──
    socket.on("webrtc:ice-candidate", (data) => {
      if (!data || typeof data !== "object") return;
      const { to, candidate } = data;
      if (!isNonEmptyString(to) || !candidate) return;

      io.to(to).emit("webrtc:ice-candidate", {
        from: socket.id,
        candidate,
      });
    });

    // ── Toggle Audio ──
    socket.on("media:toggle-audio", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId, enabled } = data;
      if (!isNonEmptyString(roomId) || typeof enabled !== "boolean") return;

      const roomData = rooms.getRoom(roomId);
      if (!roomData) return;

      if (!rooms.getParticipant(roomId, socket.id)) return;

      rooms.updateParticipant(roomId, socket.id, { audio: enabled });
      socket.to(roomId).emit("participant:audio-toggle", {
        participantId: socket.id,
        enabled,
      });
    });

    // ── Toggle Video ──
    socket.on("media:toggle-video", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId, enabled } = data;
      if (!isNonEmptyString(roomId) || typeof enabled !== "boolean") return;

      const roomData = rooms.getRoom(roomId);
      if (!roomData) return;

      if (!rooms.getParticipant(roomId, socket.id)) return;

      rooms.updateParticipant(roomId, socket.id, { video: enabled });
      socket.to(roomId).emit("participant:video-toggle", {
        participantId: socket.id,
        enabled,
      });
    });

    // ── Screen Share Started ──
    socket.on("media:screen-share-started", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId } = data;
      if (!isNonEmptyString(roomId)) return;
      if (!rooms.getParticipant(roomId, socket.id)) return;

      socket.to(roomId).emit("participant:screen-share-started", {
        participantId: socket.id,
      });
    });

    // ── Screen Share Stopped ──
    socket.on("media:screen-share-stopped", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId } = data;
      if (!isNonEmptyString(roomId)) return;
      if (!rooms.getParticipant(roomId, socket.id)) return;

      socket.to(roomId).emit("participant:screen-share-stopped", {
        participantId: socket.id,
      });
    });

    // ── Chat Message ──
    socket.on("chat:message", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId, text } = data;
      if (!isNonEmptyString(roomId) || !isNonEmptyString(text)) return;

      const trimmed = text.trim().slice(0, MAX_CHAT_LENGTH);
      const message = rooms.addMessage(roomId, socket.id, trimmed);
      if (message) {
        io.in(roomId).emit("chat:message", message);
      }
    });

    // ── Reaction ──
    socket.on("reaction:send", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId, emoji } = data;
      if (!isNonEmptyString(roomId) || !isNonEmptyString(emoji)) return;
      if (emoji.length > MAX_EMOJI_LENGTH) return;

      const participant = rooms.getParticipant(roomId, socket.id);
      if (!participant) return;
      io.in(roomId).emit("reaction:received", {
        participantId: socket.id,
        participantName: participant.name,
        emoji,
      });
    });

    // ── Leave Room ──
    socket.on("room:leave", (data) => {
      if (!data || typeof data !== "object") return;
      const { roomId } = data;
      if (!isNonEmptyString(roomId)) return;
      handleLeave(socket, io, roomId);
    });

    // ── Disconnect ──
    socket.on("disconnect", () => {
      console.log(`[Socket] Disconnected: ${socket.id}`);
      const roomId = rooms.findRoomBySocket(socket.id);
      if (roomId) {
        handleLeave(socket, io, roomId);
      }
    });
  });
}

function handleLeave(socket, io, roomId) {
  const result = rooms.leaveRoom(roomId, socket.id);
  if (!result) return;

  socket.leave(roomId);

  if (!result.roomDeleted) {
    io.in(roomId).emit("participant:left", {
      participantId: socket.id,
      participantName: result.participant?.name,
      participants: rooms.getRoomParticipants(roomId),
      newHostId: result.newHostId,
    });
  }

  console.log(
    `[Room] ${result.participant?.name} left ${roomId}${result.roomDeleted ? " (room deleted)" : ""}`
  );
}

module.exports = { registerSocketHandlers };
