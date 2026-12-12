import { EventDispatcher } from "../src/events/event.dispatcher";
import type { NotificationHandler, PostgresListener } from "../src/database/postgres.listener";
import type { WebSocketServer } from "../src/websocket/websocket.server";

function setup() {
  let handler: NotificationHandler | undefined;
  const listener = {
    onNotification: jest.fn((h: NotificationHandler) => {
      handler = h;
    }),
  } as unknown as PostgresListener;
  const wsServer = { broadcast: jest.fn() } as unknown as WebSocketServer & {
    broadcast: jest.Mock;
  };
  new EventDispatcher(listener, wsServer).start();
  return {
    listener,
    wsServer,
    notify: (channel: string, payload: string) => handler!(channel, payload),
  };
}

describe("EventDispatcher", () => {
  it("registers a single notification handler when started", () => {
    const { listener } = setup();
    expect(listener.onNotification).toHaveBeenCalledTimes(1);
  });

  it("broadcasts JSON payloads as parsed objects under the channel name", () => {
    const { wsServer, notify } = setup();
    notify("user_created", JSON.stringify({ id: 7, name: "Ada", email: "ada@example.com" }));

    expect(wsServer.broadcast).toHaveBeenCalledTimes(1);
    expect(wsServer.broadcast).toHaveBeenCalledWith("user_created", {
      id: 7,
      name: "Ada",
      email: "ada@example.com",
    });
  });

  it("falls back to the raw string when the payload is not JSON", () => {
    const { wsServer, notify } = setup();
    notify("heartbeat", "not { json");

    expect(wsServer.broadcast).toHaveBeenCalledWith("heartbeat", "not { json");
  });

  it("forwards JSON primitives unchanged", () => {
    const { wsServer, notify } = setup();
    notify("counter", "42");
    notify("flag", "true");

    expect(wsServer.broadcast).toHaveBeenNthCalledWith(1, "counter", 42);
    expect(wsServer.broadcast).toHaveBeenNthCalledWith(2, "flag", true);
  });

  it("dispatches each notification separately, preserving order", () => {
    const { wsServer, notify } = setup();
    notify("a", '{"n":1}');
    notify("b", '{"n":2}');
    notify("a", '{"n":3}');

    expect(wsServer.broadcast.mock.calls).toEqual([
      ["a", { n: 1 }],
      ["b", { n: 2 }],
      ["a", { n: 3 }],
    ]);
  });
});
