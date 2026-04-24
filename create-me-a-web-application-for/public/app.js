const state = {
  room: null,
  playerId: null,
  events: null
};

const els = {
  createForm: document.querySelector("#create-form"),
  joinForm: document.querySelector("#join-form"),
  gameView: document.querySelector("#game-view"),
  roomTitle: document.querySelector("#room-title"),
  turnPlayer: document.querySelector("#turn-player"),
  phaseMessage: document.querySelector("#phase-message"),
  promptBox: document.querySelector("#prompt-box"),
  playerList: document.querySelector("#player-list"),
  historyList: document.querySelector("#history-list"),
  playerCount: document.querySelector("#player-count"),
  customCount: document.querySelector("#custom-count"),
  choiceRow: document.querySelector("#choice-row"),
  startGame: document.querySelector("#start-game"),
  nextTurn: document.querySelector("#next-turn"),
  truthBtn: document.querySelector("#truth-btn"),
  dareBtn: document.querySelector("#dare-btn"),
  promptForm: document.querySelector("#prompt-form"),
  copyCode: document.querySelector("#copy-code"),
  leaveRoom: document.querySelector("#leave-room"),
  toast: document.querySelector("#toast")
};

let toastTimer = null;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 2200);
}

function persistSession() {
  if (!state.room || !state.playerId) {
    localStorage.removeItem("truthloop-session");
    return;
  }

  localStorage.setItem(
    "truthloop-session",
    JSON.stringify({ code: state.room.code, playerId: state.playerId })
  );
}

async function request(path, body) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

function connectEvents() {
  if (!state.room || !state.playerId) {
    return;
  }

  if (state.events) {
    state.events.close();
  }

  const params = new URLSearchParams({ room: state.room.code, player: state.playerId });
  state.events = new EventSource(`/events?${params.toString()}`);
  state.events.addEventListener("state", (event) => {
    state.room = JSON.parse(event.data);
    persistSession();
    render();
  });
  state.events.onerror = () => {
    showToast("Reconnecting to room...");
  };
}

function renderPrompt(room) {
  const prompt = room.currentPrompt;
  if (!prompt) {
    els.promptBox.innerHTML =
      '<p class="prompt-empty">No prompt yet. The active player will choose truth or dare.</p>';
    return;
  }

  els.promptBox.innerHTML = `
    <div class="prompt-copy">
      <span class="prompt-badge ${prompt.type}">${prompt.type}</span>
      <div class="prompt-text">${prompt.text}</div>
      <div class="phase-copy">${prompt.playerName} is up right now.</div>
    </div>
  `;
}

function renderPlayers(room) {
  els.playerCount.textContent = `${room.players.length} online`;
  els.playerList.innerHTML = room.players
    .map((player) => {
      const tags = [];
      if (player.isHost) tags.push("Host");
      if (player.id === state.playerId) tags.push("You");
      if (player.isCurrentTurn) tags.push("Turn");
      return `
        <div class="player-card ${player.isCurrentTurn ? "active" : ""}">
          <div class="player-meta">
            <span class="player-name">${player.name}</span>
            <span class="player-subtle">Player ${player.order}</span>
          </div>
          <span class="player-tag">${tags.join(" • ") || "Ready"}</span>
        </div>
      `;
    })
    .join("");
}

function renderHistory(room) {
  if (!room.history.length) {
    els.historyList.innerHTML = '<div class="history-card"><div class="history-prompt">No rounds yet.</div></div>';
    return;
  }

  els.historyList.innerHTML = room.history
    .map(
      (item) => `
        <div class="history-card">
          <div class="history-label">${item.label}</div>
          <div class="history-prompt">${item.prompt}</div>
        </div>
      `
    )
    .join("");
}

