import dotenv from "dotenv";
dotenv.config();

import express, { Request, Response } from "express";
import { Client } from "pg";
import { PostgresListener } from "./database/postgres.listener";
import { WebSocketServer } from "./websocket/websocket.server";
import { EventDispatcher } from "./events/event.dispatcher";

const POSTGRES_CONFIG = {
  host: process.env.POSTGRES_HOST ?? "localhost",
  port: parseInt(process.env.POSTGRES_PORT ?? "5432", 10),
  user: process.env.POSTGRES_USER ?? "postgres",
  password: process.env.POSTGRES_PASSWORD ?? "postgres",
  database: process.env.POSTGRES_DB ?? "realtime_db",
};

const HTTP_PORT = parseInt(process.env.HTTP_PORT ?? "3000", 10);
const WS_PORT = parseInt(process.env.WS_PORT ?? "8080", 10);

async function main(): Promise<void> {
  // --- Express HTTP server ---
  const app = express();
  app.use(express.json());

  // Health check
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  // Convenience endpoint: insert a user (fires the trigger)
  app.post("/users", async (req: Request, res: Response) => {
    const { name, email } = req.body as { name?: string; email?: string };
    if (!name || !email) {
      res.status(400).json({ error: "name and email are required" });
      return;
    }

    const queryClient = new Client(POSTGRES_CONFIG);
    try {
      await queryClient.connect();
      const result = await queryClient.query(
        "INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *",
        [name, email]
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error("[HTTP] Insert failed:", (err as Error).message);
      res.status(500).json({ error: (err as Error).message });
    } finally {
      await queryClient.end();
    }
  });

  app.listen(HTTP_PORT, () => {
    console.log(`[HTTP] Server running on http://localhost:${HTTP_PORT}`);
  });

  // --- WebSocket server ---
  const wsServer = new WebSocketServer(WS_PORT);

  // --- PostgreSQL LISTEN ---
  const pgListener = new PostgresListener(POSTGRES_CONFIG);
  await pgListener.connect();
  await pgListener.listen("user_created");

  // --- Event dispatcher (PG → WS) ---
  const dispatcher = new EventDispatcher(pgListener, wsServer);
  dispatcher.start();

  // --- Graceful shutdown ---
  const shutdown = async () => {
    console.log("\nShutting down...");
    wsServer.close();
    await pgListener.disconnect();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
