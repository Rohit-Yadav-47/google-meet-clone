(() => {
  const ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];

  const state = {
    socket: null, roomId: null, myName: "", myId: null,
    localStream: null, screenStream: null,
    peers: new Map(),
    micEnabled: true, camEnabled: true,
    isScreenSharing: false, isChatOpen: false, isParticipantsOpen: false,
    unreadMessages: 0,
  };

  const $ = (id) => document.getElementById(id);
  const dom = {
    videoGrid: $("videoGrid"), localVideo: $("localVideo"),
    localTile: $("localTile"), localVideoOff: $("localVideoOff"),
    localAvatar: $("localAvatar"), localName: $("localName"),
    localMicIcon: $("localMicIcon"),
    roomIdDisplay: $("roomIdDisplay"), controlsClock: $("controlsClock"),
    pCount: $("pCount"),
    btnMic: $("btnMic"), btnCamera: $("btnCamera"),
    btnScreenShare: $("btnScreenShare"), btnReaction: $("btnReaction"),
    btnLeave: $("btnLeave"), btnToggleChat: $("btnToggleChat"),
    btnToggleParticipants: $("btnToggleParticipants"), btnCopyLink: $("btnCopyLink"),
    sidebar: $("sidebar"), panelParticipants: $("panelParticipants"),
    panelChat: $("panelChat"), participantList: $("participantList"),
    btnCloseParticipants: $("btnCloseParticipants"), btnCloseChat: $("btnCloseChat"),
    chatMessages: $("chatMessages"), chatInput: $("chatInput"),
    btnSendChat: $("btnSendChat"), chatBadge: $("chatBadge"),
    screenShareView: $("screenShareView"), screenShareVideo: $("screenShareVideo"),
    screenShareName: $("screenShareName"),
    reactionPicker: $("reactionPicker"), toastContainer: $("toastContainer"),
  };

  // ── Init ──
  async function init() {
    state.roomId = window.location.pathname.split("/").pop();
    if (!state.roomId) { window.location.href = "/"; return; }

    state.myName = localStorage.getItem("meetup-name") || "Guest";
    state.micEnabled = localStorage.getItem("meetup-mic") !== "false";
    state.camEnabled = localStorage.getItem("meetup-cam") !== "false";

    dom.roomIdDisplay.textContent = state.roomId;
    dom.localName.textContent = state.myName + " (You)";
    dom.localAvatar.textContent = state.myName.charAt(0).toUpperCase();
    document.title = state.roomId + " — Meeting";

    updateClock();
    setInterval(updateClock, 30000);
    await startLocalMedia();
    connectSocket();
    bindControls();
    bindKeys();
    updateGrid();
  }

  // ── Media ──
  async function startLocalMedia() {
    try {
      state.localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      try {
        state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        state.camEnabled = false;
      } catch {
        state.localStream = new MediaStream();
        state.micEnabled = false;
        state.camEnabled = false;
      }
    }
    dom.localVideo.srcObject = state.localStream;
    state.localStream.getAudioTracks().forEach((t) => (t.enabled = state.micEnabled));
    state.localStream.getVideoTracks().forEach((t) => (t.enabled = state.camEnabled));
    updateMicUI();
    updateCamUI();
  }

  // ── Socket ──
  function connectSocket() {
    state.socket = io();

    state.socket.on("connect", () => {
      state.myId = state.socket.id;
      dom.localTile.dataset.peerId = state.myId;

      state.socket.emit("room:join", { roomId: state.roomId, name: state.myName }, (res) => {
        if (!res.success) {
          showToast(res.error || "Failed to join");
          setTimeout(() => (window.location.href = "/"), 2000);
          return;
        }
        res.messages.forEach((m) => appendChat(m, false));
        res.participants.forEach((p) => createPeer(p.id, true, p.name, p.audio, p.video));
        updatePCount();
      });
    });

    // Signaling
    state.socket.on("webrtc:offer", async ({ from, offer, senderName, senderAudio, senderVideo }) => {
      const peer = createPeer(from, false, senderName, senderAudio, senderVideo);
      await peer.conn.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await peer.conn.createAnswer();
      await peer.conn.setLocalDescription(answer);
      state.socket.emit("webrtc:answer", { to: from, answer: peer.conn.localDescription, roomId: state.roomId });
    });

    state.socket.on("webrtc:answer", async ({ from, answer, senderName, senderAudio, senderVideo }) => {
      const p = state.peers.get(from);
      if (!p) return;
      p.name = senderName; p.audio = senderAudio; p.video = senderVideo;
      await p.conn.setRemoteDescription(new RTCSessionDescription(answer));
    });

    state.socket.on("webrtc:ice-candidate", async ({ from, candidate }) => {
      const p = state.peers.get(from);
      if (p && candidate) await p.conn.addIceCandidate(new RTCIceCandidate(candidate));
    });

    // Participants
    state.socket.on("participant:joined", ({ participant }) => { showToast(`${participant.name} joined`); updatePCount(); updatePList(); });
    state.socket.on("participant:left", ({ participantId, participantName }) => { removePeer(participantId); showToast(`${participantName} left`); updatePCount(); updatePList(); });
    state.socket.on("participant:audio-toggle", ({ participantId, enabled }) => { const p = state.peers.get(participantId); if (p) { p.audio = enabled; updatePeerMic(participantId, enabled); updatePList(); } });
    state.socket.on("participant:video-toggle", ({ participantId, enabled }) => { const p = state.peers.get(participantId); if (p) { p.video = enabled; updatePeerCam(participantId, enabled); updatePList(); } });

    // Screen share
    state.socket.on("participant:screen-share-started", ({ participantId }) => {
      const p = state.peers.get(participantId);
      if (!p) return;
      p.sharing = true;
      showToast(`${p.name} is presenting`);
      if (p.stream) { dom.screenShareVideo.srcObject = p.stream; dom.screenShareName.textContent = p.name; dom.screenShareView.hidden = false; }
    });
    state.socket.on("participant:screen-share-stopped", ({ participantId }) => {
      const p = state.peers.get(participantId);
      if (p) p.sharing = false;
      dom.screenShareView.hidden = true;
    });

    // Chat
    state.socket.on("chat:message", (m) => {
      appendChat(m, true);
      if (!state.isChatOpen && m.senderId !== state.myId) {
        state.unreadMessages++;
        dom.chatBadge.textContent = state.unreadMessages;
        dom.chatBadge.hidden = false;
      }
    });

    // Reactions
    state.socket.on("reaction:received", ({ participantId, emoji }) => {
      showReaction(participantId === state.myId ? "local" : participantId, emoji);
    });

    state.socket.on("disconnect", () => showToast("Reconnecting..."));
  }

  // ── Peer connection ──
  function createPeer(id, initiator, name, audio, video) {
    if (state.peers.has(id)) state.peers.get(id).conn.close();

    const conn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { conn, stream: null, name: name || "Guest", audio: audio !== false, video: video !== false };
    state.peers.set(id, peer);

    state.localStream?.getTracks().forEach((t) => conn.addTrack(t, state.localStream));

    conn.ontrack = (e) => {
      const [s] = e.streams;
      if (!s) return;
      peer.stream = s;
      let tile = document.querySelector(`.tile[data-peer-id="${id}"]`);
      if (!tile) tile = makeTile(id, peer.name);
      tile.querySelector("video").srcObject = s;
      updatePeerCam(id, peer.video);
      updatePeerMic(id, peer.audio);
      updateGrid();
      updatePList();
    };

    conn.onicecandidate = (e) => { if (e.candidate) state.socket.emit("webrtc:ice-candidate", { to: id, candidate: e.candidate }); };
    conn.onconnectionstatechange = () => { if (conn.connectionState === "failed") removePeer(id); };

    if (initiator) {
      conn.createOffer().then((o) => conn.setLocalDescription(o)).then(() => {
        state.socket.emit("webrtc:offer", { to: id, offer: conn.localDescription, roomId: state.roomId });
      });
    }

    if (!document.querySelector(`.tile[data-peer-id="${id}"]`)) { makeTile(id, peer.name); updateGrid(); }
    return peer;
  }

  function makeTile(id, name) {
    const t = document.createElement("div");
    t.className = "tile";
    t.dataset.peerId = id;
    const c = (name || "G").charAt(0).toUpperCase();
    t.innerHTML = `
      <video autoplay playsinline></video>
      <div class="tile__off" hidden><div class="tile__avatar">${c}</div></div>
      <span class="tile__name">${esc(name)}</span>
      <span class="tile__mic" hidden><span class="material-icons-round">mic_off</span></span>
      <div class="tile__reaction" hidden></div>`;
    dom.videoGrid.appendChild(t);
    return t;
  }

  function removePeer(id) {
    const p = state.peers.get(id);
    if (p) { p.conn.close(); state.peers.delete(id); }
    const t = document.querySelector(`.tile[data-peer-id="${id}"]`);
    if (t) { t.remove(); updateGrid(); }
  }

  function updateGrid() { dom.videoGrid.dataset.count = dom.videoGrid.querySelectorAll(".tile").length; }

  // ── Controls ──
  function toggleMic() {
    state.micEnabled = !state.micEnabled;
    state.localStream?.getAudioTracks().forEach((t) => (t.enabled = state.micEnabled));
    state.socket.emit("media:toggle-audio", { roomId: state.roomId, enabled: state.micEnabled });
    updateMicUI();
  }

  function toggleCam() {
    state.camEnabled = !state.camEnabled;
    state.localStream?.getVideoTracks().forEach((t) => (t.enabled = state.camEnabled));
    state.socket.emit("media:toggle-video", { roomId: state.roomId, enabled: state.camEnabled });
    updateCamUI();
  }

  async function toggleScreen() {
    if (state.isScreenSharing) { stopScreen(); return; }
    try {
      state.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: "always" }, audio: false });
      const track = state.screenStream.getVideoTracks()[0];
      state.peers.forEach((p) => { const s = p.conn.getSenders().find((x) => x.track?.kind === "video"); if (s) s.replaceTrack(track); });
      dom.screenShareVideo.srcObject = state.screenStream;
      dom.screenShareName.textContent = "You";
      dom.screenShareView.hidden = false;
      state.isScreenSharing = true;
      dom.btnScreenShare.classList.add("toggled");
      state.socket.emit("media:screen-share-started", { roomId: state.roomId });
      track.onended = () => stopScreen();
    } catch (e) { if (e.name !== "NotAllowedError") showToast("Screen share failed"); }
  }

  function stopScreen() {
    if (!state.isScreenSharing) return;
    const cam = state.localStream?.getVideoTracks()[0] || null;
    state.peers.forEach((p) => { const s = p.conn.getSenders().find((x) => x.track?.kind === "video"); if (s) s.replaceTrack(cam); });
    state.screenStream?.getTracks().forEach((t) => t.stop());
    state.screenStream = null;
    state.isScreenSharing = false;
    dom.screenShareView.hidden = true;
    dom.btnScreenShare.classList.remove("toggled");
    state.socket.emit("media:screen-share-stopped", { roomId: state.roomId });
  }

  // ── UI ──
  function updateMicUI() {
    dom.btnMic.querySelector(".material-icons-round").textContent = state.micEnabled ? "mic" : "mic_off";
    dom.btnMic.classList.toggle("active", !state.micEnabled);
    dom.localMicIcon.hidden = state.micEnabled;
  }

  function updateCamUI() {
    dom.btnCamera.querySelector(".material-icons-round").textContent = state.camEnabled ? "videocam" : "videocam_off";
    dom.btnCamera.classList.toggle("active", !state.camEnabled);
    dom.localVideoOff.hidden = state.camEnabled;
  }

  function updatePeerMic(id, on) {
    const t = document.querySelector(`.tile[data-peer-id="${id}"]`);
    if (t) t.querySelector(".tile__mic").hidden = on;
  }

  function updatePeerCam(id, on) {
    const t = document.querySelector(`.tile[data-peer-id="${id}"]`);
    if (t) t.querySelector(".tile__off").hidden = on;
  }

  function updatePCount() { dom.pCount.textContent = state.peers.size + 1; }

  function updatePList() {
    dom.participantList.innerHTML = "";
    addPItem(state.myName + " (You)", state.micEnabled, state.camEnabled);
    state.peers.forEach((p) => addPItem(p.name, p.audio, p.video));
  }

  function addPItem(name, mic, cam) {
    const li = document.createElement("li");
    li.className = "plist__item";
    li.innerHTML = `
      <div class="plist__avatar">${(name || "G").charAt(0).toUpperCase()}</div>
      <span class="plist__name">${esc(name)}</span>
      <div class="plist__icons">
        ${!mic ? '<span class="material-icons-round mic-off">mic_off</span>' : ""}
        ${!cam ? '<span class="material-icons-round cam-off">videocam_off</span>' : ""}
      </div>`;
    dom.participantList.appendChild(li);
  }

  // Chat
  function sendChat() {
    const t = dom.chatInput.value.trim();
    if (!t) return;
    state.socket.emit("chat:message", { roomId: state.roomId, text: t });
    dom.chatInput.value = "";
    dom.chatInput.focus();
  }

  function appendChat(m, anim) {
    const d = document.createElement("div");
    d.className = "chat-msg";
    if (anim) d.style.animation = "fadeUp 200ms ease";
    const t = new Date(m.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    d.innerHTML = `<div class="chat-msg__head"><span class="chat-msg__who">${esc(m.senderId === state.myId ? "You" : m.senderName)}</span><span class="chat-msg__when">${t}</span></div><div class="chat-msg__text">${esc(m.text)}</div>`;
    dom.chatMessages.appendChild(d);
    dom.chatMessages.scrollTop = dom.chatMessages.scrollHeight;
  }

  // Reactions
  function showReaction(id, emoji) {
    const tile = id === "local" ? dom.localTile : document.querySelector(`.tile[data-peer-id="${id}"]`);
    if (!tile) return;
    const el = tile.querySelector(".tile__reaction");
    el.textContent = emoji;
    el.hidden = false;
    el.classList.remove("pop");
    void el.offsetWidth;
    el.classList.add("pop");
    setTimeout(() => { el.hidden = true; el.classList.remove("pop"); }, 2000);
  }

  // Sidebar
  function toggleChat() { state.isChatOpen ? closeSidebar() : openChat(); }
  function togglePeople() { state.isParticipantsOpen ? closeSidebar() : openPeople(); }

  function openChat() {
    state.isChatOpen = true; state.isParticipantsOpen = false; state.unreadMessages = 0;
    dom.chatBadge.hidden = true;
    dom.sidebar.hidden = false; dom.panelChat.hidden = false; dom.panelParticipants.hidden = true;
    dom.btnToggleChat.classList.add("toggled"); dom.btnToggleParticipants.classList.remove("toggled");
    dom.chatInput.focus(); dom.chatMessages.scrollTop = dom.chatMessages.scrollHeight;
  }

  function openPeople() {
    state.isParticipantsOpen = true; state.isChatOpen = false;
    dom.sidebar.hidden = false; dom.panelParticipants.hidden = false; dom.panelChat.hidden = true;
    dom.btnToggleParticipants.classList.add("toggled"); dom.btnToggleChat.classList.remove("toggled");
    updatePList();
  }

  function closeSidebar() {
    state.isChatOpen = false; state.isParticipantsOpen = false;
    dom.sidebar.hidden = true; dom.panelChat.hidden = true; dom.panelParticipants.hidden = true;
    dom.btnToggleChat.classList.remove("toggled"); dom.btnToggleParticipants.classList.remove("toggled");
  }

  function leave() {
    state.peers.forEach((p) => p.conn.close()); state.peers.clear();
    state.localStream?.getTracks().forEach((t) => t.stop());
    state.screenStream?.getTracks().forEach((t) => t.stop());
    state.socket.emit("room:leave", { roomId: state.roomId });
    state.socket.disconnect();
    window.location.href = "/";
  }

  // ── Bindings ──
  function bindControls() {
    dom.btnMic.addEventListener("click", toggleMic);
    dom.btnCamera.addEventListener("click", toggleCam);
    dom.btnScreenShare.addEventListener("click", toggleScreen);
    dom.btnLeave.addEventListener("click", leave);
    dom.btnToggleChat.addEventListener("click", toggleChat);
    dom.btnToggleParticipants.addEventListener("click", togglePeople);
    dom.btnCloseChat.addEventListener("click", closeSidebar);
    dom.btnCloseParticipants.addEventListener("click", closeSidebar);
    dom.btnSendChat.addEventListener("click", sendChat);
    dom.chatInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } });
    dom.btnCopyLink.addEventListener("click", () => {
      navigator.clipboard.writeText(window.location.href).then(() => showToast("Link copied")).catch(() => showToast("Copy failed"));
    });
    dom.btnReaction.addEventListener("click", () => { dom.reactionPicker.hidden = !dom.reactionPicker.hidden; });
    dom.reactionPicker.addEventListener("click", (e) => {
      const b = e.target.closest(".rpicker__item");
      if (!b) return;
      state.socket.emit("reaction:send", { roomId: state.roomId, emoji: b.dataset.emoji });
      dom.reactionPicker.hidden = true;
    });
    document.addEventListener("click", (e) => {
      if (!dom.reactionPicker.hidden && !dom.reactionPicker.contains(e.target) && !dom.btnReaction.contains(e.target)) dom.reactionPicker.hidden = true;
    });
  }

  function bindKeys() {
    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      switch (e.key.toLowerCase()) {
        case "m": toggleMic(); break;
        case "v": toggleCam(); break;
        case "s": toggleScreen(); break;
        case "c": toggleChat(); break;
        case "p": togglePeople(); break;
        case "escape": dom.reactionPicker.hidden = true; break;
      }
    });
  }

  function updateClock() { dom.controlsClock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  function showToast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; dom.toastContainer.appendChild(t); setTimeout(() => t.remove(), 3500); }
  function esc(s) { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }

  init();
})();
