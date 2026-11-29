import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardSeoMeta, cardSeoName } from "./card-meta";

const nabers = {
  year: 2024,
  setBrand: "Panini Prizm",
  playerName: "Malik Nabers",
  cardNumber: "#322",
  grade: "PSA 10",
  parallel: "Base",
};

describe("public card title and description", () => {
  it("titles the card with year, set, player and grade", () => {
    assert.equal(cardSeoName(nabers), "2024 Panini Prizm Malik Nabers PSA 10");
    const meta = cardSeoMeta({ name: cardSeoName(nabers), latestSale: null });
    assert.equal(meta?.title, "2024 Panini Prizm Malik Nabers PSA 10 | Slabhold");
  });

  it("uses the season label and names a parallel that is not base", () => {
    assert.equal(
      cardSeoName({ ...nabers, year: 2023, yearLabel: "2023-24", parallel: "Silver" }),
      "2023-24 Panini Prizm Malik Nabers Silver PSA 10",
    );
  });

  it("puts the latest sold price in the description", () => {
    const meta = cardSeoMeta({
      name: cardSeoName(nabers),
      latestSale: { priceCents: 12500, soldAt: "2026-11-03" },
    });
    assert.equal(
      meta?.description,
      "2024 Panini Prizm Malik Nabers PSA 10. Last sold for $125.00 on Nov 3, 2026. See recent sold prices on Slabhold.",
    );
  });

  it("has no price when there is no sale", () => {
    const meta = cardSeoMeta({ name: cardSeoName(nabers), latestSale: null });
    assert.equal(meta?.description, "2024 Panini Prizm Malik Nabers PSA 10. See this card on Slabhold.");
    assert.equal(/\$/.test(meta?.description ?? ""), false);
  });

  it("gives nothing for a private card, even when a sale is passed", () => {
    assert.equal(cardSeoMeta({ name: null, latestSale: { priceCents: 12500, soldAt: "2026-11-03" } }), null);
    assert.equal(cardSeoMeta({ name: "", latestSale: null }), null);
  });

  it("keeps banned words out of the copy", () => {
    const meta = cardSeoMeta({
      name: cardSeoName(nabers),
      latestSale: { priceCents: 12500, soldAt: "2026-11-03" },
    });
    const text = `${meta?.title} ${meta?.description}`;
    assert.equal(/\b(best|free|ai|number one|flip|mail)\b/i.test(text), false);
  });
});
