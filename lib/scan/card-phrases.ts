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
    "boomers boosters bound bounty boxloader break breakers breaking breakout brilliance brokers building cabinet calligraphy campus canvas " +
    "catalysts celebration celestial center century challenge championship champs changing charge charged chasers chasing checklists chords city class " +
    "classic clearly cleats clutch coaches code coded collection color colors colossal command commemorative complete continuity count countdown coverage " +
    "crafted crests crown crystallized cut cutting debuts deco deep die distinguished dominance dominate dominator dominators double downtown drip duals " +
    "duos dust dynamic eclipse eggs electro elite emblems endeavors endorsements energy engines epic etched event excellence exclusive exclusives " +
    "expectations exposure express exquisite fabric fabrics facet famous fanfest fantasy far farewells fauna favorites feet fielding film finds finite fire " +
    "fireworks firsts flashback flashbacks flight focus fond formulas foundations frame framed franchise freshman frozen fuego full fusion future " +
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
    "theory threads through throwback thunder ticket tickets tier time timeless top touch touchdown tracker training trajectory treasured treasury " +
    "tribute trilaterals trios triple triumvirates two ultimate unbreakable unis valuable variant variants variation variations vertical veteran veterans " +
    "vibes vintage vision voltage volume watch whiz wicked winner winners winning wonders work works woven yard year years youth zero zone zoned"
  ).split(" "),
);

/** Insert names made only of words that are also somebody's name, or too plain to rule a line out alone: the whole line, never a part of it. */
export const CARD_PHRASES: ReadonlySet<string> = new Set(
  (
    "autumn ascension|golden records|jumbo jacket|jumbo socks|matt szczur art|autumn ascensions|bash burn|diamond mine|general manager|golden oldies|jackie robinson day|jumbo jersey|old glory|rise up|american pride|an international affair|arena artifacts|astral projections|banner seasons|bar down|bearing fruit mini|blank slate|" +
    "bleacher reachers|block by block|board members|bounce house|bulk order|calder candidates|canadian birds|canadian provinces|canton absolutes|" +
    "capital gains|chain reaction|chalk talk|chromatic cornerstones|clout nine|coast to coast|comic pennants|contact sheet|contemporary marks|" +
    "cover athletes|cranked up|crossed up|crystal ball|curious cases|dark horses|dark matter|defense mechanism|dem bums|diamond gallery|" +
    "diamond hands|diamond kings|dick perez|dressed to impress|dual draftees|ducks mini|dugout peeks|elegant etchings|elevation nation|enamel pins|" +
    "energetic explosions|exemplary stamps|exotic sports mini|family tree|fans at heart|farm to fame|favorite sons|ferocious felines mini|" +
    "field day|field generals|fifties throwbacks|five tool|flame throwers|focal point|fons et origo|fort knox|fourth dimension|gen next|" +
    "glass masters|goalie nightmares|hall monitors|hall worthy|hardwood masters|hash marks|hat tricks|havoc marks|heat check|high life|" +
    "highly anticipated|history makers|hobby masters|hof letters|hof marks|hog heaven|holiday suit|home field|home run kings|honor roll|" +
    "hoop dreams|hot sauce|iced breakaway|in tune|independence day|inquiring minds mini|international delights mini|jam masters|killer keepers|" +
    "laid out|last call|lasting legacies|lenticular monochrome|let him cook|let them cook|lettered up|light it up|light speed|little lions mini|" +
    "lock it up|lombardi trophy|longball masters|main attraction|making their mark|masterstrokes jade|melt mashers|metallic marks|meteoric rise|" +
    "mini metal|mini musical methods|molecular marks|mood ring|my house|mythological menaces mini|natural wonder|never compromise|new breed|" +
    "new classics|new grooves|new recruits|next day|next episode|next up|night terrors|nightmare fuel|no limit|on display epack|only in mini|" +
    "ooh la la|operation detonation|oracles sps|origin story|passing grade|past to present|path to glory|pay attention|pay dirt|peacemakers mini|" +
    "persistant marks|personalized postcards|phenom jersey|photogenic jersey|physical education|planetary pursuit|plasma power|positional promise|" +
    "postage required mini|poster factory|power alley|power house|power play|power plus|prismic power|private signings|prospective royalty|" +
    "radial marks|ramblin man|raw power|razzle dazzle|recommended viewing|ring masters|rip night|rise above|rise to stardom|rising infernos|" +
    "rock out|rocket arms|roundball royalty|sack attack|salute to service|say cheese|scoreless streak|second to none|self expression|" +
    "sharp shooters|shock awe|short prints|show tell|sideline towel|sights on september|sleek finishers|smooth operators|snake eyes|social studies|" +
    "sonic boom|spark plugs|spotless spans|stained glass|standing ovation|stare masters|starting points|static noise|statistically speaking|" +
    "stella nova|stick to it|still searching mini|storybook endings|sweet shades|sweet victory|swishful thinking|take it outside|" +
    "tape measure blasts|teachers pet|test drive|there it is|thermal threats|thrill rides|title waves|tracking systems|treasure chest|" +
    "trophy hunting|ultra violet|unannounced mini|validating marks|virtual reality|virtuosic vibrations|walk this way|warp speed|wax on|" +
    "we got next|welcome aboard|where nature ends|will to win|with authority|wrecking crew|young guns"
  ).split("|"),
);

