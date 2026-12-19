export type DocumentEventType = "snapshot" | "created" | "updated" | "deleted";

export interface DocumentStatusRecord {
  id: string;
  workspaceId?: string;
  knowledgeBaseId?: string | null;
  folderId?: string | null;
  filename?: string | null;
  title?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  status?: string | null;
  progress?: number | null;
  currentStep?: string | null;
  errorMessage?: string | null;
  chunkCount?: number | null;
  embeddingModel?: string | null;
  summary?: string | null;
  suggestedQuestions?: unknown;
  createdAt?: string | Date;
  updatedAt?: string | Date;
  user?: {
    name?: string | null;
    email?: string | null;
  } | null;
}

export interface DocumentSseEvent {
  eventId: string;
  type: Exclude<DocumentEventType, "snapshot">;
  workspaceId: string;
  knowledgeBaseId?: string | null;
  documentId: string;
  document?: DocumentStatusRecord;
  timestamp: string;
}

const INDEXED_STATUSES = ["INDEXED", "READY", "COMPLETE", "COMPLETED"];
const PROCESSING_STATUSES = ["UPLOADED", "PROCESSING", "PENDING", "INGESTING"];
const CANCELLED_STATUSES = ["CANCELLED", "CANCELED"];
const ERROR_STATUSES = ["ERROR", "FAILED", ...CANCELLED_STATUSES];

export function normalizeDocumentStatus(status: string | null | undefined): string {
  return String(status || "").toUpperCase();
}

export function isDocumentIndexed(doc: { status?: string | null }): boolean {
  return INDEXED_STATUSES.includes(normalizeDocumentStatus(doc?.status));
}

export function isDocumentProcessing(doc: { status?: string | null }): boolean {
  return PROCESSING_STATUSES.includes(normalizeDocumentStatus(doc?.status));
}

export function isDocumentError(doc: { status?: string | null }): boolean {
  return ERROR_STATUSES.includes(normalizeDocumentStatus(doc?.status));
}

export function isDocumentCancelled(doc: { status?: string | null }): boolean {
  return CANCELLED_STATUSES.includes(normalizeDocumentStatus(doc?.status));
}

export function getDocumentProgress(doc: {
  status?: string | null;
  progress?: number | null;
}): number {
  if (isDocumentIndexed(doc)) return 100;
  const raw = Number(doc?.progress);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

export function applyDocumentSnapshot<T extends DocumentStatusRecord>(
  existingDocs: T[],
  snapshotDocs: DocumentStatusRecord[]
): T[] {
  const byId = new Map(snapshotDocs.map((doc) => [doc.id, doc]));
  const seen = new Set<string>();

  const merged = existingDocs.reduce<T[]>((acc, current) => {
    const fresh = byId.get(current.id);
    if (!fresh) {
      return acc;
    }
    seen.add(current.id);
    acc.push({
      ...current,
      ...fresh,
      user: fresh.user ?? current.user,
    });
    return acc;
  }, []);

  const additions: T[] = [];
  for (const fresh of snapshotDocs) {
    if (!seen.has(fresh.id)) {
      additions.push(fresh as T);
    }
  }

  return additions.length > 0 ? [...additions, ...merged] : merged;
}

export function mergeDocumentEvent<T extends DocumentStatusRecord>(
  existingDocs: T[],
  event: DocumentSseEvent
): T[] {
  if (event.type === "deleted") {
    return existingDocs.filter((doc) => doc.id !== event.documentId);
  }

  const incoming = event.document;
  if (!incoming) return existingDocs;

  const index = existingDocs.findIndex((doc) => doc.id === event.documentId);
  if (index === -1) {
    if (event.type === "created") {
      return [incoming as T, ...existingDocs];
    }
    return existingDocs;
  }

  const next = [...existingDocs];
  next[index] = {
    ...next[index],
    ...incoming,
    user: incoming.user ?? next[index].user,
  };
  return next;
}
