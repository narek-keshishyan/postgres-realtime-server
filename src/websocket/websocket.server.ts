import WebSocket, { WebSocketServer as WSServer } from "ws";

export class WebSocketServer {
  private wss: WSServer;

  constructor(port: number) {
    this.wss = new WSServer({ port });

    this.wss.on("listening", () => {
      console.log(`[WebSocketServer] Listening on ws://localhost:${port}`);
    });

    this.wss.on("connection", (ws: WebSocket, req) => {
      const clientIp = req.socket.remoteAddress ?? "unknown";
      console.log(`[WebSocketServer] Client connected (${clientIp})`);

      ws.on("close", () => {
        console.log(`[WebSocketServer] Client disconnected (${clientIp})`);
      });

      ws.on("error", (err: Error) => {
        console.error(`[WebSocketServer] Client error (${clientIp}):`, err.message);
      });

      ws.send(
        JSON.stringify({
          type: "connected",
          message: "Welcome to postgres-realtime-server",
        })
      );
    });
  }

  broadcast(event: string, data: unknown): void {
    const message = JSON.stringify({ event, data, timestamp: new Date().toISOString() });

    this.wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    });

    console.log(
      `[WebSocketServer] Broadcast "${event}" to ${this.wss.clients.size} client(s)`
    );
  }

  getClientCount(): number {
    return this.wss.clients.size;
  }

  close(): void {
    this.wss.close();
    console.log("[WebSocketServer] Server closed.");
  }
}
