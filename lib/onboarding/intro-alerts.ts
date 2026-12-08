import { trackEvent } from "@/lib/analytics";
import { isNativeApp, loadNative } from "@/lib/ios/platform";
import { deviceOptedIn, rememberOptIn } from "@/lib/push/client";
import { apnsServerAvailable, nativeAskSurface, saveApnsToken, type NativePermission } from "@/lib/push/native-client";

/**
 * "Turn on alerts" on the intro screen. In the iPhone app it shows the real
 * iOS prompt, through the same plugin calls as Settings and the later
 * soft-ask. A build without the push plugin is never asked to use it. Nothing
 * here throws: any failure reads as "can't ask" and setup goes on.
 */

/** The parts of the app's native code this needs. */
export type IntroNative = {
  nativePushAvailable: () => boolean;
  nativePushPermission: () => Promise<NativePermission | null>;
  nativePushEnable: () => Promise<string | null>;
};

export type IntroAlertsDeps = {
  nativeApp: () => boolean;
  loadNative: () => Promise<IntroNative>;
  serverAvailable: () => Promise<boolean>;
  optedIn: (userId: string) => boolean;
  saveToken: (token: string) => Promise<boolean>;
  rememberOptIn: (userId: string) => void;
  track: (result: "granted" | "denied") => void;
};

const DEFAULT_DEPS: IntroAlertsDeps = {
  nativeApp: isNativeApp,
  loadNative,
  serverAvailable: apnsServerAvailable,
  optedIn: deviceOptedIn,
  saveToken: saveApnsToken,
  rememberOptIn: (userId) => rememberOptIn(userId, true),
  track: (result) => trackEvent("push_permission_result", { result }),
};

/**
 * Whether tapping "Turn on alerts" would do something real on this device,
 * right now. Never prompts. False on the website, on an app build without the
 * push plugin (the plugin is not called), once iOS has been told no, and
 * while the server can't send to iPhones.
 */
export async function introCanAsk(userId: string, deps: IntroAlertsDeps = DEFAULT_DEPS): Promise<boolean> {
  try {
    if (!deps.nativeApp()) return false;
    const native = await deps.loadNative();
    if (!native.nativePushAvailable()) return false;
    const permission = await native.nativePushPermission();
    const optedIn = deps.optedIn(userId);
    // Checked before the server, so a phone that can't be asked makes no request.
    if (nativeAskSurface({ pluginAvailable: true, serverAvailable: true, permission, optedIn }) !== "push") return false;
    return await deps.serverAvailable();
  } catch {
    return false;
  }
}

/**
 * The tap: iOS asks (once, ever), and a yes saves this phone's token for the
 * signed-in user. Resolves true when alerts are on. A no, an old build or any
 * error resolves false.
 */
export async function introTurnOn(userId: string, deps: IntroAlertsDeps = DEFAULT_DEPS): Promise<boolean> {
  try {
    if (!deps.nativeApp()) return false;
    const native = await deps.loadNative();
    if (!native.nativePushAvailable()) return false;
    const token = await native.nativePushEnable();
    deps.track(token ? "granted" : "denied");
    if (!token) return false;
    if (!(await deps.saveToken(token))) return false;
    deps.rememberOptIn(userId);
    return true;
  } catch {
    return false;
  }
}
