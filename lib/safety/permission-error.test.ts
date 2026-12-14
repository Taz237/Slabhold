import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BLOCKED_INTERACTION } from "./block";
import { confirmedBlock, isPermissionError, permissionErrorMessage, TRY_AGAIN } from "./permission-error";

function rpcClient(answer: { data: unknown; error: { code?: string; message?: string } | null }) {
  let calls = 0;
  return {
    calls: () => calls,
    rpc: async () => {
      calls += 1;
      return answer;
    },
  };
}

describe("permission errors", () => {
  it("spots a row-level-security refusal", () => {
    assert.equal(isPermissionError({ message: 'new row violates row-level security policy for table "likes"' }), true);
    assert.equal(isPermissionError({ message: "duplicate key" }), false);
    assert.equal(isPermissionError(null), false);
  });

  it("shows the try-again line when no block exists", async () => {
    const clear = rpcClient({ data: true, error: null });
    assert.equal(await permissionErrorMessage(clear, "u1", "u2"), TRY_AGAIN);
    assert.equal(TRY_AGAIN, "That didn't go through. Try again.");
  });

  it("still shows the block message for a real block", async () => {
    const blocked = rpcClient({ data: false, error: null });
    assert.equal(await permissionErrorMessage(blocked, "u1", "u2"), BLOCKED_INTERACTION);
  });

  it("never calls a failed check a block", async () => {
    const failed = rpcClient({ data: null, error: { code: "42501", message: "permission denied" } });
    assert.equal(await confirmedBlock(failed, "u1", "u2"), false);
    const threw = { rpc: async () => Promise.reject(new Error("offline")) };
    assert.equal(await confirmedBlock(threw, "u1", "u2"), false);
  });

  it("never blocks you from yourself or from nobody", async () => {
    const blocked = rpcClient({ data: false, error: null });
    assert.equal(await confirmedBlock(blocked, "u1", "u1"), false);
    assert.equal(await confirmedBlock(blocked, "u1", null), false);
    assert.equal(blocked.calls(), 0);
  });
});
