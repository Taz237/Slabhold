/**
 * Pack odds from Topps' own odds sheets, base cards only, one box type at a time. Test data only.
 *
 * Each version of a card falls in proportion to its print run, so odds x run is one number for a
 * whole box type. That checks a print run against the maker: a /150 listed as /199 breaks it.
 * Topps rounds the odds up to a whole pack.
 */
export type OddsTable = {
  sport: string;
  yearLabel: string;
  product: string;
  sheet: string;
  box: string;
  /** "1 in N packs", by our name for the version. */
  odds: Readonly<Record<string, number>>;
};

const FILES = "https://cdn.shopify.com/s/files/1/0662/9749/5709/files";
const CHROME_BK = { sport: "Basketball", yearLabel: "2024-25", product: "Topps Chrome", sheet: `${FILES}/2024_25_Topps_Chrome_Basketball_Odds.pdf` };
const CHROME_BB = { sport: "Baseball", yearLabel: "2026", product: "Topps Chrome", sheet: `${FILES}/2026_Topps_Chrome_Baseball_Odds.pdf` };
const HOOPS = { sport: "Basketball", yearLabel: "2026-27", product: "Hoops", sheet: `${FILES}/2026-27-Topps-Hoops-Basketball_Odds.pdf` };
const TOPPS_BK = { sport: "Basketball", yearLabel: "2025-26", product: "Topps", sheet: `${FILES}/2025_26_Topps_Basketball_Odds.pdf` };
const BOWMAN_BB = { sport: "Baseball", yearLabel: "2026", product: "Bowman", sheet: `${FILES}/2026_Bowman_Baseball_Odds.pdf` };

