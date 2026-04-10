# meet

A minimal, self-hosted video meeting app. No accounts, no downloads, no tracking. Just open a link and talk.

**Live Demo:** https://google-meet-clone-hird.onrender.com

Built with WebRTC for peer-to-peer video/audio and Socket.IO for signaling. Runs on a single Node.js server.

## Quick start

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Click **Start meeting**, enter your name, and you're in. Share the URL with others to have them join.

For development with auto-reload:

```bash
npm run dev
```

## What it does

- **Video calls** — Peer-to-peer WebRTC connections. Up to ~8 participants (mesh topology).
- **Screen sharing** — Share your screen with one click. Uses `replaceTrack` so no renegotiation is needed.
- **In-meeting chat** — Real-time text chat via Socket.IO. Messages persist for the duration of the meeting.
- **Reactions** — Send emoji reactions that appear on your video tile.
- **Mic/camera controls** — Toggle on/off with visual indicators for all participants.
- **Keyboard shortcuts** — `m` mic, `v` camera, `s` screen share, `c` chat, `p` people.

## How it works

```
Browser A ──WebRTC──> Browser B
    \                   /
     \                 /
      Socket.IO Server
      (signaling only)
```

The server never touches your video or audio. It only relays the signaling messages (offers, answers, ICE candidates) that WebRTC needs to establish direct peer-to-peer connections between browsers.

### Flow

1. **Create room** — `POST /api/rooms` generates a unique room ID and stores it in memory.
2. **Join room** — Browser opens `/meeting/:roomId`, connects via Socket.IO, and emits `room:join`.
3. **Signaling** — When a new participant joins, existing participants exchange WebRTC offers/answers through the server.
4. **Media** — Once the WebRTC connection is established, video/audio flows directly between browsers. The server is not involved.
5. **Cleanup** — When the last participant leaves, the room is automatically deleted from memory.

### Screen sharing

Screen sharing works by calling `getDisplayMedia()` and then replacing the video track on all existing peer connections via `replaceTrack()`. This avoids full renegotiation. The server broadcasts a socket event so remote peers know to show the screen share view.

### Room management

Rooms are stored in a simple in-memory `Map`. No database. Each room tracks:
- Participant list (socket ID, name, audio/video state)
- Chat message history (last 500 messages)
- Host (auto-transfers if host leaves)

When the last person leaves, the room is deleted.

## Project structure

```
server/
  index.js        Express server, REST API, static file serving
  socket.js       Socket.IO event handlers (signaling, chat, media, reactions)
  rooms.js        In-memory room/participant store

public/
  index.html      Landing page (includes inline JS for modals, animations)
  meeting.html    Meeting room page
  css/
    style.css     Landing page styles
    meeting.css   Meeting room styles
  js/
    meeting.js    Meeting room logic (WebRTC, media controls, chat, UI)
```

**~3,200 lines total.** No build step, no bundler, no framework.

## Tech stack

| Layer | Tech |
|-------|------|
| Server | Node.js, Express |
| Signaling | Socket.IO |
| Video/Audio | WebRTC (browser native) |
| Frontend | Vanilla HTML/CSS/JS |
| STUN | Google's public STUN servers |

### Dependencies

Only 4 production dependencies:

- `express` — HTTP server and static files
- `socket.io` — WebSocket signaling
- `uuid` — Room ID generation
- `dotenv` — Environment config

## API

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/rooms` | Create a new room. Returns `{ roomId }`. |
| `GET` | `/api/rooms/:id` | Check if a room exists. Returns room info or 404. |
| `GET` | `/api/health` | Health check. Returns `{ status, uptime }`. |

## Socket events

| Event | Direction | Description |
|-------|-----------|-------------|
| `room:join` | client -> server | Join a room with name |
| `room:leave` | client -> server | Leave current room |
| `webrtc:offer` | client <-> server | Relay WebRTC offer to a specific peer |
| `webrtc:answer` | client <-> server | Relay WebRTC answer |
| `webrtc:ice-candidate` | client <-> server | Relay ICE candidate |
| `media:toggle-audio` | client -> server | Broadcast mic on/off state |
| `media:toggle-video` | client -> server | Broadcast camera on/off state |
| `media:screen-share-started` | client -> server | Notify peers of screen share |
| `media:screen-share-stopped` | client -> server | Notify peers screen share ended |
| `chat:message` | client <-> server | Send/receive chat messages |
| `reaction:send` | client -> server | Send emoji reaction |
| `participant:joined` | server -> client | Someone joined the room |
| `participant:left` | server -> client | Someone left the room |

## Limitations

- **Mesh topology** — Each participant connects to every other participant. Works well up to ~8 people. Beyond that, you'd need an SFU (Selective Forwarding Unit) like mediasoup.
- **In-memory storage** — Rooms don't survive server restarts. Fine for a single-server deployment.
- **No TURN server** — Uses only STUN for NAT traversal. Connections may fail behind strict corporate firewalls. Add a TURN server in the `ICE_SERVERS` config in `meeting.js` if needed.
- **No authentication** — Anyone with the room link can join. There's no lobby or admit/deny flow.
- **HTTP only** — WebRTC requires HTTPS in production (localhost is exempt). Deploy behind a reverse proxy with TLS for production use.

## Configuration

Create a `.env` file in the project root:

```
PORT=3000
NODE_ENV=development
```

## Deployment

Any Node.js host works. The app is a single process with no external dependencies (no database, no Redis, no file storage).

```bash
# Example: run on port 8080
PORT=8080 node server/index.js
```

For production, put it behind nginx/Caddy with TLS. WebRTC won't work over plain HTTP on non-localhost origins.

## License

MIT
