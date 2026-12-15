"use client";

import type {
  ComplaintCategory,
  ComplaintPriority,
  ComplaintStatus,
  Role,
} from "@prisma/client";
import { AlertCircle, CheckCircle2, MessageSquareWarning, RefreshCw, Search, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useAppUi } from "@/components/providers";
import { LoadingButton } from "@/components/ui/loading";
import {
  ASSIGNEE_ROLE_LABELS,
  COMPLAINT_CATEGORIES,
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_PRIORITY_LABELS,
  COMPLAINT_STATUS_LABELS,
  resolveComplaintAssignee,
} from "@/lib/complaint-routing";

export interface ComplaintItem {
  id: string;
  complaintNumber: string;
  storeId: string | null;
  createdById: string;
  createdByRole: Role;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  subject: string;
  description: string;
  relatedEntity: string | null;
  assignedRole: Role;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canManage: boolean;
  store: { id: string; code: string; name: string } | null;
  createdBy: { id: string; name: string; username: string | null; role: Role };
  resolvedBy: { id: string; name: string; username: string | null; role: Role } | null;
}

interface ComplaintsWorkspaceProps {
  userRole: Role;
  userName: string;
  userStoreId: string | null;
  activeStores: Array<{ id: string; code: string; name: string }>;
  initialComplaints: ComplaintItem[];
}

const PRIORITY_BADGE: Record<ComplaintPriority, string> = {
  LOW: "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300",
  MEDIUM: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300",
  HIGH: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  CRITICAL: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
};

const STATUS_BADGE: Record<ComplaintStatus, string> = {
  OPEN: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300",
  IN_REVIEW: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
  RESOLVED: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300",
  CLOSED: "border-zinc-300 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300",
};

