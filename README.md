# postgres-realtime-server

[![CI](https://github.com/narek-keshishyan/postgres-realtime-server/actions/workflows/ci.yml/badge.svg)](https://github.com/narek-keshishyan/postgres-realtime-server/actions/workflows/ci.yml)

Realtime event streaming system using **PostgreSQL LISTEN/NOTIFY** and **WebSockets**.

When a row is inserted into the `users` table, PostgreSQL fires a trigger that calls `pg_notify`. A dedicated Node.js listener picks up the notification and the event dispatcher broadcasts it to every connected WebSocket client — all in real time.

---

## Architecture

```
┌────────────┐         ┌────────────────────────────────────────────┐
│  Client App│◄──ws──► │           Node.js Server                   │
│ (browser / │         │                                            │
│  script)   │         │  ┌──────────────┐   ┌───────────────────┐ │
└────────────┘         │  │ WebSocket    │◄──│ Event Dispatcher  │ │
                       │  │ Server (:8080)│   └────────┬──────────┘ │
                       │  └──────────────┘            │             │
                       │                    ┌─────────▼──────────┐  │
                       │                    │ PostgresListener   │  │
                       │                    │ (LISTEN channel)   │  │
                       │                    └─────────┬──────────┘  │
                       └──────────────────────────────┼─────────────┘
                                                      │
                                             pg_notify │
                                                      │
                       ┌──────────────────────────────▼─────────────┐
                       │              PostgreSQL                     │
                       │                                            │
                       │  users table ──► AFTER INSERT trigger      │
                       │                  notify_user_created()     │
                       │                  → pg_notify('user_created')│
                       └────────────────────────────────────────────┘
```

### How LISTEN / NOTIFY works

1. **NOTIFY** — PostgreSQL lets you send lightweight messages on named channels:
   ```sql
   PERFORM pg_notify('user_created', row_to_json(NEW)::text);
   ```
2. **LISTEN** — Any connected client can subscribe to a channel:
   ```sql
   LISTEN user_created;
   ```
3. When a `NOTIFY` fires on a channel, every client that has executed `LISTEN` on that channel receives the payload instantly over its existing connection — no polling required.

In this project a **trigger** on the `users` table automatically calls `pg_notify` after each `INSERT`, so the Node.js server receives the new row as JSON without any application-level change-data-capture.

---

## Project Structure

```
postgres-realtime-server/
├── src/
│   ├── database/
│   │   └── postgres.listener.ts   # Connects to PG & listens for notifications
│   ├── websocket/
│   │   └── websocket.server.ts    # ws server, broadcasts messages to clients
│   ├── events/
│   │   └── event.dispatcher.ts    # Bridges PG notifications → WS broadcasts
│   └── server.ts                  # Entry point (Express + WS + PG)
├── sql/
│   └── schema.sql                 # Users table + trigger + notify function
├── examples/
│   ├── ws-client.js               # Node.js WebSocket client example
│   └── ws-client.html             # Browser WebSocket client example
├── test/
│   ├── *.test.ts                  # Unit tests (dispatcher, WebSocket server)
│   └── integration/               # End-to-end tests against real PostgreSQL
├── docker-compose.yml             # PostgreSQL container
├── .env                           # Environment variables
├── tsconfig.json
├── package.json
└── README.md
```

---

## Prerequisites

- **Node.js** ≥ 18
- **Docker** & **Docker Compose**

---

## Quick Start

### 1. Start PostgreSQL

```bash
docker compose up -d
```

The container automatically runs `sql/schema.sql` on first start, creating the `users` table, trigger function, and trigger.

### 2. Install dependencies

```bash
npm install
```

### 3. Build & run the server

```bash
npm run build
npm start
```

Or use `ts-node` for development:

```bash
npm run dev
```

You should see:

```
[HTTP] Server running on http://localhost:3000
[WebSocketServer] Listening on ws://localhost:8080
[PostgresListener] Connected to PostgreSQL.
[PostgresListener] Listening on channel: user_created
[EventDispatcher] Dispatching PostgreSQL notifications → WebSocket clients.
```

### 4. Connect a WebSocket client

**Node.js client:**

```bash
node examples/ws-client.js
```

**Browser client:** open `examples/ws-client.html` in your browser.

### 5. Create a user (fires the trigger)

```bash
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{"name": "Alice", "email": "alice@example.com"}'
```

The WebSocket client instantly receives:

```json
{
  "event": "user_created",
  "data": {
    "id": 1,
    "name": "Alice",
    "email": "alice@example.com",
    "created_at": "2026-03-13T16:30:00.000Z"
  },
  "timestamp": "2026-03-13T16:30:00.123Z"
}
```

---

## Re-initialise the database

If you need to re-apply the schema on an existing container:

```bash
npm run db:init
```

Or connect manually:

```bash
docker exec -it postgres-realtime psql -U postgres -d realtime_db
```

---

## SQL Schema

```sql
CREATE TABLE IF NOT EXISTS users (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  email       VARCHAR(255) NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION notify_user_created()
RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('user_created', row_to_json(NEW)::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_created_trigger
AFTER INSERT ON users
FOR EACH ROW
EXECUTE FUNCTION notify_user_created();
```

---

## Environment Variables

| Variable            | Default        | Description                |
|---------------------|----------------|----------------------------|
| `POSTGRES_HOST`     | `localhost`    | PostgreSQL host            |
| `POSTGRES_PORT`     | `5432`         | PostgreSQL port            |
| `POSTGRES_USER`     | `postgres`     | PostgreSQL user            |
| `POSTGRES_PASSWORD` | `postgres`     | PostgreSQL password        |
| `POSTGRES_DB`       | `realtime_db`  | PostgreSQL database name   |
| `HTTP_PORT`         | `3000`         | Express HTTP server port   |
| `WS_PORT`           | `8080`         | WebSocket server port      |

---

## Testing

```bash
npm test                  # unit tests: event dispatcher + WebSocket server (no database needed)
npm run test:integration  # integration tests: needs PostgreSQL (docker compose up -d)
```

The integration suite applies `sql/schema.sql` to the database named by the `POSTGRES_*` variables and checks the whole path end to end:
- the trigger publishes the inserted row on `user_created`;
- other channels are ignored;
- a multi-row `INSERT` arrives in commit order;
- a rolled-back `INSERT` sends nothing;
- an `INSERT` reaches a connected WebSocket client.

CI runs the unit tests on Node 22 and 24, and the integration tests against a PostgreSQL 16 service container.

---

## Extending

- **More channels** — call `pgListener.listen('order_placed')` and add matching triggers.
- **Selective subscriptions** — let WS clients send a `subscribe` message and only forward matching events.
- **Authentication** — add JWT verification in the WebSocket `connection` handler.
- **Scalability** — replace `ws` with Socket.IO and use a Redis adapter for multi-instance broadcasting.

---

## License

MIT
