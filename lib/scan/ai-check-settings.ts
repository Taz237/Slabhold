import { AI_DEFAULT_MODEL, aiMonthlyCapMicro } from "./ai-spend";

/**
 * The photo check's settings, all read on the server and all in one place:
 *   SCAN_AI_CHECK            "1" turns the check on for everyone. "test" turns it on only for the
 *                            usernames in SCAN_AI_TEST_USERS (aiCheckFor). Anything else (or unset) is off.
 *   SCAN_AI_TEST_USERS       test mode's list: Slabhold usernames, comma-separated, any case, with or
 *                            without "@". Server only. Empty or unset: test mode runs for no one.
 *   ANTHROPIC_API_KEY        the key. Server only, never in code. No key: off, whatever the switch says.
 *   SCAN_AI_MODEL            the model's name. Unset: AI_DEFAULT_MODEL.
 *   SCAN_AI_MONTHLY_CAP_USD  the month's cap in dollars. Unset: 100. Never above 100.
 * Off means off: no call is made, no photo leaves the phone, and the app is as it was.
 */
export type AiCheckSettings = {
  /** On for everyone: SCAN_AI_CHECK is "1", with a key and a cap. */
  on: boolean;
  /** "all": everyone. "test": the listed usernames only. "off": no one. Never past "off" without a key and a cap. */
  mode: AiCheckMode;
  /** SCAN_AI_TEST_USERS, each lower case with no "@". Only read in test mode. */
  testUsers: readonly string[];
  model: string;
  capMicro: number;
  apiKey: string;
};

export type AiCheckMode = "off" | "test" | "all";

type Env = Record<string, string | undefined>;

const plainUsername = (username: string) => username.trim().replace(/^@/, "").toLowerCase();

function testUsersFrom(raw: string | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map(plainUsername).filter(Boolean))];
}

export function aiCheckSettings(env: Env = process.env): AiCheckSettings {
  const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
  const capMicro = aiMonthlyCapMicro(env.SCAN_AI_MONTHLY_CAP_USD);
  const ready = Boolean(apiKey) && capMicro > 0;
  const mode: AiCheckMode = !ready ? "off" : env.SCAN_AI_CHECK === "1" ? "all" : env.SCAN_AI_CHECK === "test" ? "test" : "off";
  return {
    on: mode === "all",
    mode,
    testUsers: testUsersFrom(env.SCAN_AI_TEST_USERS),
    model: env.SCAN_AI_MODEL?.trim() || AI_DEFAULT_MODEL,
    capMicro,
    apiKey,
  };
}

/**
 * Whether the photo check runs for this collector. "all": yes, with no lookup. "off": no, with no
 * lookup. "test": only an account whose username is on the SCAN_AI_TEST_USERS list, matched
 * without case. An empty list, no username or a lookup that fails is a no: that scan is as it is
 * with the check off.
 */
export async function aiCheckFor(
  userId: string,
  settings: Pick<AiCheckSettings, "mode" | "testUsers">,
  usernameOf: (userId: string) => Promise<string | null>,
): Promise<boolean> {
  if (settings.mode === "all") return true;
  if (settings.mode !== "test" || !userId || settings.testUsers.length === 0) return false;
  const username = await usernameOf(userId).catch(() => null);
  return Boolean(username) && settings.testUsers.includes(plainUsername(username!));
}