export const TOPPS_ODDS: readonly OddsTable[] = [
  {
    ...CHROME_BK,
    box: "Hobby",
    odds: {
      "Magenta Speckle": 14, "Purple Sonar": 17, "Purple Speckle": 18, "Aqua Refractor": 25, "Blue Refractor": 33, "Blue Sonar": 39,
      "Green Refractor": 49, "Blue Lava": 65, "Green Wave": 75, "Gold Refractor": 97, "Orange Refractor": 193, "Black Refractor": 482,
      "Red Refractor": 965, Superfractor: 4838,
    },
  },
  {
    ...CHROME_BK,
    box: "Breaker Delight",
    odds: { "Purple Geometric": 1, "Green Geometric": 2, "Gold Geometric": 3, "Orange Geometric": 5, "White Geometric": 11, "Red Geometric": 22, "Black Geometric": 54 },
  },
  {
    ...CHROME_BB,
    box: "Hobby",
    odds: {
      "Pink Refractor": 69, "Aqua Refractor": 86, "Blue Refractor": 114, "Green Refractor": 173, "Topps 75th Anniversary": 228, "Purple Refractor": 228,
      "Gold Refractor": 341, "White Refractor": 569, "Orange Refractor": 683, "Black Refractor": 1705, "Red Refractor": 3416, Superfractor: 16958,
    },
  },
  {
    ...CHROME_BB,
    box: "Jumbo",
    odds: {
      "Blue Wave Refractor": 19, "Green Wave Refractor": 28, "Purple Wave Refractor": 37, "Gold Wave Refractor": 56, "Orange Wave Refractor": 111,
      "Black Wave Refractor": 277, "Red Wave Refractor": 552,
    },
  },
  {
    ...CHROME_BB,
    box: "Value",
    odds: {
      "Aqua RayWave Refractor": 143, "Blue RayWave Refractor": 190, "Green RayWave Refractor": 288, "Purple RayWave Refractor": 379,
      "Gold RayWave Refractor": 569, "Orange RayWave Refractor": 1137, "Black RayWave Refractor": 2843,
    },
  },
  {
    ...CHROME_BB,
    box: "Mega",
    odds: { "Aqua X-Fractor": 45, "Blue X-Fractor": 59, "Green X-Fractor": 89, "Purple X-Fractor": 117, "Gold X-Fractor": 176, "Orange X-Fractor": 351, "Black X-Fractor": 875 },
  },
  {
    ...CHROME_BB,
    box: "Breaker Delight",
    odds: {
      "Green Geometric Refractor": 2, "Purple Geometric Refractor": 2, "Gold Geometric Refractor": 3, "Orange Geometric Refractor": 5,
      "Black Geometric Refractor": 13, "Red Geometric Refractor": 25, "Tie-Dye Geometric Refractor": 62,
    },
  },
  {
    ...HOOPS,
    box: "Hobby",
    odds: {
      "Pixel Burst Yellow": 42, "Pixel Burst Green and Blue": 46, "Pixel Burst Gold and Green": 58, "Pixel Burst Blue": 77, "Pixel Burst Purple": 116,
      "Pixel Burst Green": 153, "Pixel Burst Gold": 230, "Pixel Burst Orange": 459, "Pixel Burst Black": 1148, "Pixel Burst Red": 2300, "Pixel Burst Platinum": 11077,
    },
  },
  {
    ...HOOPS,
    box: "Value",
    odds: {
      "Light Burst Magenta": 158, "Light Burst Teal": 185, "Light Burst Blue and Yellow": 201, "Light Burst Red and Orange": 221, "Light Burst Purple and Blue": 278,
      "Light Burst Blue": 369, "Light Burst Purple": 558, "Light Burst Green": 737, "Light Burst Gold": 1106, "Light Burst Orange": 2212, "Light Burst Black": 5529,
      "Light Burst Red": 11079, "Light Burst Platinum": 53351,
    },
  },
  {
    ...TOPPS_BK,
    box: "Hobby",
    odds: {
      "Purple Rainbow": 69, "Blue Rainbow": 114, "Green Rainbow": 173, Black: 251, "Gold Rainbow": 341, "Orange Rainbow": 682, "Black Rainbow": 1705,
      "Red Rainbow": 3410, FoilFractor: 17098,
    },
  },
  {
    ...TOPPS_BK,
    box: "Value",
    odds: {
      "Purple Holo Foil": 396, "Blue Holo Foil": 659, "Green Holo Foil": 999, "Gold Holo Foil": 1977, "Orange Holo Foil": 3953, "Black Holo Foil": 9881,
      "Red Holo Foil": 19762, "Platinum Holo Foil": 99330,
    },
  },
  {
    ...TOPPS_BK,
    box: "Value, Season Tip Off",
    odds: { "Season Tip Off Green Foil": 264, "Season Tip Off Gold Foil": 522, "Season Tip Off Orange Foil": 1044, "Season Tip Off Red Foil": 5218, "Season Tip Off Black Foil": 26122 },
  },
  { ...TOPPS_BK, box: "Hanger", odds: { "Gold Diamante": 57, "Orange Diamante": 114, "Black Diamante": 283, "Red Diamante": 565 } },
  // Bowman sorts its versions by which boxes hold them, so each group of boxes is its own table.
  {
    ...BOWMAN_BB,
    box: "Hobby, base paper",
    odds: {
      "Sky Blue Border": 268, "Neon Green Border": 335, "Fuchsia Border": 449, "Purple Border": 536, "Purple Pattern Border": 536, "Pink Border": 766,
      "Blue Border": 894, "Blue Pattern Border": 894, "Yellow Border": 1787, "Yellow Pattern Border": 1787, "Gold Border": 2680, "Gold Pattern Border": 2680,
      "Red Border": 26762, "Platinum Border": 136956,
    },
  },
  {
    ...BOWMAN_BB,
    box: "Hobby, paper prospects and chrome prospects",
    odds: {
      "Sky Blue Border": 178, "Neon Green Border": 223, "Fuchsia Border": 298, "Purple Border": 357, "Purple Pattern Border": 360, "Pink Border": 511,
      "Blue Border": 596, "Blue Pattern Border": 596, "Yellow Border": 1192, "Yellow Pattern Border": 1192, "Gold Border": 1789, "Gold Pattern Border": 1789,
      "Red Border": 18049, "Platinum Border": 91304,
      Refractor: 178, Lava: 223, Speckle: 298, "Purple Refractor": 357, "Purple Raywave": 357, "Fuchsia Refractor": 449, "Reptilian Fuchsia Refractor": 449,
      "Blue Refractor": 596, "Blue Shimmer": 596, "Reptilian Blue Refractor": 596, "Steel Metal": 894, "Green Grass Refractor": 903, "Yellow Refractor": 1192,
      "Gold Refractor": 1789, "Gold Shimmer": 1789, "Reptilian Gold Refractor": 1789, "Bowman Logofractor": 2553, "Rose Gold Refractor": 5970,
      "Rose Gold X-Fractor": 5970, "Black Refractor": 8973, "Black X-Fractor": 8973, "Red Refractor": 18049, "Red Lava": 18049, "Reptilian Red Refractor": 18049,
    },
  },
  {
    ...BOWMAN_BB,
    box: "Hobby only, paper prospects and chrome prospects",
    odds: {
      "Orange Border": 643, "Orange Pattern Border": 643, "Black Border": 1607, "Black Pattern Border": 1607,
      "Wave Refractor": 46, "Blue Raywave": 108, "Orange Refractor": 643, "Orange Shimmer": 643, "Reptilian Orange Refractor": 643,
    },
  },
  {
    ...BOWMAN_BB,
    box: "Jumbo, the versions Value boxes don't have",
    odds: { "Fuchsia Wave Refractor": 49, "Aqua X-Fractor": 78, "Aqua Shimmer": 78, "Yellow Wave Refractor": 130 },
  },
  {
    ...BOWMAN_BB,
    box: "Breaker Delight, the versions Value boxes don't have",
    odds: { "Fuchsia Wave Refractor": 138, "Aqua X-Fractor": 219, "Aqua Shimmer": 219, "Yellow Wave Refractor": 368, "Yellow X-Fractor": 368 },
  },
  {
    ...BOWMAN_BB,
    box: "Breaker Delight, Geometrics",
    odds: {
      "Purple Geometric": 1, "Blue Geometric": 2, "Aqua Geometric": 2, "Green Geometric": 3, "Gold Geometric": 5, "Orange Geometric": 9, "Black Geometric": 22,
      "Red Geometric": 44,
    },
  },
  {
    ...BOWMAN_BB,
    box: "Value only, paper prospects and chrome prospects",
    odds: {
      "Green Border": 447, "Green Pattern Border": 447, "Green Refractor": 447, "Green Shimmer": 447, "Reptilian Green Refractor": 447, Firefractor: 14792,
    },
  },
];
