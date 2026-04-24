import http from "node:http";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");
const port = process.env.PORT || 3000;

const truthPrompts = shuffle([
  "What is something you are proud of but rarely say out loud?",
  "What is the last thing you searched for on your phone?",
  "Who in this room do you trust with your biggest secret?",
  "What is your most embarrassing school memory?",
  "What is one small lie you have told recently?",
  "What habit would you like to break this year?",
  "What is the sweetest thing a friend has ever done for you?",
  "What is your biggest irrational fear?",
  "What is one thing you miss about being younger?",
  "What is the most awkward message you have ever sent?",
  "What is something you wish people asked you about more often?",
  "What is a green flag you look for in a friend or partner?",
  "What is one thing on your bucket list you have not told anyone about?",
  "What is a moment you wish you could relive just once?",
  "What is the pettiest reason you have ever been annoyed?"
]);

const darePrompts = shuffle([
  "Do your best dramatic movie monologue for 20 seconds.",
  "Send a voice note to the group in your fanciest accent.",
  "Balance a random object on your head for the next round.",
  "Let the group pick a new nickname for you until your next turn.",
  "Do a dance move and freeze in the final pose for five seconds.",
  "Tell a joke in your most serious voice.",
  "Sing the chorus of a song chosen by the group.",
  "Show the weirdest thing currently within arm's reach.",
  "Try to make your best animal noise and stay in character for 10 seconds.",
  "Give a one-minute acceptance speech for winning 'Most Chaotic Friend'.",
  "Recreate your favorite emoji with your face.",
  "Pitch a terrible startup idea like it is worth millions.",
  "Speak only in questions until the next turn begins.",
  "Do five slow-motion victory poses.",
  "Pretend to host a cooking show using any object nearby."
]);

const rooms = new Map();

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function createRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  while (code.length < 5) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  if (rooms.has(code)) {
    return createRoomCode();
  }
  return code;
}

function sanitizeName(value, fallback) {
  const trimmed = String(value || "").trim().slice(0, 24);
  return trimmed || fallback;
}

function getRoomView(room) {
  return {
    code: room.code,
    players: room.players.map((player, index) => ({
      id: player.id,
      name: player.name,
      isHost: player.id === room.hostId,
      isCurrentTurn: player.id === room.currentPlayerId,
      order: index + 1
    })),
    phase: room.phase,
    hostId: room.hostId,
    currentPlayerId: room.currentPlayerId,
    currentPrompt: room.currentPrompt,
    history: room.history.slice(-8).reverse(),
    customTruths: room.customTruths.length,
    customDares: room.customDares.length
  };
}

function broadcast(room, type = "state") {
  const payload = `event: ${type}\ndata: ${JSON.stringify(getRoomView(room))}\n\n`;
  for (const client of room.clients.values()) {
    client.write(payload);
  }
}

function ensureRoom(code) {
  const room = rooms.get(String(code || "").trim().toUpperCase());
  if (!room) {
    throw createHttpError(404, "Room not found.");
  }
  return room;
}

function ensurePlayer(room, playerId) {
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) {
    throw createHttpError(403, "Player is not in this room.");
  }
  return player;
}

function ensureHost(room, playerId) {
  if (room.hostId !== playerId) {
    throw createHttpError(403, "Only the host can do that.");
  }
}

function createHttpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function nextPrompt(room, choice) {
  const customPool = choice === "truth" ? room.customTruths : room.customDares;
  const defaultPool = choice === "truth" ? room.truthDeck : room.dareDeck;

  if (customPool.length > 0) {
    return customPool.shift();
  }

  if (defaultPool.length === 0) {
    const source = choice === "truth" ? truthPrompts : darePrompts;
    defaultPool.push(...shuffle(source));
  }

  return defaultPool.shift();
}

function setCurrentTurn(room) {
  if (room.players.length === 0) {
    room.currentPlayerId = null;
    room.turnIndex = 0;
    return;
  }
  room.turnIndex %= room.players.length;
  room.currentPlayerId = room.players[room.turnIndex].id;
}

async function sendJson(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

async function readBody(request) {
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
  }

  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw createHttpError(400, "Request body must be valid JSON.");
  }
}

async function serveStatic(request, response) {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.join(publicDir, pathname);

  if (!filePath.startsWith(publicDir)) {
    await sendJson(response, 403, { error: "Forbidden." });
    return true;
  }

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    response.writeHead(200, { "Content-Type": contentTypes[ext] || "text/plain; charset=utf-8" });
    response.end(content);
  } catch {
    return false;
  }

  return true;
}