export function ComplaintsWorkspace({
  userRole,
  userName,
  userStoreId,
  activeStores,
  initialComplaints,
}: ComplaintsWorkspaceProps) {
  const { pushToast } = useAppUi();
  const router = useRouter();
  const [complaints, setComplaints] = useState<ComplaintItem[]>(initialComplaints);
  const [refreshing, setRefreshing] = useState(false);

  const [category, setCategory] = useState<ComplaintCategory>("PLATFORM_UI_UX");
  const [priority, setPriority] = useState<ComplaintPriority>("MEDIUM");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [relatedEntity, setRelatedEntity] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<string>(
    userStoreId ?? activeStores[0]?.id ?? "",
  );
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const targetAssigneeRole = useMemo(
    () => resolveComplaintAssignee(category, userRole),
    [category, userRole],
  );
  const selectedCategoryMeta = useMemo(
    () => COMPLAINT_CATEGORIES.find((c) => c.value === category) ?? COMPLAINT_CATEGORIES[0],
    [category],
  );

  const counts = useMemo(() => {
    return {
      total: complaints.length,
      open: complaints.filter((c) => c.status === "OPEN").length,
      inReview: complaints.filter((c) => c.status === "IN_REVIEW").length,
      resolved: complaints.filter((c) => c.status === "RESOLVED" || c.status === "CLOSED").length,
    };
  }, [complaints]);

  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return complaints.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.complaintNumber.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.createdBy.name.toLowerCase().includes(q) ||
        (item.relatedEntity ?? "").toLowerCase().includes(q)
      );
    });
  }, [complaints, statusFilter, categoryFilter, searchQuery]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/complaints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          priority,
          subject,
          description,
          relatedEntity: relatedEntity.trim() || undefined,
          storeId: !userStoreId && selectedStoreId ? selectedStoreId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to submit complaint");
      }
      setComplaints((prev) => [data.complaint, ...prev]);
      setSubject("");
      setDescription("");
      setRelatedEntity("");
      router.refresh();
      pushToast({
        title: "Complaint submitted",
        message: `${data.complaint.complaintNumber} routed to ${ASSIGNEE_ROLE_LABELS[data.complaint.assignedRole as Role]}.`,
        type: "success",
      });
    } catch (error) {
      pushToast({
        title: "Unable to submit complaint",
        message: error instanceof Error ? error.message : "Unknown error",
        type: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshComplaintsFromDb() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/complaints", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load complaints");
      }
      setComplaints(data.complaints ?? []);
    } catch (error) {
      pushToast({
        title: "Refresh failed",
        message: error instanceof Error ? error.message : "Unknown error",
        type: "error",
      });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleStatusUpdate(complaintId: string, nextStatus: ComplaintStatus) {
    setUpdatingId(complaintId);
    try {
      const note = resolutionNotes[complaintId]?.trim() || undefined;
      const res = await fetch(`/api/complaints/${complaintId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          resolutionNote: note,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to update complaint");
      }
      setComplaints((prev) => prev.map((c) => (c.id === complaintId ? data.complaint : c)));
      setResolutionNotes((prev) => {
        const next = { ...prev };
        delete next[complaintId];
        return next;
      });
      setActiveActionId(null);
      router.refresh();
      pushToast({
        title: "Complaint updated",
        message: `${data.complaint.complaintNumber} marked as ${COMPLAINT_STATUS_LABELS[nextStatus]}.`,
        type: "success",
      });
    } catch (error) {
      pushToast({
        title: "Update failed",
        message: error instanceof Error ? error.message : "Unknown error",
        type: "error",
      });
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquareWarning className="h-5 w-5 text-zinc-900 dark:text-[#F5F5F5]" />
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
              Complaints &amp; Escalations
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
            Submit platform UI/UX, product quality, procurement, or internal store complaints.
            Issues automatically route to the appropriate Store Manager, Store Admin, or Platform Super Admin.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-center dark:border-[#292929] dark:bg-[#111111]">
            <p className="text-[10px] uppercase tracking-wide text-zinc-500">Visible</p>
            <p className="text-base font-semibold">{counts.total}</p>
          </div>
          <div className="rounded-md border border-rose-200 bg-rose-50/70 px-3 py-2 text-center dark:border-rose-900/60 dark:bg-rose-950/20">
            <p className="text-[10px] uppercase tracking-wide text-rose-700 dark:text-rose-300">Open</p>
            <p className="text-base font-semibold text-rose-700 dark:text-rose-300">{counts.open}</p>
          </div>
          <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-center dark:border-amber-900/60 dark:bg-amber-950/20">
            <p className="text-[10px] uppercase tracking-wide text-amber-700 dark:text-amber-300">In Review</p>
            <p className="text-base font-semibold text-amber-700 dark:text-amber-300">{counts.inReview}</p>
          </div>
          <div className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-center dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <p className="text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Resolved</p>
            <p className="text-base font-semibold text-emerald-700 dark:text-emerald-300">{counts.resolved}</p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* Submit Complaint Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414] lg:col-span-5"
        >
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-[#F5F5F5]">
              File a New Complaint
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500 dark:text-[#A3A3A3]">
              Filing as <span className="font-medium text-zinc-800 dark:text-zinc-200">{userName}</span> ({ASSIGNEE_ROLE_LABELS[userRole]})
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Complaint Category *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              {COMPLAINT_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-zinc-500 dark:text-[#A3A3A3]">
              {selectedCategoryMeta?.description}
            </p>
          </div>

          <div className="rounded-md border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs dark:border-sky-900/60 dark:bg-sky-950/30">
            <span className="font-medium text-sky-900 dark:text-sky-200">Auto-Routed To: </span>
            <span className="font-semibold text-sky-800 dark:text-sky-300">
              {ASSIGNEE_ROLE_LABELS[targetAssigneeRole]}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="CRITICAL">Critical</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Reference (Optional)
              </label>
              <input
                type="text"
                value={relatedEntity}
                onChange={(e) => setRelatedEntity(e.target.value)}
                placeholder="SKU, Order #, PO #, Page..."
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
          </div>

          {!userStoreId && activeStores.length > 0 && userRole === "B2B_CUSTOMER" && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Store (for Store/Product Complaints)
              </label>
              <select
                value={selectedStoreId}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                {activeStores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.code} — {store.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Subject *
            </label>
            <input
              type="text"
              required
              minLength={4}
              maxLength={160}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of the issue..."
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Detailed Description *
            </label>
            <textarea
              required
              minLength={10}
              maxLength={2000}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happened, steps to reproduce, or operational impact..."
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-[#292929] dark:bg-[#111111]"
            />
          </div>

          <LoadingButton
            type="submit"
            loading={submitting}
            loadingText="Submitting..."
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-[#F5F5F5] dark:text-[#090909] dark:hover:bg-zinc-200"
          >
            <Send className="h-3.5 w-3.5" />
            Submit Complaint
          </LoadingButton>
        </form>

        {/* Complaints Queue & History */}
        <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 dark:border-[#292929] dark:bg-[#141414] lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-[#F5F5F5]">
              Complaint Queue &amp; Tracking
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-zinc-500">
                Showing {filteredComplaints.length} of {complaints.length}
              </span>
              <LoadingButton
                type="button"
                loading={refreshing}
                loadingText="Syncing..."
                onClick={() => void refreshComplaintsFromDb()}
                className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:text-zinc-200 dark:hover:bg-[#1B1B1B]"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </LoadingButton>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search #, subject, user..."
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="ALL">All Categories</option>
              {COMPLAINT_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="IN_REVIEW">In Review</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </select>
          </div>

          {filteredComplaints.length === 0 ? (
            <div className="rounded-md border border-dashed border-zinc-300 p-8 text-center dark:border-[#292929]">
              <AlertCircle className="mx-auto h-8 w-8 text-zinc-400" />
              <p className="mt-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
                No complaints match your current view.
              </p>
              <p className="mt-1 text-[11px] text-zinc-500">
                Use the form on the left to submit a new complaint or clear filters above.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredComplaints.map((item) => {
                const isManaging = activeActionId === item.id;
                return (
                  <div
                    key={item.id}
                    className="space-y-2.5 rounded-md border border-zinc-200 bg-zinc-50/70 p-4 dark:border-[#292929] dark:bg-[#111111]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                            {item.complaintNumber}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE[item.status]}`}>
                            {COMPLAINT_STATUS_LABELS[item.status]}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${PRIORITY_BADGE[item.priority]}`}>
                            {COMPLAINT_PRIORITY_LABELS[item.priority]}
                          </span>
                          <span className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] text-zinc-600 dark:border-[#292929] dark:bg-[#141414] dark:text-zinc-300">
                            {COMPLAINT_CATEGORY_LABELS[item.category]}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                          {item.subject}
                        </h3>
                      </div>

                      <div className="text-right text-[11px] text-zinc-500">
                        <div>
                          Assigned:{" "}
                          <span className="font-medium text-zinc-800 dark:text-zinc-200">
                            {ASSIGNEE_ROLE_LABELS[item.assignedRole]}
                          </span>
                        </div>
                        <div>
                          Filed by {item.createdBy.name}
                          {item.store ? ` (${item.store.code})` : ""}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                      {item.description}
                    </p>

                    {item.relatedEntity && (
                      <p className="text-[11px] text-zinc-500">
                        Reference: <span className="font-mono">{item.relatedEntity}</span>
                      </p>
                    )}

                    {item.resolutionNote && (
                      <div className="flex items-start gap-2 rounded border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <div>
                          <span className="font-medium">Resolution Note: </span>
                          {item.resolutionNote}
                          {item.resolvedBy && (
                            <span className="ml-1 text-[11px] opacity-80">
                              — {item.resolvedBy.name}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {item.canManage && item.status !== "CLOSED" && (
                      <div className="border-t border-zinc-200 pt-2.5 dark:border-[#292929]">
                        {!isManaging ? (
                          <button
                            type="button"
                            onClick={() => setActiveActionId(item.id)}
                            className="rounded border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:bg-[#141414] dark:text-zinc-200 dark:hover:bg-[#1B1B1B]"
                          >
                            Update / Resolve Complaint
                          </button>
                        ) : (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={resolutionNotes[item.id] ?? ""}
                              onChange={(e) =>
                                setResolutionNotes((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              placeholder={
                                item.status === "RESOLVED"
                                  ? "Optional closing note (existing resolution note will be kept if left blank)..."
                                  : "Enter resolution or review note (min 3 chars to resolve/close)..."
                              }
                              className="w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#141414]"
                            />
                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.status === "OPEN" && (
                                <LoadingButton
                                  type="button"
                                  loading={updatingId === item.id}
                                  loadingText="Saving..."
                                  onClick={() => void handleStatusUpdate(item.id, "IN_REVIEW")}
                                  className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                                >
                                  Mark In Review
                                </LoadingButton>
                              )}
                              {item.status !== "RESOLVED" && (
                                <LoadingButton
                                  type="button"
                                  loading={updatingId === item.id}
                                  loadingText="Saving..."
                                  onClick={() => void handleStatusUpdate(item.id, "RESOLVED")}
                                  className="rounded bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-[#F5F5F5] dark:text-[#090909]"
                                >
                                  Resolve
                                </LoadingButton>
                              )}
                              <LoadingButton
                                type="button"
                                loading={updatingId === item.id}
                                loadingText="Saving..."
                                onClick={() => void handleStatusUpdate(item.id, "CLOSED")}
                                className="rounded border border-zinc-300 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-[#292929] dark:text-zinc-300"
                              >
                                Close
                              </LoadingButton>
                              <button
                                type="button"
                                onClick={() => setActiveActionId(null)}
                                className="px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
