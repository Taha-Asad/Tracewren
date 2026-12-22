/**
 * What a reader should see in a decrypted report. The submission form seals JSON (summary, reporterHandle,
 * reporterContact); other senders seal plain Markdown, which is returned untouched.
 */
export function readableReportBody(plain: string): string {
  if (!plain.trimStart().startsWith("{")) return plain;
  try {
    const sealed = JSON.parse(plain) as { summary?: unknown; reporterHandle?: unknown; reporterContact?: unknown };
    if (typeof sealed.summary !== "string") return plain;
    const from = [sealed.reporterHandle, sealed.reporterContact].filter((v): v is string => typeof v === "string" && v.trim() !== "");
    return from.length ? `${sealed.summary}\n\nReported by ${from.join(", ")}` : sealed.summary;
  } catch {
    return plain;
  }
}
