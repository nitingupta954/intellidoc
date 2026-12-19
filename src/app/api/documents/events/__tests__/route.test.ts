import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../route";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { publishDocumentEvent } from "@/lib/document-events";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/redis/client", () => ({
  getRedisClient: vi.fn().mockRejectedValue(new Error("Redis offline in unit test")),
}));
vi.mock("@/lib/db", () => ({
  db: {
    workspaceMember: {
      findUnique: vi.fn(),
    },
    document: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

describe("GET /api/documents/events", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const req = new Request("http://localhost/api/documents/events?workspaceId=ws-1");
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when workspaceId and documentId are missing", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: "user-1" } } as never);
    const req = new Request("http://localhost/api/documents/events");
    const res = await GET(req);
    expect(res.status).toBe(400);
  });

  it("returns 403 when user is not a member of the workspace", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: "user-1" } } as never);
    vi.mocked(db.workspaceMember.findUnique).mockResolvedValueOnce(null);

    const req = new Request("http://localhost/api/documents/events?workspaceId=ws-1");
    const res = await GET(req);
    expect(res.status).toBe(403);
  });

  it("streams initial snapshot and live document status updates over SSE", async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: "user-1" } } as never);
    vi.mocked(db.workspaceMember.findUnique).mockResolvedValueOnce({ id: "mem-1" } as never);
    vi.mocked(db.document.findMany).mockResolvedValueOnce([
      {
        id: "doc-1",
        workspaceId: "ws-1",
        status: "PROCESSING",
        progress: 10,
        currentStep: "Downloading from MinIO",
      } as never,
    ]);

    const controller = new AbortController();
    const req = new Request("http://localhost/api/documents/events?workspaceId=ws-1", {
      signal: controller.signal,
    });
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();

    let buffer = "";
    while (!buffer.includes("event: snapshot")) {
      const chunk = await reader.read();
      expect(chunk.done).toBe(false);
      buffer += decoder.decode(chunk.value, { stream: true });
    }
    expect(buffer).toContain("retry: 2000");
    expect(buffer).toContain('"progress":10');

    await publishDocumentEvent({
      type: "updated",
      workspaceId: "ws-1",
      documentId: "doc-1",
      document: {
        id: "doc-1",
        workspaceId: "ws-1",
        status: "PROCESSING",
        progress: 70,
        currentStep: "Generating Embeddings (Batched)",
      },
    });

    while (!buffer.includes("event: updated")) {
      const chunk = await reader.read();
      expect(chunk.done).toBe(false);
      buffer += decoder.decode(chunk.value, { stream: true });
    }
    expect(buffer).toContain('"progress":70');
    expect(buffer).toContain("Generating Embeddings (Batched)");

    controller.abort();
    await reader.cancel();
  });
});