/** The last word of a team no listed player is on today, of a college team, and of clubs abroad: "CLEVELAND INDIANS", "TROY TROJANS". */
export const OTHER_TEAM_WORDS: ReadonlySet<string> = new Set(
  (
    "aggies anteaters athens barcelona barons beaneaters bees billikens bisons bobcats bulldogs bullets cajuns camels catamounts chaparrals " +
    "chippewas clubbers colonels conquistadors cougars coyotes crimson crusaders dons expos exposs friars frogs gophers greyhounds herd hoyas " +
    "hurricane huskies illini indians istanbul kaunas kiev ljubljana lobos lumberjacks maroons mets metss miners minutemen monarchs moscow " +
    "mountaineers mules munich musketeers naps nordiques owls paladins patroits pilots piraeus queens ramblers redhawks redskins roma salukis " +
    "siena sonics spartans spiders superbas supersonics taipei terriers thrashers tide trailblazers trojans villeurbanne warhawks waves whalers " +
    "wildcats wjt yankee yankeess yanks zips"
  ).split(" "),
);

/** Teams and cities whose words are also names, whole: "REAL MADRID", "SAN DIEGO". */
export const OTHER_TEAMS: ReadonlySet<string> = new Set(
  (
    "alba berlin|as monaco|real madrid|brooklyn robins|california golden seals|oakland seals|homestead grays|nevada wolf pack|hofstra pride|" +
    "las vegas|los angeles|new orleans|new york|puerto rico|saint louis|san antonio|san diego|san francisco|san jose|santa clara|seton hall|" +
    "st johns|st louis|tampa bay"
  ).split("|"),
);

/** A sport or a league the checklist store has nothing for. */
const OTHER_SPORT = /\b(?:UFC|MMA|WWE|AEW|NASCAR|FIFA|UEFA|SOCCER)\b/;
/** What a logo or a product line has beside it: a maker, a year, or nothing. */
const BESIDE_A_MARK = /\b(?:PANINI|TOPPS|LEAF|DONRUSS|UPPER\s+DECK|FUTERA|PARKSIDE)\b|\b(?:19|20)\d{2}\b/;

/** Another sport's own mark: a fighter's weight class, "UFC" alone, "2022 PANINI - SELECT UFC". Never a word in a bio, whatever its case. */
export function otherSportLine(line: string): boolean {
  if (weightClassLine(line)) return true;
  const words = line.trim().split(/\s+/);
  return OTHER_SPORT.test(line) && (words.length === 1 || (words.length <= 7 && BESIDE_A_MARK.test(line)));
}

/** A heading a back prints over its bio or its table: "CAREER HIGHLIGHTS", "SEASON STATISTICS". Not an insert. */
export const BACK_HEADING = /^\W*(?:(?:career|season|pro|college|draft|rookie|nba|nfl|mlb|nhl|major|minor|league|personal|recent|\d{4}(?:-\d{2})?)\s+)*(?:highlights?|stat(?:istic)?s|records?|totals?|honou?rs|awards|achievements|milestones|notes|facts|bests?)\W*$/i;

/**
 * "FAVORITE PLAYER:", "BOYHOOD IDOL", "ROLE MODEL": the name on the back's next line is somebody he
 * looks up to. HOCKEY HEROES and ROLE MODELS are inserts, and the name under those is his.
 */
export const FAVORITE_LABEL =
  /(?:\bfavou?rite\s+(?:\w+\s+)?(?:player|athlete|actor|actress|singer|artist|musician|pitcher|hitter|coach)s?(?:\s+(?:growing\s+up|as\s+a\s+(?:kid|child)))?|\b(?:boyhood|childhood)\s+(?:idol|hero)(?:es|s)?|\brole\s+model|\b(?:idol|hero)\s+growing\s+up)\W*$/i;

/** A line of a bio or the small print that has a card word in it: "MVP AWARD", "COMPLETE CAREER RECORD", "MLB PLAYERS, INC.". */
export const BIO_LINE = /\b(?:awards?|records?|seasons?|careers?|championships?|numbers|players|inc|mvp|sluggers?|statistics|highlights?|totals|league|college)\b/i;

/** A fighter's weight class, alone on its line: "LIGHT HEAVYWEIGHT", "WOMEN'S BANTAMWEIGHT", "HEAVYWEIGHT CHAMPION". */
const WEIGHT_CLASS =
  /^\W*(?:women['’`]?s\s+)?(?:(?:light|super|junior)\s+)?(?:heavy|cruiser|middle|welter|light|feather|bantam|fly|straw|atom|catch)\s?weight(?:\s+(?:division|champion|title))?\W*$/i;

export function weightClassLine(line: string): boolean {
  return WEIGHT_CLASS.test(line);
}
