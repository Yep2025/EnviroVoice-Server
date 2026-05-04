const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");
const path = require("path");
const axios = require("axios");

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  
  next();
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "..")));

let minecraftData = null;
const clients = new Map();
const pttStates = new Map();
const voiceDetectionStates = new Map(); // NUEVO: Estado de detección de voz

app.post("/minecraft-data", (req, res) => {
  minecraftData = req.body;
  console.log("📦 Datos de Minecraft recibidos");

  const muteStates = minecraftData.players?.map(player => ({
    gamertag: player.name,
    isMuted: player.data.isMuted,
    isDeafened: player.data.isDeafened,
    micVolume: player.data.micVolume
  })) || [];

  const pttStatesArray = Array.from(pttStates.entries()).map(([gamertag, state]) => ({
    gamertag,
    ...state
  }));

  // NUEVO: Incluir estados de detección de voz
  const voiceStatesArray = Array.from(voiceDetectionStates.entries()).map(([gamertag, state]) => ({
    gamertag,
    isTalking: state.isTalking,
    volume: state.volume
  }));

  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(JSON.stringify({
        type: 'minecraft-update',
        data: minecraftData,
        muteStates: muteStates,
        pttStates: pttStatesArray,
        voiceStates: voiceStatesArray // NUEVO
      }));
    }
  });

  res.json({ 
    success: true,
    pttStates: pttStatesArray,
    voiceStates: voiceStatesArray // NUEVO
  });
});

function isGamertagTaken(gamertag) {
  for (const [_, clientData] of clients.entries()) {
    if (clientData.gamertag === gamertag) {
      return true;
    }
  }
  return false;
}

function broadcast(senderWs, message) {
  wss.clients.forEach(client => {
    if (client !== senderWs && client.readyState === 1) {
      client.send(JSON.stringify(message));
    }
  });
}

function broadcastToAll(message) {
  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(JSON.stringify(message));
    }
  });
}

wss.on("connection", (ws) => {
  console.log("🔌 Cliente conectado");

  ws.on("message", (msg) => {
    try {
      const data = JSON.parse(msg.toString());

      if (data.type === 'join') {
        if (isGamertagTaken(data.gamertag)) {
          console.log(`❌ Gamertag duplicado rechazado: ${data.gamertag}`);
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Gamertag already in use. Please choose a different one.'
          }));
          ws.close();
          return;
        }

        clients.set(ws, { gamertag: data.gamertag });
        
        pttStates.set(data.gamertag, { isTalking: true, isMuted: false });
        voiceDetectionStates.set(data.gamertag, { isTalking: false, volume: 0 }); // NUEVO
        
        console.log(`👤 ${data.gamertag} se unió (${clients.size} usuarios en total)`);

        broadcast(ws, {
          type: 'join',
          gamertag: data.gamertag
        });

        const participantsList = Array.from(clients.values()).map(c => c.gamertag);
        
        ws.send(JSON.stringify({
          type: 'participants-list',
          list: participantsList
        }));

        broadcast(ws, {
          type: 'participants-list',
          list: participantsList
        });

        return;
      }

      if (data.type === 'leave') {
        const clientData = clients.get(ws);
        if (clientData) {
          console.log(`👋 ${clientData.gamertag} se fue (${clients.size - 1} usuarios restantes)`);

          broadcast(ws, {
            type: 'leave',
            gamertag: clientData.gamertag
          });

          pttStates.delete(clientData.gamertag);
          voiceDetectionStates.delete(clientData.gamertag); // NUEVO
          clients.delete(ws);
        }
        return;
      }

const express = require('express');
const WebSocket = require('ws');
const uuid = require('uuid');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static('public')); // Web client files အတွက်

// Store player data
const players = new Map(); // playerName -> { bindCode, position, ws }

// REST API - Receive player positions from Minecraft Addon
app.post('/api/positions', (req, res) => {
    const positions = req.body;
    if (Array.isArray(positions)) {
        for (const pos of positions) {
            if (players.has(pos.name)) {
                const player = players.get(pos.name);
                player.position = { x: pos.x, y: pos.y, z: pos.z, dimension: pos.dimension };
                players.set(pos.name, player);
            }
        }
    }
    res.json({ status: 'ok' });
});

// REST API - Bind player
app.post('/api/bind', (req, res) => {
    const { playerName, bindCode } = req.body;
    if (players.has(playerName)) {
        const player = players.get(playerName);
        player.bindCode = bindCode;
        players.set(playerName, player);
    } else {
        players.set(playerName, { bindCode, position: null, ws: null });
    }
    res.json({ status: 'ok' });
});

// WebSocket Server for browser clients
const wss = new WebSocket.Server({ port: 8080 });

wss.on('connection', (ws) => {
    console.log('Browser connected');
    let currentPlayerName = null;
    
    ws.on('message', (data) => {
        const message = JSON.parse(data);
        
        switch (message.type) {
            case 'bind':
                // Player binds their browser to Minecraft account
                const bindCode = message.bindCode;
                let foundPlayer = null;
                
                for (const [name, player] of players) {
                    if (player.bindCode === bindCode) {
                        foundPlayer = name;
                        break;
                    }
                }
                
                if (foundPlayer) {
                    currentPlayerName = foundPlayer;
                    const player = players.get(foundPlayer);
                    player.ws = ws;
                    players.set(foundPlayer, player);
                    ws.send(JSON.stringify({ type: 'bind_success', playerName: foundPlayer }));
                    console.log(`${foundPlayer} bound successfully`);
                } else {
                    ws.send(JSON.stringify({ type: 'bind_error', message: 'Invalid bind code' }));
                }
                break;
                
            case 'signal':
                // Forward WebRTC signaling to target player
                const { target, signal } = message;
                const targetPlayer = players.get(target);
                if (targetPlayer && targetPlayer.ws) {
                    targetPlayer.ws.send(JSON.stringify({
                        type: 'signal',
                        from: currentPlayerName,
                        signal: signal
                    }));
                }
                break;
        }
    });
    
    ws.on('close', () => {
        if (currentPlayerName && players.has(currentPlayerName)) {
            const player = players.get(currentPlayerName);
            player.ws = null;
            players.set(currentPlayerName, player);
        }
    });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`WebSocket signaling on port 8080`);
});
