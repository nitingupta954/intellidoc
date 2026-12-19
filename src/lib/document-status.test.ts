import { describe, expect, it } from "vitest";
import {
  applyDocumentSnapshot,
  getDocumentProgress,
  isDocumentError,
  isDocumentIndexed,
  isDocumentProcessing,
  mergeDocumentEvent,
  type DocumentSseEvent,
  type DocumentStatusRecord,
} from "./document-status";

describe("document-status helpers", () => {
  it("classifies processing, indexed, and error statuses case-insensitively", () => {
    expect(isDocumentProcessing({ status: "UPLOADED" })).toBe(true);
    expect(isDocumentProcessing({ status: "processing" })).toBe(true);
    expect(isDocumentProcessing({ status: "PENDING" })).toBe(true);
    expect(isDocumentProcessing({ status: "INGESTING" })).toBe(true);
    expect(isDocumentProcessing({ status: "INDEXED" })).toBe(false);

    expect(isDocumentIndexed({ status: "INDEXED" })).toBe(true);
    expect(isDocumentIndexed({ status: "ready" })).toBe(true);
    expect(isDocumentIndexed({ status: "COMPLETED" })).toBe(true);
    expect(isDocumentIndexed({ status: "PROCESSING" })).toBe(false);

    expect(isDocumentError({ status: "ERROR" })).toBe(true);
    expect(isDocumentError({ status: "FAILED" })).toBe(true);
    expect(isDocumentError({ status: "CANCELLED" })).toBe(true);
    expect(isDocumentError({ status: "INDEXED" })).toBe(false);
  });

  it("clamps progress to 0-100 and returns 100 for indexed docs", () => {
    expect(getDocumentProgress({ status: "UPLOADED", progress: null })).toBe(0);
    expect(getDocumentProgress({ status: "PROCESSING", progress: -5 })).toBe(0);
    expect(getDocumentProgress({ status: "PROCESSING", progress: 42.6 })).toBe(43);
    expect(getDocumentProgress({ status: "PROCESSING", progress: 150 })).toBe(100);
    expect(getDocumentProgress({ status: "INDEXED", progress: 0 })).toBe(100);
  });

  it("merges updated SSE events while preserving user metadata", () => {
    const existing: DocumentStatusRecord[] = [
      {
        id: "doc-1",
        status: "PROCESSING",
        progress: 30,
        currentStep: "Parsing Document",
        user: { name: "Nitin", email: "nitin@example.com" },
      },
    ];

    const event: DocumentSseEvent = {
      eventId: "evt-1",
      type: "updated",
      workspaceId: "ws-1",
      documentId: "doc-1",
      timestamp: "2026-12-19T00:00:00.000Z",
      document: {
        id: "doc-1",
        status: "INDEXED",
        progress: 100,
        currentStep: "Complete",
        chunkCount: 12,
      },
    };

    const next = mergeDocumentEvent(existing, event);
    expect(next).toHaveLength(1);
    expect(next[0].status).toBe("INDEXED");
    expect(next[0].progress).toBe(100);
    expect(next[0].chunkCount).toBe(12);
    expect(next[0].user).toEqual({ name: "Nitin", email: "nitin@example.com" });
  });

  it("adds created docs, removes deleted docs, and reconciles snapshots", () => {
    const initial: DocumentStatusRecord[] = [
      { id: "doc-1", status: "PROCESSING", progress: 10, user: { name: "Alice" } },
      { id: "doc-stale", status: "UPLOADED", progress: 0 },
    ];

    const created = mergeDocumentEvent(initial, {
      eventId: "evt-2",
      type: "created",
      workspaceId: "ws-1",
      documentId: "doc-2",
      timestamp: "2026-12-19T00:00:00.000Z",
      document: { id: "doc-2", status: "UPLOADED", progress: 0 },
    });
    expect(created.map((d) => d.id)).toEqual(["doc-2", "doc-1", "doc-stale"]);

    const deleted = mergeDocumentEvent(created, {
      eventId: "evt-3",
      type: "deleted",
      workspaceId: "ws-1",
      documentId: "doc-stale",
      timestamp: "2026-12-19T00:00:00.000Z",
    });
    expect(deleted.map((d) => d.id)).toEqual(["doc-2", "doc-1"]);

    const reconciled = applyDocumentSnapshot(deleted, [
      { id: "doc-3", status: "UPLOADED", progress: 0 },
      { id: "doc-1", status: "INDEXED", progress: 100 },
    ]);
    expect(reconciled).toEqual([
      { id: "doc-3", status: "UPLOADED", progress: 0 },
      { id: "doc-1", status: "INDEXED", progress: 100, user: { name: "Alice" } },
    ]);
  });
});
