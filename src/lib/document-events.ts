import { EventEmitter } from "events";
import type Redis from "ioredis";
import { getRedisClient } from "@/lib/redis/client";
import type {
  DocumentSseEvent,
  DocumentStatusRecord,
} from "@/lib/document-status";

const CHANNEL_PREFIX = "intellidoc:doc-events:";

declare global {
  var __intellidocDocumentEvents: EventEmitter | undefined;
}

function getLocalBus(): EventEmitter {
  if (!globalThis.__intellidocDocumentEvents) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalThis.__intellidocDocumentEvents = emitter;
  }
  return globalThis.__intellidocDocumentEvents;
}

export function getWorkspaceEventChannel(workspaceId: string): string {
  return `${CHANNEL_PREFIX}${workspaceId}`;
}

export function toDocumentStatusRecord(
  doc: DocumentStatusRecord
): DocumentStatusRecord {
  return {
    id: doc.id,
    workspaceId: doc.workspaceId,
    knowledgeBaseId: doc.knowledgeBaseId ?? null,
    folderId: doc.folderId ?? null,
    filename: doc.filename ?? null,
    title: doc.title ?? null,
    mimeType: doc.mimeType ?? null,
    fileSize: doc.fileSize ?? null,
    status: doc.status ?? null,
    progress: doc.progress ?? 0,
    currentStep: doc.currentStep ?? null,
    errorMessage: doc.errorMessage ?? null,
    chunkCount: doc.chunkCount ?? null,
    embeddingModel: doc.embeddingModel ?? null,
    summary: doc.summary ?? null,
    suggestedQuestions: doc.suggestedQuestions ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(doc.user !== undefined ? { user: doc.user } : {}),
  };
}

export async function publishDocumentEvent(input: {
  type: DocumentSseEvent["type"];
  workspaceId: string;
  documentId: string;
  knowledgeBaseId?: string | null;
  document?: DocumentStatusRecord;
}): Promise<DocumentSseEvent> {
  const event: DocumentSseEvent = {
    eventId: crypto.randomUUID(),
    type: input.type,
    workspaceId: input.workspaceId,
    knowledgeBaseId:
      input.knowledgeBaseId ?? input.document?.knowledgeBaseId ?? null,
    documentId: input.documentId,
    ...(input.document ? { document: toDocumentStatusRecord(input.document) } : {}),
    timestamp: new Date().toISOString(),
  };

  const channel = getWorkspaceEventChannel(input.workspaceId);

  // Always emit on the in-process bus for immediate local delivery even without Redis.
  getLocalBus().emit(channel, event);

  // Best-effort fan-out over Redis Pub/Sub for multi-instance / serverless setups.
  try {
    const redis = await getRedisClient();
    await redis.publish(channel, JSON.stringify(event));
  } catch {
    // Redis may be offline in local dev; in-process bus already delivered the event.
  }

  return event;
}

export async function subscribeWorkspaceDocumentEvents(
  workspaceId: string,
  onEvent: (event: DocumentSseEvent) => void
): Promise<() => void> {
  const channel = getWorkspaceEventChannel(workspaceId);
  const bus = getLocalBus();

  // Deduplicate between local EventEmitter and Redis Pub/Sub on the same process.
  const recentEventIds = new Set<string>();
  const dispatchUnique = (event: DocumentSseEvent) => {
    if (recentEventIds.has(event.eventId)) return;
    recentEventIds.add(event.eventId);
    if (recentEventIds.size > 200) {
      const oldest = recentEventIds.values().next().value;
      if (oldest) recentEventIds.delete(oldest);
    }
    onEvent(event);
  };

  const localListener = (event: DocumentSseEvent) => {
    dispatchUnique(event);
  };
  bus.on(channel, localListener);

  let subscriber: Redis | null = null;
  let closed = false;

  try {
    const baseClient = await getRedisClient();
    if (baseClient.status === "ready") {
      const dup = baseClient.duplicate({
        lazyConnect: true,
        connectTimeout: 500,
        retryStrategy: () => null,
      });
      dup.on("error", () => {
        // Ignore transient Redis subscriber errors; local bus remains active.
      });
      await dup.connect();
      if (closed) {
        dup.disconnect();
      } else {
        subscriber = dup;
        subscriber.on("message", (msgChannel, raw) => {
          if (msgChannel !== channel) return;
          try {
            const parsed = JSON.parse(raw) as DocumentSseEvent;
            if (parsed?.eventId) {
              dispatchUnique(parsed);
            }
          } catch {
            // Ignore malformed pub/sub message
          }
        });
        await subscriber.subscribe(channel);
      }
    }
  } catch {
    // Redis unavailable; local in-process listener stays active.
  }

  return () => {
    closed = true;
    bus.off(channel, localListener);
    if (subscriber) {
      const sub = subscriber;
      subscriber = null;
      sub.unsubscribe(channel).catch(() => {});
      sub.quit().catch(() => sub.disconnect());
    }
  };
}