function render() {
  const room = state.room;
  if (!room) {
    els.gameView.classList.add("hidden");
    return;
  }

  els.gameView.classList.remove("hidden");
  els.roomTitle.textContent = `Room ${room.code}`;
  els.customCount.textContent = `${room.customTruths + room.customDares} custom cards`;

  const me = room.players.find((player) => player.id === state.playerId);
  const activePlayer = room.players.find((player) => player.id === room.currentPlayerId);
  const isHost = room.hostId === state.playerId;
  const isMyTurn = room.currentPlayerId === state.playerId;

  if (room.phase === "lobby") {
    els.turnPlayer.textContent = activePlayer?.name || "Waiting for players";
    els.phaseMessage.textContent =
      room.players.length > 1
        ? "Everyone is here. Start the game when you are ready."
        : "Invite at least one friend so the room can start.";
  } else if (room.phase === "choose") {
    els.turnPlayer.textContent = activePlayer ? `${activePlayer.name}'s turn` : "Next player";
    els.phaseMessage.textContent = isMyTurn
      ? "Choose your fate."
      : `${activePlayer?.name || "A player"} is deciding between truth and dare.`;
  } else {
    els.turnPlayer.textContent = activePlayer ? `${activePlayer.name}'s turn` : "Round in progress";
    els.phaseMessage.textContent = isMyTurn
      ? "Take the challenge, then move the round forward."
      : `${activePlayer?.name || "A player"} is on the spot.`;
  }

  els.choiceRow.classList.toggle("hidden", !(room.phase === "choose" && isMyTurn));
  els.startGame.classList.toggle("hidden", !(room.phase === "lobby" && isHost));
  els.nextTurn.classList.toggle("hidden", room.phase !== "reveal" || (!isMyTurn && !isHost));

  renderPrompt(room);
  renderPlayers(room);
  renderHistory(room);

  if (!me) {
    showToast("Your session is no longer in this room.");
    localStorage.removeItem("truthloop-session");
  }
}

async function createOrJoin(path, payload) {
  const data = await request(path, payload);
  state.room = data.room;
  state.playerId = data.playerId;
  persistSession();
  connectEvents();
  render();
}

els.createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = new FormData(event.currentTarget).get("name");
  try {
    await createOrJoin("/api/create-room", { name });
    showToast("Room created.");
  } catch (error) {
    showToast(error.message);
  }
});

els.joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    await createOrJoin("/api/join-room", {
      name: form.get("name"),
      code: String(form.get("code") || "").toUpperCase()
    });
    showToast("Joined the room.");
  } catch (error) {
    showToast(error.message);
  }
});

els.startGame.addEventListener("click", async () => {
  try {
    await request("/api/start-game", { code: state.room.code, playerId: state.playerId });
  } catch (error) {
    showToast(error.message);
  }
});

els.truthBtn.addEventListener("click", async () => {
  try {
    await request("/api/choose", { code: state.room.code, playerId: state.playerId, choice: "truth" });
  } catch (error) {
    showToast(error.message);
  }
});

els.dareBtn.addEventListener("click", async () => {
  try {
    await request("/api/choose", { code: state.room.code, playerId: state.playerId, choice: "dare" });
  } catch (error) {
    showToast(error.message);
  }
});

els.nextTurn.addEventListener("click", async () => {
  try {
    await request("/api/next-turn", { code: state.room.code, playerId: state.playerId });
  } catch (error) {
    showToast(error.message);
  }
});

els.promptForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  try {
    await request("/api/add-prompt", {
      code: state.room.code,
      playerId: state.playerId,
      type: form.get("type"),
      text: form.get("text")
    });
    event.currentTarget.reset();
    event.currentTarget.querySelector('input[value="truth"]').checked = true;
    showToast("Prompt added to the room.");
  } catch (error) {
    showToast(error.message);
  }
});

els.copyCode.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.room.code);
    showToast(`Invite code ${state.room.code} copied.`);
  } catch {
    showToast(`Share this code: ${state.room.code}`);
  }
});

els.leaveRoom.addEventListener("click", async () => {
  if (!state.room || !state.playerId) {
    return;
  }

  try {
    await request("/api/leave-room", { code: state.room.code, playerId: state.playerId });
  } catch {
    // The session may already be stale; clear it anyway.
  } finally {
    state.events?.close();
    state.events = null;
    state.room = null;
    state.playerId = null;
    persistSession();
    render();
    showToast("Left the room.");
  }
});

window.addEventListener("beforeunload", () => {
  if (!state.room || !state.playerId) {
    return;
  }

  navigator.sendBeacon(
    "/api/leave-room",
    new Blob([JSON.stringify({ code: state.room.code, playerId: state.playerId })], {
      type: "application/json"
    })
  );
});

const saved = localStorage.getItem("truthloop-session");
if (saved) {
  try {
    const session = JSON.parse(saved);
    state.room = { code: session.code };
    state.playerId = session.playerId;
    connectEvents();
  } catch {
    localStorage.removeItem("truthloop-session");
  }
}
