import { WebSocketServer } from "../src/websocket/websocket.server";
import { getFreePort, TestClient, waitFor } from "./helpers";

describe("WebSocketServer", () => {
  let server: WebSocketServer;
  let port: number;
  const clients: TestClient[] = [];

  beforeEach(async () => {
    port = await getFreePort();
    server = new WebSocketServer(port);
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
    // Let the server observe the disconnects before its logger is restored.
    await waitFor(() => server.getClientCount() === 0);
    server.close();
  });

  async function connect(): Promise<TestClient> {
    const c = await TestClient.connect(port);
    clients.push(c);
    return c;
  }

  it("greets every new client with a 'connected' message", async () => {
    const client = await connect();
    const [welcome] = await client.waitForMessages(1);

    expect(welcome).toEqual({
      type: "connected",
      message: "Welcome to postgres-realtime-server",
    });
  });

  it("broadcasts an event envelope with an ISO timestamp to all clients", async () => {
    const a = await connect();
    const b = await connect();
    await a.waitForMessages(1);
    await b.waitForMessages(1);

    server.broadcast("user_created", { id: 1, name: "Ada" });

    for (const client of [a, b]) {
      const [, msg] = await client.waitForMessages(2);
      expect(msg.event).toBe("user_created");
      expect(msg.data).toEqual({ id: 1, name: "Ada" });
      expect(new Date(msg.timestamp).toISOString()).toBe(msg.timestamp);
    }
  });

  it("tracks the number of connected clients", async () => {
    expect(server.getClientCount()).toBe(0);

    const a = await connect();
    await connect();
    await waitFor(() => server.getClientCount() === 2);

    await a.close();
    await waitFor(() => server.getClientCount() === 1);
  });

  it("does not send to clients that have disconnected", async () => {
    const stays = await connect();
    const leaves = await connect();
    await stays.waitForMessages(1);
    await leaves.waitForMessages(1);
    await leaves.close();
    await waitFor(() => server.getClientCount() === 1);

    server.broadcast("ping", null);

    await stays.waitForMessages(2);
    expect(leaves.messages).toHaveLength(1);
  });

  it("broadcasting with no clients connected is a no-op", () => {
    expect(() => server.broadcast("nobody", { listening: false })).not.toThrow();
  });

  it("refuses new connections after close()", async () => {
    server.close();
    await expect(TestClient.connect(port)).rejects.toThrow();
  });
});
