import { auth } from "@/auth";
import { db } from "@/lib/db";
import {
  subscribeWorkspaceDocumentEvents,
  toDocumentStatusRecord,
} from "@/lib/document-events";
import type { DocumentSseEvent } from "@/lib/document-status";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_INTERVAL_MS = 20_000;
const VERCEL_STREAM_MAX_MS = 50_000;

function formatSseFrame(input: {
  id?: string;
  event?: string;
  data: unknown;
}): string {
  const lines: string[] = [];
  if (input.id) lines.push(`id: ${input.id}`);
  if (input.event) lines.push(`event: ${input.event}`);
  lines.push(`data: ${JSON.stringify(input.data)}`);
  return `${lines.join("\n")}\n\n`;
}

export async function GET(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { searchParams } = new URL(req.url);
  let workspaceId = searchParams.get("workspaceId")?.trim() || null;
  const knowledgeBaseId = searchParams.get("knowledgeBaseId")?.trim() || null;
  const documentId = searchParams.get("documentId")?.trim() || null;

  if (!workspaceId && !documentId) {
    return new Response(
      JSON.stringify({ error: "workspaceId or documentId is required" }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  if (documentId) {
    const docRecord = await db.document.findUnique({
      where: { id: documentId },
      select: { id: true, workspaceId: true },
    });
    if (!docRecord) {
      return new Response(JSON.stringify({ error: "Document not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!workspaceId) {
      workspaceId = docRecord.workspaceId;
    } else if (workspaceId !== docRecord.workspaceId) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  if (!workspaceId) {
    return new Response(JSON.stringify({ error: "workspaceId is required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const membership = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { id: true },
  });

  if (!membership) {
    return new Response(JSON.stringify({ error: "Forbidden" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;

      const sendRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closeStream();
        }
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (maxDurationTimer) {
          clearTimeout(maxDurationTimer);
          maxDurationTimer = null;
        }
        if (unsubscribe) {
          const fn = unsubscribe;
          unsubscribe = null;
          fn();
        }
        req.signal.removeEventListener("abort", closeStream);
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      cleanup = closeStream;
      req.signal.addEventListener("abort", closeStream, { once: true });

      if (req.signal.aborted) {
        closeStream();
        return;
      }

      // Instruct EventSource to reconnect cleanly on transient drops
      sendRaw("retry: 2000\n\n");

      const emitEvent = (event: DocumentSseEvent) => {
        if (documentId && event.documentId !== documentId) return;
        if (
          knowledgeBaseId &&
          event.type !== "deleted" &&
          event.knowledgeBaseId !== knowledgeBaseId
        ) {
          return;
        }
        sendRaw(
          formatSseFrame({
            id: event.eventId,
            event: event.type,
            data: event,
          })
        );
      };

      // Subscribe before querying the initial snapshot so updates in between are never missed.
      unsubscribe = await subscribeWorkspaceDocumentEvents(
        workspaceId as string,
        emitEvent
      );

      if (closed) {
        closeStream();
        return;
      }

      try {
        const where: {
          workspaceId: string;
          id?: string;
          knowledgeBaseId?: string;
        } = { workspaceId: workspaceId as string };
        if (documentId) where.id = documentId;
        if (knowledgeBaseId) where.knowledgeBaseId = knowledgeBaseId;

        const snapshotDocs = await db.document.findMany({
          where,
          orderBy: { createdAt: "desc" },
          include: {
            user: {
              select: { name: true, email: true },
            },
          },
        });

        sendRaw(
          formatSseFrame({
            event: "snapshot",
            data: {
              documents: snapshotDocs.map((doc) => toDocumentStatusRecord(doc)),
              timestamp: new Date().toISOString(),
            },
          })
        );
      } catch (err) {
        console.error("Failed to send SSE document snapshot:", err);
      }

      if (closed) return;

      heartbeatTimer = setInterval(() => {
        sendRaw(": keepalive\n\n");
      }, HEARTBEAT_INTERVAL_MS);

      // On Vercel serverless, close cleanly before maxDuration (60s) so EventSource auto-reconnects without 504 timeouts.
      if (process.env.VERCEL) {
        maxDurationTimer = setTimeout(closeStream, VERCEL_STREAM_MAX_MS);
      }
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
