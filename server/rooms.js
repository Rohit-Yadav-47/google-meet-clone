const { v4: uuidv4 } = require("uuid");

/**
 * In-memory room store.
 * Each room: { id, hostId, participants: Map<socketId, { id, name, joinedAt, audio, video }>, messages[], createdAt }
 */
const rooms = new Map();

function createRoom(hostSocketId, hostName) {
  const id = uuidv4().slice(0, 3) + "-" + uuidv4().slice(0, 4) + "-" + uuidv4().slice(0, 3);
  const room = {
    id,
    hostId: hostSocketId,
    participants: new Map(),
    messages: [],
    createdAt: Date.now(),
  };
  rooms.set(id, room);
  return room;
}

function getRoom(roomId) {
  return rooms.get(roomId) || null;
}

function joinRoom(roomId, socketId, name) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const participant = {
    id: socketId,
    name: name || "Guest",
    joinedAt: Date.now(),
    audio: true,
    video: true,
  };
  room.participants.set(socketId, participant);
  return participant;
}

function leaveRoom(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return null;

  const participant = room.participants.get(socketId);
  room.participants.delete(socketId);

  // If the room is empty, clean it up
  if (room.participants.size === 0) {
    rooms.delete(roomId);
    return { participant, roomDeleted: true };
  }

  // If the host left, transfer host to the next participant
  if (room.hostId === socketId) {
    const nextHost = room.participants.keys().next().value;
    room.hostId = nextHost;
  }

  return { participant, roomDeleted: false, newHostId: room.hostId };
}

function getRoomParticipants(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];
  return Array.from(room.participants.values());
}

function getParticipant(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return null;
  return room.participants.get(socketId) || null;
}

function updateParticipant(roomId, socketId, updates) {
  const room = rooms.get(roomId);
  if (!room) return null;
  const participant = room.participants.get(socketId);
  if (!participant) return null;
  Object.assign(participant, updates);
  return participant;
}

function addMessage(roomId, socketId, text) {
  const room = rooms.get(roomId);
  if (!room) return null;
  const participant = room.participants.get(socketId);
  if (!participant) return null;

  const message = {
    id: uuidv4(),
    senderId: socketId,
    senderName: participant.name,
    text,
    timestamp: Date.now(),
  };
  room.messages.push(message);

  // Keep only last 500 messages
  if (room.messages.length > 500) {
    room.messages = room.messages.slice(-500);
  }

  return message;
}

function getMessages(roomId) {
  const room = rooms.get(roomId);
  if (!room) return [];
  return room.messages;
}

function findRoomBySocket(socketId) {
  for (const [roomId, room] of rooms) {
    if (room.participants.has(socketId)) {
      return roomId;
    }
  }
  return null;
}

module.exports = {
  createRoom,
  getRoom,
  joinRoom,
  leaveRoom,
  getRoomParticipants,
  getParticipant,
  updateParticipant,
  addMessage,
  getMessages,
  findRoomBySocket,
};
