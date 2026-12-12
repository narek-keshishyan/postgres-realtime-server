import fs from "fs";
import path from "path";
import { Client } from "pg";
import { PostgresListener } from "../../src/database/postgres.listener";
import { WebSocketServer } from "../../src/websocket/websocket.server";
import { EventDispatcher } from "../../src/events/event.dispatcher";
import { getFreePort, TestClient, waitFor } from "../helpers";

// Same variables the server reads (see .env.example).
const config = {
  host: process.env.POSTGRES_HOST ?? "localhost",
  port: parseInt(process.env.POSTGRES_PORT ?? "5432", 10),
  user: process.env.POSTGRES_USER ?? "postgres",
  password: process.env.POSTGRES_PASSWORD ?? "postgres",
  database: process.env.POSTGRES_DB ?? "realtime_db",
};

const schema = fs.readFileSync(path.join(__dirname, "../../sql/schema.sql"), "utf8");

async function query(sql: string, params: unknown[] = []) {
  const c = new Client(config);
  await c.connect();
  try {
    return await c.query(sql, params);
  } finally {
    await c.end();
  }
}

const insertUser = (name: string, email: string) =>
  query("INSERT INTO users (name, email) VALUES ($1, $2) RETURNING *", [name, email]);

describe("PostgreSQL LISTEN/NOTIFY → WebSocket (integration)", () => {
  beforeAll(async () => {
    // Start from the real schema on a clean slate.
    await query("DROP TABLE IF EXISTS users CASCADE");
    await query("DROP FUNCTION IF EXISTS notify_user_created() CASCADE");
    await query(schema);
  });

  beforeEach(async () => {
    await query("TRUNCATE users RESTART IDENTITY");
  });

  it("the trigger publishes the inserted row as JSON on 'user_created'", async () => {
    const listener = new PostgresListener(config);
    const received: Array<{ channel: string; payload: string }> = [];
    listener.onNotification((channel, payload) => received.push({ channel, payload }));
    await listener.connect();
    await listener.listen("user_created");

    try {
      const { rows } = await insertUser("Ada Lovelace", "ada@example.com");
      await waitFor(() => received.length === 1);

      expect(received[0].channel).toBe("user_created");
      const row = JSON.parse(received[0].payload);
      expect(row).toMatchObject({ id: rows[0].id, name: "Ada Lovelace", email: "ada@example.com" });
      expect(row.created_at).toEqual(expect.any(String));
    } finally {
      await listener.disconnect();
    }
  });

  it("ignores channels it is not listening on", async () => {
    const listener = new PostgresListener(config);
    const received: string[] = [];
    listener.onNotification((channel) => received.push(channel));
    await listener.connect();
    await listener.listen("user_created");

    try {
      await query("SELECT pg_notify('some_other_channel', '{}')");
      await insertUser("Grace Hopper", "grace@example.com");
      await waitFor(() => received.length >= 1);
      await new Promise((r) => setTimeout(r, 100));

      expect(received).toEqual(["user_created"]);
    } finally {
      await listener.disconnect();
    }
  });

  it("an INSERT reaches a connected WebSocket client end to end", async () => {
    const wsPort = await getFreePort();
    const wsServer = new WebSocketServer(wsPort);
    const listener = new PostgresListener(config);
    await listener.connect();
    await listener.listen("user_created");
    new EventDispatcher(listener, wsServer).start();
    const client = await TestClient.connect(wsPort);

    try {
      await client.waitForMessages(1); // welcome
      await insertUser("Linus", "linus@example.com");

      const [, event] = await client.waitForMessages(2);
      expect(event.event).toBe("user_created");
      expect(event.data).toMatchObject({ id: 1, name: "Linus", email: "linus@example.com" });
    } finally {
      await client.close();
      wsServer.close();
      await listener.disconnect();
    }
  });

  it("delivers one event per inserted row, in commit order", async () => {
    const listener = new PostgresListener(config);
    const names: string[] = [];
    listener.onNotification((_c, payload) => names.push(JSON.parse(payload).name));
    await listener.connect();
    await listener.listen("user_created");

    try {
      await query(
        "INSERT INTO users (name, email) VALUES ('a', 'a@x.io'), ('b', 'b@x.io'), ('c', 'c@x.io')"
      );
      await waitFor(() => names.length === 3);
      expect(names).toEqual(["a", "b", "c"]);
    } finally {
      await listener.disconnect();
    }
  });

  it("a rolled-back INSERT sends nothing", async () => {
    const listener = new PostgresListener(config);
    const received: string[] = [];
    listener.onNotification((_c, payload) => received.push(payload));
    await listener.connect();
    await listener.listen("user_created");

    const c = new Client(config);
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query("INSERT INTO users (name, email) VALUES ('ghost', 'ghost@x.io')");
      await c.query("ROLLBACK");
      await insertUser("real", "real@x.io");

      await waitFor(() => received.length === 1);
      await new Promise((r) => setTimeout(r, 100));
      expect(received.map((p) => JSON.parse(p).name)).toEqual(["real"]);
    } finally {
      await c.end();
      await listener.disconnect();
    }
  });
});
