import { ShieldAlert } from "lucide-react";
import Link from "next/link";

export function ForbiddenCard({
  title = "403 — Access Denied",
  message,
  fallbackHref = "/",
}: {
  title?: string;
  message: string;
  fallbackHref?: string;
}) {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141414]">
      <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
      <h1 className="mt-4 text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">{title}</h1>
      <p className="mt-2 text-sm text-zinc-600 dark:text-[#A3A3A3]">
        {message} This unauthorized access attempt has been recorded in the audit log.
      </p>
      <Link
        href={fallbackHref}
        className="mt-5 inline-block rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
      >
        Return to Authorized Workspace
      </Link>
    </div>
  );
}
