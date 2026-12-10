import { AI_DEFAULT_MODEL, aiMonthlyCapMicro } from "./ai-spend";

/**
 * The photo check's settings, all read on the server and all in one place:
 *   SCAN_AI_CHECK            "1" turns the check on. Anything else (or unset) is off.
 *   ANTHROPIC_API_KEY        the key. Server only, never in code. No key: off, whatever the switch says.
 *   SCAN_AI_MODEL            the model's name. Unset: AI_DEFAULT_MODEL.
 *   SCAN_AI_MONTHLY_CAP_USD  the month's cap in dollars. Unset: 100. Never above 100.
 * Off means off: no call is made, no photo leaves the phone, and the app is as it was.
 */
export type AiCheckSettings = { on: boolean; model: string; capMicro: number; apiKey: string };

type Env = Record<string, string | undefined>;

export function aiCheckSettings(env: Env = process.env): AiCheckSettings {
  const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
  const capMicro = aiMonthlyCapMicro(env.SCAN_AI_MONTHLY_CAP_USD);
  return {
    on: env.SCAN_AI_CHECK === "1" && Boolean(apiKey) && capMicro > 0,
    model: env.SCAN_AI_MODEL?.trim() || AI_DEFAULT_MODEL,
    capMicro,
    apiKey,
  };
}
