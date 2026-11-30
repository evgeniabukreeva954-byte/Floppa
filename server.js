const WebSocket = require("ws");
const PORT = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port: PORT });

const rooms = new Map();

function broadcastRooms() {
  const list = [];
  rooms.forEach((r, id) => {
    if (!r.guest) list.push({ id, hostName: r.hostName });
  });
  const msg = JSON.stringify({ type: "rooms", list });
  wss.clients.forEach(c => {
    if (c.readyState === WebSocket.OPEN) c.send(msg);
  });
}

wss.on("connection", ws => {
  ws.roomId = null;
  ws.role = null;

  broadcastRooms();

  ws.on("message", raw => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }

    if (data.type === "create") {
      const id = "room-" + Math.floor(1000 + Math.random() * 9000);
      rooms.set(id, { host: ws, guest: null, hostName: data.name || "Игрок" });
      ws.roomId = id;
      ws.role = "host";
      ws.send(JSON.stringify({ type: "created", id }));
      broadcastRooms();
    }

    if (data.type === "join" && rooms.has(data.id)) {
      const r = rooms.get(data.id);
      if (!r.guest) {
        r.guest = ws;
        ws.roomId = data.id;
        ws.role = "guest";
        r.host.send(JSON.stringify({ type: "ready", role: "host" }));
        ws.send(JSON.stringify({ type: "ready", role: "guest" }));
        broadcastRooms();
      }
    }

    if ((data.type === "state" || data.type === "shot") && ws.roomId && rooms.has(ws.roomId)) {
      const r = rooms.get(ws.roomId);
      const target = ws.role === "host" ? r.guest : r.host;
      if (target && target.readyState === WebSocket.OPEN) {
        target.send(JSON.stringify(data));
      }
    }
  });

  ws.on("close", () => {
    if (ws.roomId && rooms.has(ws.roomId)) {
      const r = rooms.get(ws.roomId);
      const other = ws.role === "host" ? r.guest : r.host;
      if (other && other.readyState === WebSocket.OPEN) {
        other.send(JSON.stringify({ type: "left" }));
      }
      rooms.delete(ws.roomId);
      broadcastRooms();
    }
  });
});

console.log("Floppa Hub Server started on port", PORT);
