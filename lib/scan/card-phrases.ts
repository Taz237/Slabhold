/**
 * Words cards print in the names of inserts and subsets ("CUT SIGNATURES", "NIGHT MOVES", "COLOR
 * BLAST") that no player has in his name. Drawn from the section names in the checklist store
 * (lib/cards/data/checklists), less every word of a name in the player list or of a person's name on
 * a checklist. A line with one of them is never the player's name.
 */
export const CARD_PHRASE_WORDS: ReadonlySet<string> = new Set(
  (
    "access acetate achievement achievements action advantage alter ambition ancient anime anniversary apparel apparent apprentice archetypes artistic " +
    "ascensions attractions aurum autographed autos award away ballers bat bearers beginnings big blast blockbusters blocks bloods bomb booklet booklets " +
    "boomers boosters bound bounty box boxloader break breakers breaking breakout brilliance brokers building burn cabinet calligraphy campus canvas " +
    "catalysts celebration celestial center century challenge championship champs changing charge charged chasers chasing checklists chords city class " +
    "classic clearly cleats clutch coaches code coded collection color colors colossal command commemorative complete continuity count countdown coverage " +
    "crafted crests crown crystallized cut cutting debuts deco deep die distinguished dominance dominate dominator dominators double downtown drip duals " +
    "duos dust dynamic eclipse eggs electro elite emblems endeavors endorsements energy engines epic etched event excellence exclusive exclusives " +
    "expectations exposure express exquisite fabric fabrics facet famous fanfest fantasy far farewells fauna favorites feet fielding film finds finite fire " +
    "fireworks firsts flashback flashbacks flight focus fond formulas foundations frame framed franchise fresh freshman frozen fuego full fusion future " +
    "futures gala galaxy gameday gamers gaming gear gems generation genre get gilded giveaways global globe glossy glove gloves glow goal goalies grand " +
    "graphs gravity great greatness greats greetings gridiron ground guard hallowed heir here heroes hidden highlight highlights hit hole holograms " +
    "hologrfx hometown honors horizontal icons illuminated illustrious image immortal immortals impact impatchable impeccable impressionist impressions " +
    "inaugural ink inked inscriptions inserts inspired into jerseys jubilee jumbos kaboom knobs laka laundry lava leaders leather legacy legendary legends " +
    "lightning lights live loader loading locked logo logoman logos lumber machines magmatic majestic manga manufactured marquee marshalls marshals marvels " +
    "mascot masterpiece mastery material materials memorabilia memorable men might milestone minis mirror mitts mlb modern moments monumental motion moves " +
    "mvps mystery nameplate nameplates names nba net news nfl nhl nicknames nights nil nobility notable nouveau number numbers offs one opc opening opti " +
    "orbital orientation original originals origins outburst oversized packed pads pageantry paint pals parallels paramount parkhurst pass pastime patches " +
    "pen penmanship perfect performance performers phenoms phoenician photo pinnacle pipeline places planks plaques platinum play players playmakers " +
    "playoff plexi portrait portraits postseason potential premier presidential pressure prestigious prime print prizms pro production prolific promo pros " +
    "puck pucks pure quarterback radiance radiant rally recollection record redeemed redemption reel reflections relics remarkable rendition renditions " +
    "renewed report reprint retail retired retro retrospective rings rivalries rivals robbed rockstar rookies room roots routes rub school scoring scouting " +
    "scripted scripts seismic selection selections selective selects sensational sensations setters shadow shield shot shots showcase shutter signature " +
    "signatures significant signing silhouettes silky size skill sluggers snapshots sneak sneaker solar sophomore space special spectacle spectrum splendid " +
    "spotlight squad stage stamp standouts stat statement statistics status step stickers sticks stoppers strata stratospheric strike stripes strokes style " +
    "sub success sunday super superstar superstars supremacy supreme surge swagnificent swatch swatches synergy tags talent talents tales target tastic " +
    "theory threads through throwback thunder ticket tickets tier time timeless top touch touchdown tracker trading training trajectory treasured treasury " +
    "tribute trilaterals trios triple triumvirates two ultimate unbreakable unis valuable variant variants variation variations vertical veteran veterans " +
    "vibes vintage vision voltage volume watch whiz wicked winner winners winning wonders work works woven yard year years youth zero zone zoned"
  ).split(" "),
);

/** Insert names made only of words that are also somebody's name: the whole line, never a part of it. */
export const CARD_PHRASES: ReadonlySet<string> = new Set([
  "will to win", "jam masters", "ring masters", "power plus", "power play", "power alley", "power house", "home field", "home run kings",
  "young guns", "field day", "diamond gallery", "diamond hands", "diamond kings", "stella nova", "crystal ball", "hot sauce", "in tune", "rip night",
]);

/** The last word of a team no listed player is on today, and of college teams: "CLEVELAND INDIANS", "MONTREAL EXPOS". */
export const OTHER_TEAM_WORDS: ReadonlySet<string> = new Set(
  (
    "indians naps expos supersonics sonics redskins bullets whalers nordiques bobcats thrashers coyotes " +
    "tide illini frogs gophers hoyas herd hurricane friars miners wildcats colonels conquistadors"
  ).split(" "),
);

/** A fighter's weight class, alone on its line: "LIGHT HEAVYWEIGHT", "WOMEN'S BANTAMWEIGHT", "HEAVYWEIGHT CHAMPION". */
const WEIGHT_CLASS =
  /^\W*(?:women['’`]?s\s+)?(?:(?:light|super|junior)\s+)?(?:heavy|cruiser|middle|welter|light|feather|bantam|fly|straw|atom|catch)\s?weight(?:\s+(?:division|champion|title))?\W*$/i;

export function weightClassLine(line: string): boolean {
  return WEIGHT_CLASS.test(line);
}
