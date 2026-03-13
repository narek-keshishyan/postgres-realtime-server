import { PostgresListener } from "../database/postgres.listener";
import { WebSocketServer } from "../websocket/websocket.server";

export class EventDispatcher {
  constructor(
    private readonly pgListener: PostgresListener,
    private readonly wsServer: WebSocketServer
  ) {}

  start(): void {
    this.pgListener.onNotification((channel: string, payload: string) => {
      console.log(`[EventDispatcher] Received "${channel}":`, payload);

      let parsed: unknown;
      try {
        parsed = JSON.parse(payload);
      } catch {
        parsed = payload;
      }

      this.wsServer.broadcast(channel, parsed);
    });

    console.log("[EventDispatcher] Dispatching PostgreSQL notifications → WebSocket clients.");
  }
}
