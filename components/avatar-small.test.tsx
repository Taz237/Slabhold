import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { Avatar } from "@/components/avatar";
import { ImageLightboxProvider } from "@/components/image-lightbox";
import { SmallAvatarImg } from "@/components/small-avatar-img";
import { installDom } from "@/lib/test/dom";

const { win } = installDom();

const STORE = "https://store.test/storage/v1/object/public/avatars";
const FULL = `${STORE}/user-1/abc-full.jpg`;
const SMALL = `${STORE}/user-1/abc-small.jpg`;
const OLD = `${STORE}/user-1/9f1c2d3e.jpg`;

async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<ImageLightboxProvider>{node}</ImageLightboxProvider>));
  const img = () => host.querySelector("img");
  const fail = () => act(async () => void img()?.dispatchEvent(new win.Event("error")));
  return { host, img, fail };
}

describe("list avatars use the small copy", () => {
  it("loads the small copy at list sizes", async () => {
    const { img } = await mount(<Avatar name="Sam" image={FULL} className="h-10 w-10" />);
    assert.equal(img()?.getAttribute("src"), SMALL);
  });

  it("uses the small copy at the default size too", async () => {
    const { img } = await mount(<Avatar name="Sam" image={FULL} expandable={false} />);
    assert.equal(img()?.getAttribute("src"), SMALL);
  });

  it("keeps the full picture in a profile header", async () => {
    const { img } = await mount(<Avatar name="Sam" image={FULL} className="-mt-14 h-24 w-24 shrink-0 text-xl" />);
    assert.equal(img()?.getAttribute("src"), FULL);
  });

  it("shows an older avatar's full picture straight away, with no request for a small copy", async () => {
    const { img } = await mount(<Avatar name="Sam" image={OLD} className="h-10 w-10" />);
    assert.equal(img()?.getAttribute("src"), OLD);
  });
});

describe("a small copy that won't load falls back to the full picture", () => {
  it("swaps the same <img> to the full picture, so nothing unmounts or flashes", async () => {
    const { img, fail } = await mount(<Avatar name="Sam" image={FULL} className="h-10 w-10" />);
    const before = img();
    await fail();
    assert.equal(img(), before);
    assert.equal(img()?.getAttribute("src"), FULL);
  });

  it("shows initials, never a broken image, when the full picture fails too", async () => {
    const { host, img, fail } = await mount(<Avatar name="Sam" image={FULL} className="h-10 w-10" />);
    await fail();
    await fail();
    assert.equal(img(), null);
    assert.ok(host.querySelector("[data-avatar-initials]"));
  });

  it("does the same for the plain faces in the trending rail and comments", async () => {
    let broken = 0;
    const { img, fail } = await mount(<SmallAvatarImg image={FULL} className="h-9 w-9" onBroken={() => (broken += 1)} />);
    assert.equal(img()?.getAttribute("src"), SMALL);
    await fail();
    assert.equal(img()?.getAttribute("src"), FULL);
    assert.equal(broken, 0);
    await fail();
    assert.equal(broken, 1);
  });

  it("catches a small copy that failed before the page woke up", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = `<img src="${SMALL}" alt="" loading="lazy" decoding="async" class="h-9 w-9">`;
    const server = host.querySelector("img")!;
    Object.defineProperty(server, "complete", { value: true });
    const { hydrateRoot } = await import("react-dom/client");
    await act(async () => void hydrateRoot(host, <SmallAvatarImg image={FULL} className="h-9 w-9" />));
    await act(async () => {});
    assert.equal(host.querySelector("img")?.getAttribute("src"), FULL);
  });
});
