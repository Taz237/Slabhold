export const REPORT_REASONS = [
  { id: "spam", label: "Spam" },
  { id: "harassment", label: "Harassment or bullying" },
  { id: "hate", label: "Hate speech" },
  { id: "sexual", label: "Sexual content" },
  { id: "violence", label: "Violence or threats" },
  { id: "scam", label: "Scam or fraud" },
  { id: "misleading_listing", label: "Fake or misleading listing" },
  { id: "other", label: "Other" },
] as const;

/**
 * The reasons a report sheet offers. The listing reason is left out while
 * selling between collectors is on hold. It stays in REPORT_REASONS, so a
 * report filed with it still reads, and putting it back is this one line.
 */
export const REPORT_REASON_CHOICES = REPORT_REASONS.filter((reason) => reason.id !== "misleading_listing");

export type ReportReason = (typeof REPORT_REASONS)[number]["id"];
export type ReportTargetType = "post" | "reply" | "user" | "vouch" | "vouch_reply" | "card_comment";

const REASON_IDS = new Set<string>(REPORT_REASONS.map((reason) => reason.id));

export const REPORT_VOUCH_GONE = "That vouch is gone.";
export const REPORT_COMMENT_GONE = "That comment is gone.";
/** The database doesn't take card comment reports until its unapplied migration is run. */
export const REPORT_COMMENTS_NOT_READY = "Comment reports aren't switched on yet. Try again later.";

export type ReportInput = {
  reporterId: string;
  targetType: string;
  targetId: string;
  reportedUserId: string;
  reason: string;
  details?: string | null;
};

export type ReportInsert = {
  reporter_id: string;
  target_type: ReportTargetType;
  target_id: string;
  reported_user_id: string;
  reason: ReportReason;
  details: string | null;
};

/** Null when the report can be saved. */
export function validateReport(input: {
  reason: string;
  details?: string | null;
  targetType?: string;
  targetId?: string;
  reportedUserId?: string;
}): string | null {
  if (!REASON_IDS.has(input.reason)) return "Pick a reason.";
  if (input.details && input.details.length > 500) return "Keep details to 500 characters.";
  if (input.targetType && !["post", "reply", "user", "vouch", "vouch_reply", "card_comment"].includes(input.targetType)) {
    return "That report target isn't supported.";
  }
  if (input.targetId !== undefined && !input.targetId.trim()) return "Missing report target.";
  if (input.reportedUserId !== undefined && !input.reportedUserId.trim()) {
    return "Missing reported account.";
  }
  return null;
}

export function reportInsert(input: ReportInput): ReportInsert | { error: string } {
  const problem = validateReport(input);
  if (problem) return { error: problem };
  const details = input.details?.trim() ?? "";
  return {
    reporter_id: input.reporterId,
    target_type: input.targetType as ReportTargetType,
    target_id: input.targetId.trim(),
    reported_user_id: input.reportedUserId.trim(),
    reason: input.reason as ReportReason,
    details: details ? details.slice(0, 500) : null,
  };
}

export type ReportWrite = {
  insert(row: ReportInsert): Promise<{ error?: string; code?: string }>;
};

/** A duplicate report is success and does not create a second row. */
export async function saveReport(
  db: ReportWrite,
  input: ReportInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = reportInsert(input);
  if ("error" in row) return { ok: false, error: row.error };
  const result = await db.insert(row);
  if (!result.error || result.code === "23505") return { ok: true };
  // The database couldn't find the vouch (removed, or its reply was): say so plainly.
  if (result.code === "P0002" && (row.target_type === "vouch" || row.target_type === "vouch_reply")) {
    return { ok: false, error: REPORT_VOUCH_GONE };
  }
  if (row.target_type === "card_comment") {
    // The comment was deleted between the read and the save.
    if (result.code === "P0002") return { ok: false, error: REPORT_COMMENT_GONE };
    // 22023 and 23514: this database doesn't know the target type yet.
    if (result.code === "22023" || result.code === "23514") return { ok: false, error: REPORT_COMMENTS_NOT_READY };
  }
  return { ok: false, error: result.error };
}

export const REPORT_DAILY_LIMIT = 20;
/** Shown when a safety action never reached the server (offline, or a deploy mid-request). */
export const SAFETY_ACTION_FAILED = "Something went wrong. Try again.";

export const REPORT_LIMIT_MESSAGE = "You've sent a lot of reports today. Try again tomorrow";
export const REPORT_TARGET_GONE = "That post or reply is gone.";

/** Who wrote a post, reply or card comment, read on the server. Null when it's gone or hidden from the reader. */
export type AuthorLookup = (
  table: "posts" | "comments" | "card_comments",
  id: string,
) => Promise<{ userId: string | null; error?: string }>;

/**
 * The account a report is about. Post, reply and card comment reports use the
 * real author, never the id the client sent. A user report is about its target.
 * Vouch reports go through reportedAccountFor in ./vouch-report.
 */
export async function reportedAccount(
  targetType: string,
  targetId: string,
  lookup: AuthorLookup,
): Promise<{ userId: string } | { error: string }> {
  const id = targetId.trim();
  if (targetType === "user") return id ? { userId: id } : { error: "Missing report target." };
  if (targetType !== "post" && targetType !== "reply" && targetType !== "card_comment") {
    return { error: "That report target isn't supported." };
  }
  const onCard = targetType === "card_comment";
  const found = await lookup(targetType === "post" ? "posts" : onCard ? "card_comments" : "comments", id);
  if (found.error) return { error: found.error };
  return found.userId ? { userId: found.userId } : { error: onCard ? REPORT_COMMENT_GONE : REPORT_TARGET_GONE };
}

/** Counts the reporter's own reports since a time. A failed count reads as null. */
export type ReportCounter = (reporterId: string, sinceIso: string) => Promise<number | null>;

/**
 * True once the reporter has sent the daily limit in the last 24 hours. A
 * failed count lets the report through; the database cap is the hard stop.
 */
export async function reportCapReached(
  reporterId: string,
  count: ReportCounter,
  now = Date.now(),
): Promise<boolean> {
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const sent = await count(reporterId, since);
  return sent !== null && sent >= REPORT_DAILY_LIMIT;
}
