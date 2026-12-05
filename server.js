const WebSocket = require('ws');
const PORT = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port: PORT });

// Хранилище открытых комнат: id -> { id, name, maxPlayers, players: Map(ws -> data), hostWs }
const rooms = new Map();

function getRoomList() {
    const list = [];
    rooms.forEach(r => {
        list.push({ id: r.id, name: r.name, count: r.players.size, max: r.maxPlayers });
    });
    return list;
}

function broadcastRoomList() {
    const msg = JSON.stringify({ type: 'room_list', rooms: getRoomList() });
    wss.clients.forEach(c => {
        if (c.readyState === WebSocket.OPEN && !c.roomId) c.send(msg);
    });
}

function broadcastToRoom(room, data, exceptWs = null) {
    const msg = JSON.stringify(data);
    room.players.forEach((_, client) => {
        if (client !== exceptWs && client.readyState === WebSocket.OPEN) {
            client.send(msg);
        }
    });
}

wss.on('connection', ws => {
    ws.playerId = 'p_' + Math.random().toString(36).substring(2, 8);
    ws.roomId = null;

    // Отправляем игроку его ID и список комнат при входе в лобби
    ws.send(JSON.stringify({ type: 'welcome', id: ws.playerId, rooms: getRoomList() }));

    ws.on('message', raw => {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }

        if (msg.type === 'get_rooms') {
            ws.send(JSON.stringify({ type: 'room_list', rooms: getRoomList() }));
        }

        // Создание новой комнаты
        if (msg.type === 'create_room') {
            const roomId = 'room_' + Date.now().toString(36);
            const room = {
                id: roomId,
                name: (msg.roomName || 'Штаб Альянса').slice(0, 24),
                maxPlayers: 8,
                players: new Map(),
                hostWs: ws
            };
            rooms.set(roomId, room);
            joinRoom(ws, room, msg.player);
            broadcastRoomList();
        }

        // Вход в существующую комнату
        if (msg.type === 'join_room') {
            const room = rooms.get(msg.roomId);
            if (room && room.players.size < room.maxPlayers) {
                joinRoom(ws, room, msg.player);
                broadcastRoomList();
            } else {
                ws.send(JSON.stringify({ type: 'err', text: 'Комната заполнена или уже закрыта!' }));
            }
        }

        // Позиция, раса и установленные учеными обвесы игрока
        if (msg.type === 'state' && ws.roomId) {
            const room = rooms.get(ws.roomId);
            if (!room) return;
            room.players.set(ws, { id: ws.playerId, ...msg.data });
            broadcastToRoom(room, { type: 'player_update', id: ws.playerId, data: msg.data }, ws);
        }

        // 3D-лазеры выстрелов
        if (msg.type === 'shoot' && ws.roomId) {
            const room = rooms.get(ws.roomId);
            if (room) broadcastToRoom(room, { type: 'remote_shoot', id: ws.playerId, beam: msg.beam }, ws);
        }

        // Синхронизация Астро-туалетов, Титанов и Босса от хоста комнаты
        if (msg.type === 'world_sync' && ws.roomId) {
            const room = rooms.get(ws.roomId);
            if (room && room.hostWs === ws) {
                broadcastToRoom(room, {
                    type: 'world_state',
                    astros: msg.astros,
                    boss: msg.boss,
                    titans: msg.titans
                }, ws);
            }
        }
    });

    ws.on('close', () => leaveRoom(ws));
});

function joinRoom(ws, room, pData) {
    ws.roomId = room.id;
    const initial = {
        id: ws.playerId,
        cls: (pData && pData.cls) || 'electro',
        x: 0, y: 0, z: 0, yaw: 0,
        upgrades: {}
    };
    room.players.set(ws, initial);

    const others = [];
    room.players.forEach((val, client) => { if (client !== ws) others.push(val); });

    ws.send(JSON.stringify({
        type: 'joined',
        roomId: room.id,
        roomName: room.name,
        isHost: room.hostWs === ws,others
    }));
    broadcastToRoom(room, { type: 'player_joined', player: initial }, ws);
}

function leaveRoom(ws) {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    ws.roomId = null;
    if (!room) return;

    room.players.delete(ws);
    if (room.players.size === 0) {
        rooms.delete(room.id); // Авто-удаление пустой комнаты
    } else {
        if (room.hostWs === ws) room.hostWs = room.players.keys().next().value;
        broadcastToRoom(room, { type: 'player_left', id: ws.playerId });
    }
    broadcastRoomList();
}

console.log('Сервер АЛЬЯНС ОНЛАЙН запущен на порту:', PORT);