const rooms = require("./rooms");

function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    console.log(`[Socket] Connected: ${socket.id}`);

    // ── Join Room ──
    socket.on("room:join", ({ roomId, name }, callback) => {
      const room = rooms.getRoom(roomId);
      if (!room) {
        return callback({ success: false, error: "Room not found" });
      }

      if (room.participants.has(socket.id)) {
        return callback({ success: false, error: "Already in this room" });
      }

      const participant = rooms.joinRoom(roomId, socket.id, name);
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

      console.log(`[Room] ${name} joined ${roomId} (${room.participants.size} participants)`);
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
    socket.on("webrtc:offer", ({ to, offer, roomId }) => {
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
    socket.on("webrtc:answer", ({ to, answer, roomId }) => {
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
    socket.on("webrtc:ice-candidate", ({ to, candidate }) => {
      io.to(to).emit("webrtc:ice-candidate", {
        from: socket.id,
        candidate,
      });
    });

    // ── Toggle Audio ──
    socket.on("media:toggle-audio", ({ roomId, enabled }) => {
      const roomData = rooms.getRoom(roomId);
      if (!roomData) return;

      rooms.updateParticipant(roomId, socket.id, { audio: enabled });
      socket.to(roomId).emit("participant:audio-toggle", {
        participantId: socket.id,
        enabled,
      });
    });

    // ── Toggle Video ──
    socket.on("media:toggle-video", ({ roomId, enabled }) => {
      const roomData = rooms.getRoom(roomId);
      if (!roomData) return;

      rooms.updateParticipant(roomId, socket.id, { video: enabled });
      socket.to(roomId).emit("participant:video-toggle", {
        participantId: socket.id,
        enabled,
      });
    });

    // ── Screen Share Started ──
    socket.on("media:screen-share-started", ({ roomId }) => {
      socket.to(roomId).emit("participant:screen-share-started", {
        participantId: socket.id,
      });
    });

    // ── Screen Share Stopped ──
    socket.on("media:screen-share-stopped", ({ roomId }) => {
      socket.to(roomId).emit("participant:screen-share-stopped", {
        participantId: socket.id,
      });
    });

    // ── Chat Message ──
    socket.on("chat:message", ({ roomId, text }) => {
      if (!text || !text.trim()) return;
      const message = rooms.addMessage(roomId, socket.id, text.trim());
      if (message) {
        io.in(roomId).emit("chat:message", message);
      }
    });

    // ── Reaction ──
    socket.on("reaction:send", ({ roomId, emoji }) => {
      const participant = rooms.getParticipant(roomId, socket.id);
      if (!participant) return;
      io.in(roomId).emit("reaction:received", {
        participantId: socket.id,
        participantName: participant.name,
        emoji,
      });
    });

    // ── Leave Room ──
    socket.on("room:leave", ({ roomId }) => {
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
