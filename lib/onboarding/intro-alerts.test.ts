import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { introCanAsk, introTurnOn, type IntroAlertsDeps, type IntroNative } from "@/lib/onboarding/intro-alerts";
import type { NativePermission } from "@/lib/push/native-client";

type Calls = { available: number; permission: number; enable: number; server: number; saved: string[]; remembered: string[]; tracked: string[] };

function setup(over: {
  nativeApp?: boolean;
  plugin?: boolean;
  permission?: NativePermission | null;
  token?: string | null;
  server?: boolean;
  optedIn?: boolean;
  saves?: boolean;
  native?: Partial<IntroNative>;
  loadFails?: boolean;
} = {}) {
  const calls: Calls = { available: 0, permission: 0, enable: 0, server: 0, saved: [], remembered: [], tracked: [] };
  const native: IntroNative = {
    nativePushAvailable: () => ((calls.available += 1), over.plugin ?? true),
    nativePushPermission: async () => ((calls.permission += 1), over.permission === undefined ? "prompt" : over.permission),
    nativePushEnable: async () => ((calls.enable += 1), over.token === undefined ? "ab".repeat(32) : over.token),
    ...over.native,
  };
  const deps: IntroAlertsDeps = {
    nativeApp: () => over.nativeApp ?? true,
    loadNative: async () => {
      if (over.loadFails) throw new Error("ChunkLoadError");
      return native;
    },
    serverAvailable: async () => ((calls.server += 1), over.server ?? true),
    optedIn: () => over.optedIn ?? false,
    saveToken: async (token) => (calls.saved.push(token), over.saves ?? true),
    rememberOptIn: (userId) => void calls.remembered.push(userId),
    track: (result) => void calls.tracked.push(result),
  };
  return { deps, calls };
}

describe("intro alerts: can this phone be asked?", () => {
  it("yes in the iPhone app with the push plugin, before iOS has been asked", async () => {
    const { deps, calls } = setup();
    assert.equal(await introCanAsk("user-ada", deps), true);
    assert.equal(calls.enable, 0, "checking never shows the iOS prompt");
  });

  it("no on the website, and the app's native code is never loaded", async () => {
    const { deps, calls } = setup({ nativeApp: false });
    assert.equal(await introCanAsk("user-ada", deps), false);
    assert.equal(await introTurnOn("user-ada", deps), false);
    assert.deepEqual([calls.available, calls.permission, calls.enable, calls.server], [0, 0, 0, 0]);
  });

  it("no on an app build without the push plugin, and the plugin is never called", async () => {
    const { deps, calls } = setup({ plugin: false });
    assert.equal(await introCanAsk("user-ada", deps), false);
    assert.equal(await introTurnOn("user-ada", deps), false);
    assert.deepEqual([calls.permission, calls.enable, calls.server], [0, 0, 0]);
    assert.deepEqual(calls.saved, []);
  });

  it("no once iOS was told no, or when the permission can't be read", async () => {
    for (const permission of ["denied", null] as const) {
      const { deps, calls } = setup({ permission });
      assert.equal(await introCanAsk("user-ada", deps), false, String(permission));
      assert.equal(calls.server, 0, "a phone that can't be asked makes no request");
    }
  });

  it("no when alerts are already on for this account on this phone", async () => {
    const { deps } = setup({ permission: "granted", optedIn: true });
    assert.equal(await introCanAsk("user-ada", deps), false);
  });

  it("no while the server can't send to iPhones", async () => {
    const { deps } = setup({ server: false });
    assert.equal(await introCanAsk("user-ada", deps), false);
  });

  it("never throws: a failed load or a plugin error reads as no", async () => {
    assert.equal(await introCanAsk("user-ada", setup({ loadFails: true }).deps), false);
    const broken = setup({
      native: {
        nativePushPermission: async () => {
          throw new Error("plugin not implemented");
        },
      },
    });
    assert.equal(await introCanAsk("user-ada", broken.deps), false);
  });
});

describe("intro alerts: the tap", () => {
  it("asks iOS, saves this phone's token and remembers the choice for this account", async () => {
    const { deps, calls } = setup();
    assert.equal(await introTurnOn("user-ada", deps), true);
    assert.equal(calls.enable, 1);
    assert.deepEqual(calls.saved, ["ab".repeat(32)]);
    assert.deepEqual(calls.remembered, ["user-ada"]);
    assert.deepEqual(calls.tracked, ["granted"]);
  });

  it("a no from iOS saves nothing", async () => {
    const { deps, calls } = setup({ token: null });
    assert.equal(await introTurnOn("user-ada", deps), false);
    assert.deepEqual(calls.saved, []);
    assert.deepEqual(calls.remembered, []);
    assert.deepEqual(calls.tracked, ["denied"]);
  });

  it("a token the server didn't take is not remembered as on", async () => {
    const { deps, calls } = setup({ saves: false });
    assert.equal(await introTurnOn("user-ada", deps), false);
    assert.deepEqual(calls.remembered, []);
  });

  it("never throws when the plugin does", async () => {
    const { deps } = setup({
      native: {
        nativePushEnable: async () => {
          throw new Error("plugin not implemented");
        },
      },
    });
    assert.equal(await introTurnOn("user-ada", deps), false);
    assert.equal(await introTurnOn("user-ada", setup({ loadFails: true }).deps), false);
  });
});
