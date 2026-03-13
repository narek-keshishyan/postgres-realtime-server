import { Client, Notification } from "pg";

export type NotificationHandler = (channel: string, payload: string) => void;

export class PostgresListener {
  private client: Client;
  private channels: string[] = [];
  private handler: NotificationHandler | null = null;
  private reconnectDelay = 3000;
  private shouldReconnect = true;

  constructor(
    private readonly connectionConfig: {
      host: string;
      port: number;
      user: string;
      password: string;
      database: string;
    }
  ) {
    this.client = this.createClient();
  }

  private createClient(): Client {
    const client = new Client(this.connectionConfig);

    client.on("error", (err: Error) => {
      console.error("[PostgresListener] Connection error:", err.message);
      this.handleDisconnect();
    });

    client.on("end", () => {
      console.warn("[PostgresListener] Connection ended.");
      this.handleDisconnect();
    });

    return client;
  }

  private async handleDisconnect(): Promise<void> {
    if (!this.shouldReconnect) return;

    console.log(
      `[PostgresListener] Reconnecting in ${this.reconnectDelay}ms...`
    );
    await this.delay(this.reconnectDelay);

    try {
      this.client = this.createClient();
      await this.connect();
    } catch (err) {
      console.error("[PostgresListener] Reconnect failed:", (err as Error).message);
      this.handleDisconnect();
    }
  }

  async connect(): Promise<void> {
    await this.client.connect();
    console.log("[PostgresListener] Connected to PostgreSQL.");

    this.client.on("notification", (msg: Notification) => {
      if (this.handler && msg.channel && msg.payload) {
        this.handler(msg.channel, msg.payload);
      }
    });

    for (const channel of this.channels) {
      await this.client.query(`LISTEN ${channel}`);
      console.log(`[PostgresListener] Listening on channel: ${channel}`);
    }
  }

  async listen(channel: string): Promise<void> {
    if (!this.channels.includes(channel)) {
      this.channels.push(channel);
    }
    await this.client.query(`LISTEN ${channel}`);
    console.log(`[PostgresListener] Listening on channel: ${channel}`);
  }

  onNotification(handler: NotificationHandler): void {
    this.handler = handler;
  }

  async disconnect(): Promise<void> {
    this.shouldReconnect = false;
    await this.client.end();
    console.log("[PostgresListener] Disconnected.");
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
