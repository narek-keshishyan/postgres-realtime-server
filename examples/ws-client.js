/**
 * Example WebSocket client for postgres-realtime-server.
 *
 * Usage:
 *   node examples/ws-client.js
 *
 * Then, in another terminal, create a user:
 *   curl -X POST http://localhost:3000/users \
 *     -H "Content-Type: application/json" \
 *     -d '{"name":"Alice","email":"alice@example.com"}'
 *
 * You should see the realtime event printed in this client.
 */

const WebSocket = require("ws");

const WS_URL = process.env.WS_URL || "ws://localhost:8080";

function connect() {
  const ws = new WebSocket(WS_URL);

  ws.on("open", () => {
    console.log(`✅ Connected to ${WS_URL}`);
  });

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      console.log("\n📨 Received event:");
      console.log(JSON.stringify(msg, null, 2));
    } catch {
      console.log("\n📨 Raw message:", raw.toString());
    }
  });

  ws.on("close", () => {
    console.log("❌ Disconnected. Reconnecting in 3s...");
    setTimeout(connect, 3000);
  });

  ws.on("error", (err) => {
    console.error("⚠️  WebSocket error:", err.message);
  });
}

connect();
