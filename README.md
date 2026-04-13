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

The server never touches your video or audio. It only relays the signaling messages (offers, answers, ICE candidates) that WebRTC needs to establish direct peer-to-peer connections between browsers.

### Architecture Overview

```mermaid
flowchart TB
    subgraph Clients
        LP[Landing Page<br/>index.html]
        MR[Meeting Room<br/>meeting.html + meeting.js]
    end

    subgraph Server["Express Server (index.js)"]
        API[REST API<br/>POST /api/rooms<br/>GET /api/rooms/:id]
        SIO[Socket.IO<br/>Signaling Relay]
        RM[rooms.js<br/>In-Memory Store]
    end

    LP -->|Create/Join Room| API
    MR -->|Join Room| SIO
    SIO <-->|Read/Write| RM
    API -->|Store Room| RM
```

### Meeting Flow

```mermaid
sequenceDiagram
    participant A as Browser A
    participant S as Socket.IO Server
    participant B as Browser B

    A->>S: POST /api/rooms
    S-->>A: roomId

    A->>S: room:join
    S-->>A: participant:joined

    B->>S: room:join
    S-->>B: participant:joined
    S-->>A: participant:joined

    Note over A,B: WebRTC Signaling via Socket.IO
    A->>S: webrtc:offer
    S->>B: webrtc:offer
    B->>S: webrtc:answer
    S->>A: webrtc:answer
    A->>S: webrtc:ice-candidate
    S->>B: webrtc:ice-candidate

    Note over A,B: Direct P2P Media Flow (Server Not Involved)
    A->>B: WebRTC Video
    B->>A: WebRTC Audio
```

### WebRTC Connection Flow

```mermaid
flowchart TD
    A[Participant Joins Room] --> B[Create RTCPeerConnection]
    B --> C[getUserMedia<br/>Camera + Microphone]
    C --> D[Add Tracks to Peer Connection]
    D --> E[createOffer]
    E --> F[setLocalDescription]
    F --> G[Send Offer via Socket.IO<br/>webrtc:offer]
    G --> H[Receive Answer via Socket.IO<br/>webrtc:answer]
    H --> I[setRemoteDescription]
    I --> J[Exchange ICE Candidates<br/>webrtc:ice-candidate]
    J --> K[P2P Connection ESTABLISHED<br/>Direct Media Flow]
```

### Socket.IO Event Flow

```mermaid
flowchart LR
    subgraph Inbound["Client → Server"]
        RJ[room:join]
        RO[webrtc:offer<br/>webrtc:answer<br/>webrtc:ice-candidate]
        MT[media:toggle-audio<br/>media:toggle-video]
        SS[media:screen-share-started<br/>media:screen-share-stopped]
        CM[chat:message]
        RS[reaction:send]
        RL[room:leave]
    end

    subgraph Actions["Server Actions"]
        CR[Create/Join Room]
        RR[Relay to Peer]
        BR[Broadcast to Room]
        ST[Store & Broadcast]
        RM[Remove Participant]
    end

    subgraph Outbound["Server → Client"]
        PJ[participant:joined<br/>participant:left]
        OW[webrtc:offer<br/>webrtc:answer<br/>webrtc:ice-candidate]
        PU[participant:updated]
        CMo[chat:message]
        RC[reaction:received]
    end

    RJ --> CR --> PJ
    RO --> RR --> OW
    MT --> BR --> PU
    SS --> BR --> PU
    CM --> ST --> CMo
    RS --> BR --> RC
    RL --> RM --> PJ
```

### Room Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Created: POST /api/rooms
    Created --> Active: First participant joins
    Active --> Active: Participant joins/leaves
    Active --> Deleted: Last participant leaves
    Deleted --> [*]

    note right of Created
        Room created in
        In-Memory Map
    end note

    note right of Active
        Tracks participants,
        chat history,
        host info
    end note
```

### Component Details

#### 1. Landing Page (`public/index.html`)

Entry point for users. Handles:
- **Room Creation**: Click "Start meeting" → `POST /api/rooms` → redirect to `/meeting/:roomId`
- **Room Joining**: Enter room ID or use shared link → navigate to meeting
- **Name Entry**: Modal prompts for display name before joining
- **Animations**: Smooth transitions and micro-interactions

#### 2. Meeting Room (`public/meeting.html` + `public/js/meeting.js`)

Core video conferencing interface with:
- **Video Grid**: Dynamic tile layout for participants
- **Control Bar**: Mute, camera, screen share, chat, people, leave
- **Chat Panel**: Toggleable real-time messaging
- **Reactions**: Emoji reactions on video tiles

#### 3. WebRTC Manager (in `meeting.js`)

Handles all WebRTC operations including:
- Creating peer connections per participant
- Exchanging SDP offers/answers
- Managing ICE candidates
- Track replacement for screen sharing

#### 4. Server Components

- **`server/index.js`**: Express server with REST API and static files
- **`server/socket.js`**: Socket.IO handlers for signaling, chat, reactions
- **`server/rooms.js`**: In-memory room/participant storage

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
