"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Download,
  Eye,
  FileText,
  Folder as FolderIcon,
  MessageSquare,
  MoreVertical,
  Trash2,
} from "lucide-react";

import { Avatar } from "@/components/ui/avatar";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type DocumentStatusRecord,
  getDocumentProgress,
  isDocumentCancelled,
  isDocumentError,
  isDocumentIndexed,
  isDocumentProcessing,
  normalizeDocumentStatus,
} from "@/lib/document-status";
import { formatDate, formatFileName, formatFileSize, formatMimeType } from "@/lib/format";
import { cn } from "@/lib/utils";

interface DocumentTableProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  folders?: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  documents: any[];
  onOpenFolder?: (id: string) => void;
  onDelete: (id: string) => void;
  deletingId?: string | null;
}

export function getDocumentName(doc: {
  filename?: string | null;
  title?: string | null;
}): string {
  return (
    formatFileName(doc.filename || "") ||
    doc.title ||
    doc.filename ||
    "Untitled document"
  );
}

export { isDocumentIndexed };

export function DocumentStatus({ doc }: { doc: DocumentStatusRecord }) {
  const status = normalizeDocumentStatus(doc.status);
  const isError = isDocumentError(doc);
  const isCancelled = isDocumentCancelled(doc);
  const isProcessing = isDocumentProcessing(doc);
  const isIndexed = isDocumentIndexed(doc);

  if (isProcessing) {
    const progress = getDocumentProgress(doc);
    const isQueued = progress === 0;
    const step =
      typeof doc.currentStep === "string" && doc.currentStep.trim()
        ? doc.currentStep.trim()
        : null;
    const stepLabel = step || (isQueued ? "Queued" : "Processing…");
    const badgeLabel = progress > 0 ? `Processing ${progress}%` : "Queued";

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="inline-flex max-w-[155px] cursor-help flex-col gap-1.5">
            <StatusBadge status="processing" label={badgeLabel} />
            <Progress
              value={progress}
              indeterminate={isQueued}
              aria-label={`Processing progress: ${progress}%`}
              aria-valuetext={`${progress}% — ${stepLabel}`}
              className="h-1 w-28 min-w-[52px]"
              indicatorClassName="bg-warning"
            />
            <span className="truncate text-[11px] leading-tight text-muted-foreground">
              {stepLabel}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs">
          {stepLabel} ({progress}%)
        </TooltipContent>
      </Tooltip>
    );
  }

  const badge = isIndexed ? (
    <StatusBadge status="indexed" label="Indexed" />
  ) : isCancelled ? (
    <StatusBadge status="cancelled" label="Cancelled" />
  ) : isError ? (
    <StatusBadge status="failed" label="Error" />
  ) : (
    <StatusBadge status={status || "unknown"} />
  );

  if (!isError || !doc.errorMessage) return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help">{badge}</span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        {doc.errorMessage}
      </TooltipContent>
    </Tooltip>
  );
}

export function DocumentActions({
  doc,
  onDelete,
  align = "end",
  showChat = false,
}: {
  doc: DocumentStatusRecord;
  onDelete: (id: string) => void;
  align?: "start" | "end";
  showChat?: boolean;
}) {
  const router = useRouter();
  const name = getDocumentName(doc);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Actions for ${name}`}
          onClick={(event) => event.stopPropagation()}
        >
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        className="w-48"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {showChat ? (
          <DropdownMenuItem
            onSelect={() =>
              router.push(
                `/chat?documentId=${doc.id}&documentTitle=${encodeURIComponent(name)}`
              )
            }
            className="gap-2"
          >
            <MessageSquare className="size-4" /> Chat with document
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onSelect={() => router.push(`/documents/${doc.id}`)}
          className="gap-2"
        >
          <Eye className="size-4" /> Open preview
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="gap-2">
          <a href={`/api/documents/${doc.id}/download`} download>
            <Download className="size-4" /> Download
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          className="gap-2"
          onSelect={(e) => { e.stopPropagation(); onDelete(doc.id); }}
        >
          <Trash2 className="size-4" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DocumentTable({
  folders = [],
  documents,
  onOpenFolder,
  onDelete,
  deletingId,
}: DocumentTableProps) {
  const router = useRouter();

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Documents table"
      className="hidden overflow-x-auto rounded-xl border border-border bg-card shadow-card md:block"
    >
      <table className="w-full min-w-[980px] table-fixed text-left text-sm">
        <colgroup>
          <col className="w-[25%]" />
          <col className="w-[9%]" />
          <col className="w-[9%]" />
          <col className="w-[16%]" />
          <col className="w-[15%]" />
          <col className="w-[11%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead className="border-b border-border bg-muted/40">
          <tr className="text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">Type</th>
            <th className="px-4 py-3 font-medium">Size</th>
            <th className="px-4 py-3 font-medium">Uploaded by</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Uploaded</th>
            <th className="px-4 py-3 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {folders.map((folder) => (
            <tr
              key={`folder-${folder.id}`}
              className="group cursor-pointer transition-colors hover:bg-muted/40"
              onClick={() => onOpenFolder?.(folder.id)}
            >
              <td className="px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info">
                    <FolderIcon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="truncate font-medium text-foreground group-hover:text-primary-accent">
                    {folder.name}
                  </span>
                </div>
              </td>
              <td className="px-4 py-3 text-muted-foreground">Folder</td>
              <td className="px-4 py-3 text-muted-foreground">—</td>
              <td className="px-4 py-3 text-muted-foreground">—</td>
              <td className="px-4 py-3 text-muted-foreground">—</td>
              <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                {formatDate(folder.createdAt)}
              </td>
              <td className="px-4 py-3 text-right text-xs text-muted-foreground">
                Open
              </td>
            </tr>
          ))}

          {documents.map((doc) => {
            const name = getDocumentName(doc);
            return (
              <tr
                key={doc.id}
                className={cn(
                  "group cursor-pointer transition-colors hover:bg-muted/40",
                  deletingId === doc.id && "pointer-events-none opacity-50"
                )}
                onClick={(e) => {
                  // Don't navigate if click came from the actions column
                  const actionsCell = (e.currentTarget as HTMLElement).querySelector(
                    "[data-actions-cell]"
                  );
                  if (actionsCell?.contains(e.target as Node)) return;
                  router.push(`/documents/${doc.id}`);
                }}
              >
                <td className="px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-accent">
                      <FileText className="size-4" aria-hidden="true" />
                    </span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Link
                          href={`/documents/${doc.id}`}
                          className="truncate font-medium text-foreground hover:underline"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {name}
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-sm">
                        {doc.filename || name}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <Badge tone="neutral" size="sm">
                    {formatMimeType(doc.mimeType)}
                  </Badge>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                  {formatFileSize(doc.fileSize || 0)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar name={doc.user?.name || doc.user?.email} size="sm" aria-hidden="true" />
                    <span className="truncate text-muted-foreground">
                      {doc.user?.name || doc.user?.email || "Unknown"}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <DocumentStatus doc={doc} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                  <span title={new Date(doc.createdAt).toLocaleString()}>
                    {formatDate(doc.createdAt)}
                  </span>
                </td>
                <td
                  data-actions-cell
                  className="px-4 py-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={(event) => {
                        event.stopPropagation();
                        router.push(
                          `/chat?documentId=${doc.id}&documentTitle=${encodeURIComponent(name)}`
                        );
                      }}
                    >
                      <MessageSquare className="size-3.5" />
                      <span className="hidden lg:inline">Chat</span>
                    </Button>
                    <DocumentActions doc={doc} onDelete={onDelete} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
