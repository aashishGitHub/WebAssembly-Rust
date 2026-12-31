/**
 * UI-side client for the analytics worker: request/response correlation by id, worker-crash
 * propagation, and "latest wins" channels that drop stale responses (e.g. fast slider drags).
 */
import type { WorkerRequestPayload, WorkerResponse } from "./protocol.ts";

export type WorkerLike = Pick<Worker, "postMessage" | "addEventListener" | "terminate">;

interface Pending {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
}

export class AnalyticsClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly tickets = new Map<string, number>();
  private readonly worker: WorkerLike;
  private failure: Error | undefined;

  constructor(worker: WorkerLike) {
    this.worker = worker;
    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => this.onMessage(event.data));
    worker.addEventListener("error", (event: ErrorEvent) => {
      // A crashed worker (e.g. out of memory) never answers; fail every caller instead of hanging.
      this.failAll(new Error(event.message || "Analytics worker crashed"));
    });
  }

  request(payload: WorkerRequestPayload): Promise<WorkerResponse> {
    if (this.failure) {
      return Promise.reject(this.failure);
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...payload, id });
    });
  }

  /**
   * Resolves `undefined` when a newer request on the same channel was issued first, so callers
   * never render results for parameters the user has already changed.
   */
  async latest(channel: string, payload: WorkerRequestPayload): Promise<WorkerResponse | undefined> {
    const ticket = (this.tickets.get(channel) ?? 0) + 1;
    this.tickets.set(channel, ticket);
    try {
      const response = await this.request(payload);
      return this.tickets.get(channel) === ticket ? response : undefined;
    } catch (error) {
      if (this.tickets.get(channel) !== ticket) {
        return undefined;
      }
      throw error;
    }
  }

  dispose(): void {
    this.worker.terminate();
    this.failAll(new Error("Analytics worker stopped"));
  }

  private onMessage(response: WorkerResponse): void {
    const pending = this.pending.get(response.id);
    if (!pending) {
      return;
    }
    this.pending.delete(response.id);
    if (response.type === "error") {
      pending.reject(new Error(response.message));
    } else {
      pending.resolve(response);
    }
  }

  private failAll(error: Error): void {
    this.failure = error;
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }
}