function createRoom(name) {
  const hostId = randomUUID();
  const room = {
    code: createRoomCode(),
    hostId,
    players: [{ id: hostId, name: sanitizeName(name, "Host") }],
    turnIndex: 0,
    currentPlayerId: hostId,
    phase: "lobby",
    currentPrompt: null,
    truthDeck: shuffle(truthPrompts),
    dareDeck: shuffle(darePrompts),
    customTruths: [],
    customDares: [],
    history: [],
    clients: new Map()
  };

  rooms.set(room.code, room);
  return room;
}

function removePlayer(room, playerId) {
  const index = room.players.findIndex((player) => player.id === playerId);
  if (index === -1) {
    return;
  }

  room.players.splice(index, 1);

  if (room.players.length === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === playerId) {
    room.hostId = room.players[0].id;
  }

  if (room.currentPlayerId === playerId) {
    room.turnIndex = Math.min(room.turnIndex, room.players.length - 1);
    setCurrentTurn(room);
  } else if (index < room.turnIndex) {
    room.turnIndex -= 1;
  }

  broadcast(room);
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (request.method === "GET" && url.pathname === "/events") {
      const room = ensureRoom(url.searchParams.get("room"));
      const playerId = url.searchParams.get("player");
      ensurePlayer(room, playerId);

      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive"
      });
      response.write(`event: state\ndata: ${JSON.stringify(getRoomView(room))}\n\n`);
      room.clients.set(playerId, response);

      request.on("close", () => {
        room.clients.delete(playerId);
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/create-room") {
      const body = await readBody(request);
      const room = createRoom(body.name);
      await sendJson(response, 200, {
        room: getRoomView(room),
        playerId: room.hostId
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/join-room") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      const player = {
        id: randomUUID(),
        name: sanitizeName(body.name, `Player ${room.players.length + 1}`)
      };
      room.players.push(player);
      setCurrentTurn(room);
      broadcast(room);
      await sendJson(response, 200, {
        room: getRoomView(room),
        playerId: player.id
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/start-game") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      ensureHost(room, body.playerId);

      if (room.players.length < 2) {
        throw createHttpError(400, "Invite at least one more friend before starting.");
      }

      room.phase = "choose";
      room.currentPrompt = null;
      setCurrentTurn(room);
      broadcast(room);
      await sendJson(response, 200, { room: getRoomView(room) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/choose") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      ensurePlayer(room, body.playerId);

      if (room.currentPlayerId !== body.playerId) {
        throw createHttpError(400, "It is not your turn.");
      }

      if (!["truth", "dare"].includes(body.choice)) {
        throw createHttpError(400, "Choice must be truth or dare.");
      }

      const player = ensurePlayer(room, body.playerId);
      room.phase = "reveal";
      room.currentPrompt = {
        type: body.choice,
        text: nextPrompt(room, body.choice),
        playerId: player.id,
        playerName: player.name
      };
      room.history.unshift({
        id: randomUUID(),
        label: `${player.name} picked ${body.choice}`,
        prompt: room.currentPrompt.text
      });
      broadcast(room);
      await sendJson(response, 200, { room: getRoomView(room) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/next-turn") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      ensurePlayer(room, body.playerId);

      if (room.currentPlayerId !== body.playerId && room.hostId !== body.playerId) {
        throw createHttpError(403, "Only the active player or host can move to the next turn.");
      }

      room.turnIndex = (room.turnIndex + 1) % room.players.length;
      setCurrentTurn(room);
      room.phase = "choose";
      room.currentPrompt = null;
      broadcast(room);
      await sendJson(response, 200, { room: getRoomView(room) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/add-prompt") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      ensurePlayer(room, body.playerId);

      const text = String(body.text || "").trim().slice(0, 180);
      if (!text) {
        throw createHttpError(400, "Prompt text cannot be empty.");
      }

      if (body.type === "truth") {
        room.customTruths.push(text);
      } else if (body.type === "dare") {
        room.customDares.push(text);
      } else {
        throw createHttpError(400, "Prompt type must be truth or dare.");
      }

      broadcast(room);
      await sendJson(response, 200, { room: getRoomView(room) });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/leave-room") {
      const body = await readBody(request);
      const room = ensureRoom(body.code);
      ensurePlayer(room, body.playerId);
      removePlayer(room, body.playerId);
      await sendJson(response, 200, { ok: true });
      return;
    }

    const served = await serveStatic(request, response);
    if (!served) {
      await sendJson(response, 404, { error: "Not found." });
    }
  } catch (error) {
    const status = error.status || 500;
    await sendJson(response, status, { error: error.message || "Something went wrong." });
  }
});

server.listen(port, () => {
  console.log(`Truth or Dare server running at http://localhost:${port}`);
});
