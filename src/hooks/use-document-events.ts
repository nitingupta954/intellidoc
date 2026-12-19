"use client";

import { useEffect, useRef } from "react";
import type {
  DocumentSseEvent,
  DocumentStatusRecord,
} from "@/lib/document-status";

export interface UseDocumentEventsOptions {
  workspaceId?: string | null;
  knowledgeBaseId?: string | null;
  documentId?: string | null;
  enabled?: boolean;
  onSnapshot?: (documents: DocumentStatusRecord[]) => void;
  onCreated?: (event: DocumentSseEvent) => void;
  onUpdated?: (event: DocumentSseEvent) => void;
  onDeleted?: (event: DocumentSseEvent) => void;
}

export function useDocumentEvents({
  workspaceId,
  knowledgeBaseId,
  documentId,
  enabled = true,
  onSnapshot,
  onCreated,
  onUpdated,
  onDeleted,
}: UseDocumentEventsOptions) {
  const onSnapshotRef = useRef(onSnapshot);
  const onCreatedRef = useRef(onCreated);
  const onUpdatedRef = useRef(onUpdated);
  const onDeletedRef = useRef(onDeleted);

  useEffect(() => {
    onSnapshotRef.current = onSnapshot;
    onCreatedRef.current = onCreated;
    onUpdatedRef.current = onUpdated;
    onDeletedRef.current = onDeleted;
  }, [onSnapshot, onCreated, onUpdated, onDeleted]);

  useEffect(() => {
    if (!enabled || (!workspaceId && !documentId)) return;

    const params = new URLSearchParams();
    if (workspaceId) params.set("workspaceId", workspaceId);
    if (knowledgeBaseId) params.set("knowledgeBaseId", knowledgeBaseId);
    if (documentId) params.set("documentId", documentId);

    const source = new EventSource(`/api/documents/events?${params.toString()}`);

    const handleSnapshot = (event: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(event.data) as {
          documents?: DocumentStatusRecord[];
        };
        if (Array.isArray(payload.documents)) {
          onSnapshotRef.current?.(payload.documents);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const handleCreated = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as DocumentSseEvent;
        onCreatedRef.current?.(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const handleUpdated = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as DocumentSseEvent;
        onUpdatedRef.current?.(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const handleDeleted = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as DocumentSseEvent;
        onDeletedRef.current?.(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    source.addEventListener("snapshot", handleSnapshot as EventListener);
    source.addEventListener("created", handleCreated as EventListener);
    source.addEventListener("updated", handleUpdated as EventListener);
    source.addEventListener("deleted", handleDeleted as EventListener);

    return () => {
      source.removeEventListener("snapshot", handleSnapshot as EventListener);
      source.removeEventListener("created", handleCreated as EventListener);
      source.removeEventListener("updated", handleUpdated as EventListener);
      source.removeEventListener("deleted", handleDeleted as EventListener);
      source.close();
    };
  }, [enabled, workspaceId, knowledgeBaseId, documentId]);
}
