(() => {
  const btnNewMeeting = document.getElementById("btnNewMeeting");
  const btnJoin = document.getElementById("btnJoin");
  const inputRoomCode = document.getElementById("inputRoomCode");
  const inputName = document.getElementById("inputName");
  const videoPreview = document.getElementById("videoPreview");
  const videoOverlay = document.getElementById("videoOverlay");
  const btnPreviewMic = document.getElementById("btnPreviewMic");
  const btnPreviewCam = document.getElementById("btnPreviewCam");
  const headerTime = document.getElementById("headerTime");

  let localStream = null;
  let micEnabled = true;
  let camEnabled = true;

  // Restore saved name
  const saved = localStorage.getItem("meetup-name");
  if (saved) inputName.value = saved;

  // Clock
  function tick() {
    const d = new Date();
    headerTime.textContent =
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) +
      "  " +
      d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  }
  tick();
  setInterval(tick, 30000);

  // Camera preview
  async function startPreview() {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 400, facingMode: "user" },
        audio: true,
      });
      videoPreview.srcObject = localStream;
      videoOverlay.classList.add("hidden");
    } catch {
      videoOverlay.classList.remove("hidden");
    }
  }
  startPreview();

  // Preview controls
  btnPreviewMic.addEventListener("click", () => {
    micEnabled = !micEnabled;
    localStream?.getAudioTracks().forEach((t) => (t.enabled = micEnabled));
    btnPreviewMic.classList.toggle("off", !micEnabled);
    btnPreviewMic.querySelector(".material-icons-round").textContent = micEnabled ? "mic" : "mic_off";
  });

  btnPreviewCam.addEventListener("click", () => {
    camEnabled = !camEnabled;
    localStream?.getVideoTracks().forEach((t) => (t.enabled = camEnabled));
    btnPreviewCam.classList.toggle("off", !camEnabled);
    btnPreviewCam.querySelector(".material-icons-round").textContent = camEnabled ? "videocam" : "videocam_off";
    videoOverlay.classList.toggle("hidden", camEnabled);
  });

  // Join input
  inputRoomCode.addEventListener("input", () => {
    btnJoin.disabled = !inputRoomCode.value.trim();
  });
  inputRoomCode.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && inputRoomCode.value.trim()) btnJoin.click();
  });

  // Helpers
  function getName() {
    const n = inputName.value.trim() || "Guest";
    localStorage.setItem("meetup-name", n);
    localStorage.setItem("meetup-mic", micEnabled);
    localStorage.setItem("meetup-cam", camEnabled);
    return n;
  }

  function stopPreview() {
    localStream?.getTracks().forEach((t) => t.stop());
    localStream = null;
  }

  // New meeting
  btnNewMeeting.addEventListener("click", () => {
    getName();
    fetch("/api/rooms", { method: "POST" })
      .then((r) => r.json())
      .then(({ roomId }) => { stopPreview(); window.location.href = `/meeting/${roomId}`; })
      .catch(() => showToast("Failed to create meeting"));
  });

  // Join meeting
  btnJoin.addEventListener("click", async () => {
    const code = inputRoomCode.value.trim();
    if (!code) return;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
      if (!res.ok) { showToast("Meeting not found"); return; }
    } catch { showToast("Could not reach server"); return; }
    getName();
    stopPreview();
    window.location.href = `/meeting/${code}`;
  });

  function showToast(msg) {
    document.querySelector(".toast")?.remove();
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }
})();
