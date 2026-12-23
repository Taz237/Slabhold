import type { SoldCompCard } from "./types";

/**
 * The price test: cards people really have on Slabhold, each with sold titles the way sellers write
 * them. `yes` are sales of exactly this card. `no` are the look-alikes: another parallel, grade, year
 * or player, a lot, a reprint. The titles here are written by hand, not copied from listings; `real`
 * marks a case whose titles and prices came from saved sales and were checked by a person.
 */
export type PriceCase = {
  name: string;
  card: Omit<SoldCompCard, "id">;
  yes: [title: string, price: number][];
  no: [title: string, price: number][];
  /** Look-alikes only our checklist can tell apart: another insert at the same card number. Checked in the run the app makes. */
  noByList?: [title: string, price: number][];
  real?: true;
};

const raw = { conditionType: "raw", grade: "Raw" } as const;
const slab = (grade: string) => ({ conditionType: "graded", grade }) as const;

export const PRICE_CASES: PriceCase[] = [
  {
    name: "Wembanyama Prizm Pink Ice PSA 10",
    card: { playerName: "Victor Wembanyama", year: 2023, yearLabel: "2023-24", setBrand: "Panini Prizm", cardNumber: "136", parallel: "Pink Ice", sport: "Basketball", ...slab("PSA 10") },
    yes: [["2023-24 Panini Prizm Victor Wembanyama Pink Ice Rookie #136 PSA 10", 1200], ["Victor Wembanyama 2023 Prizm Pink Ice Prizm RC PSA 10 GEM MINT #136", 1150], ["2023-24 Prizm #136 Victor Wembanyama RC Pink Ice PSA GEM MT 10 Spurs", 1250]],
    no: [["2023-24 Panini Prizm Victor Wembanyama Pink Ice #136 PSA 9", 420], ["2023-24 Panini Prizm Victor Wembanyama Silver #136 PSA 10", 900], ["2023-24 Panini Prizm Victor Wembanyama Pink Ice Rookie #136 Raw", 210], ["2023-24 Panini Prizm Victor Wembanyama Red Ice #136 PSA 10", 700], ["2023-24 Panini Prizm Victor Wembanyama Base #136 PSA 10", 250]],
  },
  {
    name: "Wembanyama Select Tectonic PSA 10",
    card: { playerName: "Victor Wembanyama", year: 2023, yearLabel: "2023-24", setBrand: "Panini Select", cardNumber: "7", parallel: "Tectonic", sport: "Basketball", ...slab("PSA 10") },
    yes: [["2023-24 Panini Select Victor Wembanyama Tectonic #7 PSA 10 RC", 370], ["2023 Select Victor Wembanyama Tectonic Rookie #7 PSA 10 Spurs", 360]],
    no: [["2023-24 Panini Select Victor Wembanyama Tectonic #7 BGS 9.5", 210], ["2023-24 Panini Select Victor Wembanyama #7 PSA 10 Concourse", 120], ["2023-24 Panini Prizm Victor Wembanyama Tectonic #7 PSA 10", 150]],
  },
  {
    name: "Nabers Absolute Kaboom raw",
    card: { playerName: "Malik Nabers", year: 2024, yearLabel: "2024", setBrand: "Panini Absolute", cardNumber: "K-MNA", parallel: "Kaboom", sport: "Football", ...raw },
    yes: [["2024 Panini Absolute Malik Nabers Kaboom #K-MNA Giants RC", 500], ["Malik Nabers 2024 Absolute Kaboom! SSP Case Hit K-MNA", 480]],
    no: [["2024 Panini Absolute Malik Nabers Kaboom #K-MNA PSA 10", 1400], ["2024 Panini Absolute Malik Nabers Kaboom Green #K-MNA", 2200], ["2024 Panini Absolute Malik Nabers Rookie #101", 3], ["Malik Nabers Kaboom custom card reprint K-MNA 2024 Absolute", 6]],
  },
  {
    name: "Nacua Optic Stars PSA 10",
    card: { playerName: "Puka Nacua", year: 2023, yearLabel: "2023", setBrand: "Donruss Optic", cardNumber: "238", parallel: "Stars", sport: "Football", ...slab("PSA 10") },
    yes: [["2023 Donruss Optic Puka Nacua Stars #238 PSA 10 RC", 105], ["Puka Nacua 2023 Optic Rated Rookie Stars #238 PSA 10", 98]],
    no: [["2023 Donruss Optic Puka Nacua Purple Stars #238 PSA 10", 220], ["2023 Donruss Optic Puka Nacua Holo #238 PSA 10", 90], ["2023 Donruss Optic Puka Nacua Stars #238 PSA 9", 40], ["2023 Donruss Optic Puka Nacua Rated Rookie #238 PSA 10", 45]],
  },
  {
    name: "Philon Topps Gold Sandglitter raw",
    card: { playerName: "Labaron Philon Jr.", year: 2026, yearLabel: "2026-27", setBrand: "Topps", cardNumber: "277", parallel: "Gold Sandglitter", serialRun: 50, sport: "Basketball", ...raw },
    yes: [["2026-27 Topps Labaron Philon Jr. #277 Gold Sandglitter 12/50 RC", 60], ["2026 Topps Labaron Philon Gold Sand Glitter /50 #277", 65]],
    no: [["2026-27 Topps Labaron Philon Jr. #277 Black Sandglitter /10", 160], ["2026-27 Topps Labaron Philon Jr. #277 Gold Rainbow Foil /50", 40], ["2026-27 Topps Labaron Philon Jr. #277 RC", 2], ["2026-27 Topps Chrome Labaron Philon Jr. #277 Gold /50", 90], ["2026-27 Topps Labaron Philon Jr. Gold Sandglitter 3/50 PSA 10 #277", 300]],
  },
  {
    name: "Philon Topps base raw",
    card: { playerName: "Labaron Philon Jr.", year: 2026, yearLabel: "2026-27", setBrand: "Topps", cardNumber: "277", parallel: "Base", sport: "Basketball", ...raw },
    yes: [["2026-27 Topps Labaron Philon Jr. RC #277 76ers", 1.5], ["2026-27 Topps Basketball #277 Labaron Philon Jr. Rookie", 1.25], ["Labaron Philon Jr. 2026-27 Topps Rookie Card #277", 2]],
    no: [["2026-27 Topps Labaron Philon Jr. #277 Green Rainbow", 6], ["2026-27 Topps Labaron Philon Jr. #277 Black /10", 45], ["Lot of 5 2026-27 Topps Labaron Philon Jr. #277 RC", 7], ["2026-27 Topps Labaron Philon Jr. #277 PSA 10", 30], ["2026-27 Topps You Pick Labaron Philon Jr. #277", 1]],
  },
  {
    name: "Dart Prizm Silver PSA 10",
    card: { playerName: "Jaxson Dart", year: 2025, yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "332", parallel: "Silver", sport: "Football", ...slab("PSA 10") },
    yes: [["2025 Panini Prizm Jaxson Dart Silver Prizm #332 PSA 10 RC", 210], ["2025 Prizm Football Jaxson Dart Silver #332 PSA 10 Giants", 195], ["Jaxson Dart 2025 Panini Prizm Silver RC PSA 10 GEM MT #332", 205]],
    no: [["2025 Panini Prizm Jaxson Dart #332 PSA 10 RC", 60], ["2025 Panini Prizm Jaxson Dart Silver #332 PSA 9", 70], ["2025 Panini Prizm Jaxson Dart Silver Wave #332 PSA 10", 240], ["2025 Panini Prizm Draft Picks Jaxson Dart Silver #332 PSA 10", 80]],
  },
  {
    name: "Dart Prizm base raw",
    card: { playerName: "Jaxson Dart", year: 2025, yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "332", parallel: "Base", sport: "Football", ...raw },
    yes: [["2025 Panini Prizm Jaxson Dart RC #332", 9], ["2025 Prizm Football #332 Jaxson Dart Rookie Giants", 8], ["Jaxson Dart 2025 Panini Prizm Base Rookie #332", 10]],
    no: [["2025 Panini Prizm Jaxson Dart Silver #332", 45], ["2025 Panini Prizm Jaxson Dart Pink Ice #332", 30], ["2025 Panini Prizm Jaxson Dart Auto #332", 300], ["2025 Panini Prizm Jaxson Dart #332 SGC 10", 40]],
  },
  {
    name: "Young Prizm base PSA 9",
    card: { playerName: "Bryce Young", year: 2023, yearLabel: "2023", setBrand: "Panini Prizm", cardNumber: "301", parallel: "Base", sport: "Football", ...slab("PSA 9") },
    yes: [["2023 Panini Prizm Bryce Young #301 RC PSA 9 MINT", 22], ["2023 Prizm Bryce Young Rookie #301 PSA 9 Panthers", 20]],
    no: [["2023 Panini Prizm Bryce Young #301 RC PSA 10", 60], ["2023 Panini Prizm Bryce Young Silver #301 PSA 9", 55], ["2023 Panini Prizm CJ Stroud #301 PSA 9", 45]],
  },
  {
    name: "Painter Bowman Draft Sky Blue SGC 10",
    card: { playerName: "Andrew Painter", year: 2021, yearLabel: "2021", setBrand: "Bowman Draft", cardNumber: "BD-10", parallel: "Sky Blue", serialRun: 499, sport: "Baseball", ...slab("SGC 10") },
    yes: [["2021 Bowman Draft Andrew Painter Sky Blue /499 #BD-10 SGC 10", 60], ["Andrew Painter 2021 Bowman Draft 1st Sky Blue 220/499 BD-10 SGC 10", 55]],
    no: [["2021 Bowman Draft Andrew Painter Sky Blue /499 #BD-10 PSA 10", 95], ["2021 Bowman Draft Chrome Andrew Painter Sky Blue Refractor #BDC-10 SGC 10", 120], ["2021 Bowman Draft Andrew Painter Sky Blue /499 #BD-10", 15], ["2021 Bowman Draft Andrew Painter 1st #BD-10 SGC 10", 25]],
  },
  {
    name: "Harden Panini rookie PSA 10",
    card: { playerName: "James Harden", year: 2009, yearLabel: "2009-10", setBrand: "Panini", cardNumber: "303", parallel: "Base", sport: "Basketball", ...slab("PSA 10") },
    yes: [["2009-10 Panini James Harden Rookie RC #303 PSA 10", 240], ["2009 Panini #303 James Harden RC PSA 10 GEM MINT Thunder", 230]],
    no: [["2009-10 Panini Prestige James Harden #303 PSA 10", 150], ["2009-10 Panini James Harden Rookie #303 PSA 9", 60], ["2009-10 Panini Threads James Harden #303 PSA 10", 180], ["2010-11 Panini James Harden #303 PSA 10", 40]],
  },
  {
    name: "Jordan Fleer rookie PSA 8",
    card: { playerName: "Michael Jordan", year: 1986, yearLabel: "1986-87", setBrand: "Fleer", cardNumber: "57", parallel: "Base", sport: "Basketball", ...slab("PSA 8") },
    yes: [["1986-87 Fleer Michael Jordan RC #57 PSA 8", 6200], ["1986 Fleer Basketball #57 Michael Jordan Rookie PSA 8 NM-MT", 6000], ["1986 Fleer Michael Jordan #57 PSA 8 HOF", 6400]],
    no: [["1986 Fleer Michael Jordan #57 PSA 9", 21000], ["1986 Fleer Sticker Michael Jordan #8 PSA 8", 900], ["1996-97 Fleer Decade of Excellence Michael Jordan #4 PSA 8", 120], ["1986 Fleer Michael Jordan #57 Reprint RC", 8]],
  },
  {
    name: "Jordan SkyBox PSA 6",
    card: { playerName: "Michael Jordan", year: 1990, yearLabel: "1990", setBrand: "Skybox", cardNumber: "41", parallel: "Base", sport: "Basketball", ...slab("PSA 6") },
    yes: [["1990 Skybox Michael Jordan #41 PSA 6 EX-MT", 18], ["1990-91 SkyBox Michael Jordan #41 PSA 6 Bulls", 16]],
    no: [["1990 Skybox Michael Jordan #41 PSA 10", 260], ["1990 Skybox Michael Jordan #41", 4], ["1991 Skybox Michael Jordan #41 PSA 6", 15], ["1990 Hoops Michael Jordan #41 PSA 6", 12]],
  },
  {
    name: "Strawberry Topps base PSA 8",
    card: { playerName: "Darryl Strawberry", year: 1987, yearLabel: "1987", setBrand: "Topps", cardNumber: "460", parallel: "Base", sport: "Baseball", ...slab("PSA 8") },
    yes: [["1987 Topps Darryl Strawberry #460 PSA 8 Mets", 14], ["1987 Topps #460 Darryl Strawberry PSA 8 NM-MT", 12]],
    no: [["1987 Topps Tiffany Darryl Strawberry #460 PSA 8", 45], ["1987 O-Pee-Chee Darryl Strawberry #460 PSA 8", 20], ["1987 Topps Darryl Strawberry #460 PSA 10", 90], ["1987 Topps Glossy Darryl Strawberry #460 PSA 8", 18]],
  },
  {
    name: "Burress Topps Chrome PSA 9",
    card: { playerName: "Plaxico Burress", year: 2008, yearLabel: "2008", setBrand: "Topps Chrome", cardNumber: "TC61", parallel: "Base", sport: "Football", ...slab("PSA 9") },
    yes: [["2008 Topps Chrome Plaxico Burress #TC61 PSA 9", 15]],
    no: [["2008 Topps Chrome Plaxico Burress Refractor #TC61 PSA 9", 40], ["2008 Topps Chrome Plaxico Burress #TC61 PSA 10", 60]],
  },
  {
    name: "Robinson Prizm Red Shimmer PSA 10",
    card: { playerName: "Bijan Robinson", year: 2025, yearLabel: "2025", setBrand: "Panini Prizm", cardNumber: "96", parallel: "Red Shimmer", serialRun: 49, sport: "Football", ...slab("PSA 10") },
    yes: [["2025 Panini Prizm Bijan Robinson Red Shimmer /49 #96 PSA 10", 180], ["Bijan Robinson 2025 Prizm Red Shimmer 11/49 PSA 10 #96 Falcons", 170]],
    no: [["2025 Panini Prizm Bijan Robinson Red #96 PSA 10", 35], ["2025 Panini Prizm Bijan Robinson Blue Shimmer /25 #96 PSA 10", 260], ["2025 Panini Prizm Bijan Robinson Red Shimmer /49 #96", 60], ["2025 Panini Prizm Bijan Robinson Red Ice #96 PSA 10", 40]],
  },
  {
    name: "Witt Prizm Color Blast raw",
    card: { playerName: "Bobby Witt Jr.", year: 2026, yearLabel: "2026", setBrand: "Panini Prizm", cardNumber: "7", parallel: "Color Blast", sport: "Baseball", ...raw },
    yes: [["2026 Panini Prizm Bobby Witt Jr. Color Blast #7 SSP Royals", 320], ["Bobby Witt Jr 2026 Prizm Baseball Color Blast Case Hit #7", 300]],
    no: [["2026 Panini Prizm Bobby Witt Jr. #7", 2], ["2026 Panini Prizm Bobby Witt Jr. Color Blast #7 PSA 10", 900], ["2025 Panini Prizm Bobby Witt Jr. Color Blast #7", 280], ["2026 Panini Prizm Bobby Witt Color Blast White #7", 700]],
  },
  {
    name: "McGonigle Topps Update Gold raw",
    card: { playerName: "Kevin McGonigle", year: 2026, yearLabel: "2026", setBrand: "Topps Update", cardNumber: "US140", parallel: "Gold", sport: "Baseball", ...raw },
    yes: [["2026 Topps Update Kevin McGonigle Gold /2026 #US140 RC", 25], ["2026 Topps Update Kevin McGonigle RC Gold Border #US140 Tigers", 24]],
    no: [["2026 Topps Update Kevin McGonigle #US140 RC", 3], ["2026 Topps Update Kevin McGonigle Gold Foil #US140", 9], ["2026 Topps Chrome Update Kevin McGonigle Gold Refractor /50 #US140", 200], ["2026 Topps Update Kevin McGonigle Rainbow Foil #US140", 6]],
  },
  {
    name: "Gilgeous-Alexander Bowman Yellow X-Fractor raw",
    card: { playerName: "Shai Gilgeous-Alexander", year: 2025, yearLabel: "2025-26", setBrand: "Bowman", cardNumber: "BCV-106", parallel: "Yellow X Fractor", serialRun: 75, sport: "Basketball", ...raw },
    yes: [["2025-26 Bowman Chrome Shai Gilgeous-Alexander Yellow X-Fractor /75 #BCV-106", 50], ["2025-26 Bowman Shai Gilgeous-Alexander Yellow Xfractor 16/75 BCV-106", 48]],
    no: [["2025-26 Bowman Shai Gilgeous-Alexander Yellow Refractor /75 #BCV-106", 40], ["2025-26 Bowman Shai Gilgeous-Alexander X-Fractor #BCV-106", 12], ["2025-26 Bowman Shai Gilgeous-Alexander Gold X-Fractor /50 #BCV-106", 80]],
  },
  {
    name: "Nabers Bowman base raw",
    card: { playerName: "Malik Nabers", year: 2026, yearLabel: "2026", setBrand: "Bowman", cardNumber: "12", parallel: "Base", sport: "Football", ...raw },
    yes: [["2026 Bowman Football Malik Nabers #12 Giants", 1.5], ["Malik Nabers 2026 Bowman #12", 1.25]],
    no: [["2026 Bowman Chrome Malik Nabers Refractor #12", 6], ["2026 Bowman Football Malik Nabers Purple #12", 5], ["2026 Bowman University Malik Nabers #12", 2], ["2026 Bowman Malik Nabers Auto #12", 90]],
  },
  {
    name: "Love Select PSA 10",
    card: { playerName: "Jordan Love", year: 2020, yearLabel: "2020", setBrand: "Panini Select", cardNumber: "46", parallel: "Base", sport: "Football", ...slab("PSA 10") },
    yes: [["2020 Panini Select Jordan Love Concourse RC #46 PSA 10", 60], ["2020 Select Jordan Love Rookie #46 PSA 10 Packers", 58]],
    no: [["2020 Panini Select Jordan Love Silver Prizm #46 PSA 10", 150], ["2020 Panini Select Jordan Love Tie-Dye /25 #46 PSA 10", 600], ["2020 Panini Select Jordan Love Concourse #46 PSA 9", 25], ["2020 Panini Select Justin Herbert #46 PSA 10", 80]],
  },
  {
    name: "Simmons Contenders PSA 9",
    card: { playerName: "Ben Simmons", year: 2018, yearLabel: "2018-19", setBrand: "Panini Contenders", cardNumber: "20", parallel: "Base", sport: "Basketball", ...slab("PSA 9") },
    yes: [["2018-19 Panini Contenders Ben Simmons #20 PSA 9 76ers", 12]],
    no: [["2018-19 Panini Contenders Optic Ben Simmons #20 PSA 9", 20], ["2018-19 Panini Contenders Basketball Draft Pick Ben Simmons #20 PSA 9", 11], ["2018-19 Panini Contenders Draft Picks Ben Simmons #20 PSA 9", 10], ["2017-18 Panini Contenders Ben Simmons #20 PSA 9", 15], ["2018-19 Panini Contenders Ben Simmons Playoff Ticket /249 #20 PSA 9", 30]],
  },
  {
    name: "Neto Prizm auto raw",
    card: { playerName: "Zach Neto", year: 2024, yearLabel: "2024", setBrand: "Panini Prizm", cardNumber: "RA-ZN", parallel: "Red", isAuto: true, sport: "Baseball", ...raw },
    yes: [["2024 Panini Prizm Zach Neto Red Auto #RA-ZN Angels RC", 40], ["Zach Neto 2024 Prizm Rookie Autograph Red Prizm RA-ZN", 38]],
    no: [["2024 Panini Prizm Zach Neto Auto #RA-ZN", 20], ["2024 Panini Prizm Zach Neto Red #RA-ZN", 5], ["2024 Panini Prizm Zach Neto Blue Auto #RA-ZN", 45], ["2024 Panini Prizm Zach Neto Red Auto #RA-ZN PSA 10", 110]],
  },
  {
    name: "Harper Topps auto /99 raw",
    card: { playerName: "Dylan Harper", year: 2026, yearLabel: "2026-27", setBrand: "Topps", cardNumber: "ADADHA", parallel: "Base", serialRun: 99, isAuto: true, sport: "Basketball", ...raw },
    yes: [["2026-27 Topps Dylan Harper Auto /99 #ADADHA Spurs", 240], ["2026-27 Topps Dylan Harper Autograph 45/99 ADADHA", 225]],
    no: [["2026-27 Topps Dylan Harper Auto Gold /50 #ADADHA", 380], ["2026-27 Topps Dylan Harper #ADADHA", 5], ["2026-27 Topps Dylan Harper Auto /25 #ADADHA", 500], ["2026-27 Topps Ron Harper Jr. Auto /99 #ADADHA", 20]],
  },
  {
    name: "Westbrook Ignite Green Holo relic auto raw",
    card: { playerName: "Brian Westbrook", year: 2024, yearLabel: "2024", setBrand: "Topps Ignite", cardNumber: "RIRPA-BW", parallel: "Green Holo", serialRun: 20, isAuto: true, isRelic: true, sport: "Football", ...raw },
    yes: [["2024 Topps Ignite Brian Westbrook Patch Auto Green Holo 5/20 #RIRPA-BW Eagles", 70]],
    no: [["2024 Topps Ignite Brian Westbrook Patch Auto #RIRPA-BW", 35], ["2024 Topps Ignite Brian Westbrook Patch Auto Gold Holo /10 #RIRPA-BW", 110], ["2024 Topps Ignite Brian Westbrook Green Holo /20 #RIRPA-BW", 15]],
  },
  {
    name: "Flagg Topps Chrome base raw",
    card: { playerName: "Cooper Flagg", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "201", parallel: "Base", sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome Cooper Flagg RC #201 Mavericks", 40], ["Cooper Flagg 2025 Topps Chrome Basketball Rookie #201", 38], ["2025-26 Topps Chrome #201 Cooper Flagg Base Rookie Card", 42]],
    no: [["2025-26 Topps Cooper Flagg RC #201", 12], ["2025-26 Topps Chrome Cooper Flagg Refractor #201", 110], ["2025-26 Topps Chrome Sapphire Cooper Flagg #201", 200], ["2025-26 Topps Cosmic Chrome Cooper Flagg #201", 70], ["2025-26 Topps Chrome Cooper Flagg #201 PSA 10", 180]],
  },
  {
    name: "Judge Topps base PSA 10",
    card: { playerName: "Aaron Judge", year: 2017, yearLabel: "2017", setBrand: "Topps", cardNumber: "287", parallel: "Base", sport: "Baseball", ...slab("PSA 10") },
    yes: [["2017 Topps Aaron Judge RC #287 PSA 10 Yankees", 90], ["2017 Topps Series 1 #287 Aaron Judge Rookie PSA 10", 95]],
    no: [["2017 Topps Aaron Judge Rainbow Foil #287 PSA 10", 260], ["2017 Topps Aaron Judge Gold /2017 #287 PSA 10", 400], ["2017 Topps Opening Day Aaron Judge #287 PSA 10", 60], ["2017 Topps Aaron Judge #287 PSA 9", 40], ["2017 Topps Chrome Aaron Judge #287 PSA 10", 300], ["2017 Topps Heritage Aaron Judge #287 PSA 10", 120]],
  },
  {
    name: "Judge Topps Gold raw",
    card: { playerName: "Aaron Judge", year: 2017, yearLabel: "2017", setBrand: "Topps", cardNumber: "287", parallel: "Gold", sport: "Baseball", ...raw },
    yes: [["2017 Topps Aaron Judge Gold /2017 #287 RC", 120], ["2017 Topps Aaron Judge Rookie Gold 0451/2017 #287", 130]],
    no: [["2017 Topps Aaron Judge RC #287", 25], ["2017 Topps Aaron Judge Gold /50 #287", 900], ["2017 Topps Chrome Aaron Judge Gold Refractor /50 #287", 1500], ["2017 Topps Aaron Judge Vintage Stock /99 #287", 500]],
  },
  {
    name: "Curry Prizm Silver BGS 9.5",
    card: { playerName: "Stephen Curry", year: 2012, yearLabel: "2012-13", setBrand: "Panini Prizm", cardNumber: "70", parallel: "Silver", sport: "Basketball", ...slab("BGS 9.5") },
    yes: [["2012-13 Panini Prizm Stephen Curry Silver Prizm #70 BGS 9.5", 700]],
    no: [["2012-13 Panini Prizm Stephen Curry Silver Prizm #70 BGS 9", 400], ["2012-13 Panini Prizm Stephen Curry #70 BGS 9.5", 90], ["2012-13 Panini Prizm Stephen Curry Silver Prizm #70 PSA 9", 500], ["2013-14 Panini Prizm Stephen Curry Silver #70 BGS 9.5", 200]],
  },
  {
    name: "Mahomes Donruss rated rookie raw",
    card: { playerName: "Patrick Mahomes II", year: 2017, yearLabel: "2017", setBrand: "Panini Donruss", cardNumber: "327", parallel: "Base", sport: "Football", ...raw },
    yes: [["2017 Donruss Patrick Mahomes II Rated Rookie #327 Chiefs", 220], ["2017 Panini Donruss Football Patrick Mahomes RC #327", 230]],
    no: [["2017 Donruss Optic Patrick Mahomes II Rated Rookie #327", 700], ["2017 Donruss Patrick Mahomes Press Proof Silver /100 #327", 900], ["2017 Donruss Patrick Mahomes Rated Rookie #327 PSA 10", 900], ["2017 Donruss Elite Patrick Mahomes #327", 60]],
  },
  {
    name: "Griffey Upper Deck PSA 9",
    card: { playerName: "Ken Griffey Jr.", year: 1989, yearLabel: "1989", setBrand: "Upper Deck", cardNumber: "1", parallel: "Base", sport: "Baseball", ...slab("PSA 9") },
    yes: [["1989 Upper Deck Ken Griffey Jr. RC #1 PSA 9 MINT", 170], ["1989 Upper Deck Ken Griffey Jr Rookie #1 PSA 9 Mariners", 165], ["1989 Upper Deck Star Rookie Ken Griffey #1 PSA 9", 175]],
    no: [["1989 Upper Deck Ken Griffey Jr. RC #1 PSA 10", 2500], ["1989 Fleer Ken Griffey Jr. #1 PSA 9", 30], ["1989 Upper Deck Ken Griffey Jr. #1 PSA 9 (OC)", 90], ["1989 Upper Deck Ken Griffey Jr. #1 PSA 9 Lot of 2", 330]],
  },
  {
    name: "Edgecombe Finest Arrivals Orange /25 raw",
    card: { playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Topps Finest", cardNumber: "A-3", parallel: "Orange", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Finest VJ Edgecombe Arrivals Orange Refractor /25 #A-3", 180], ["VJ Edgecombe 2025-26 Topps Finest Arrivals Orange 07/25 A-3 76ers", 170]],
    no: [["2025-26 Topps Finest VJ Edgecombe Arrivals #A-3", 12], ["2025-26 Topps Finest VJ Edgecombe Arrivals Gold /50 #A-3", 100], ["2025-26 Topps Finest VJ Edgecombe Arrivals Red /5 #A-3", 500], ["2025-26 Topps Chrome VJ Edgecombe Orange /25 #A-3", 220]],
  },
  {
    name: "Flagg Topps Chrome Basketball Refractor raw",
    card: { playerName: "Cooper Flagg", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "201", parallel: "Basketball Refractor", sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome Cooper Flagg Basketball Refractor #201 RC", 130]],
    no: [["2025-26 Topps Chrome Cooper Flagg Refractor #201 RC", 110], ["2025-26 Topps Chrome Cooper Flagg RC #201 Mavericks", 40], ["2025-26 Topps Chrome Cooper Flagg Gold Refractor /50 #201", 1500]],
  },
  {
    name: "Skenes Topps Series 1 base raw",
    card: { playerName: "Paul Skenes", year: 2025, yearLabel: "2025", setBrand: "Topps Series 1", cardNumber: "50", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2025 Topps Series 1 Paul Skenes #50 Pirates", 2], ["2025 Topps Paul Skenes #50 All-Star Rookie Cup", 2.5]],
    no: [["2025 Topps Chrome Paul Skenes #50", 5], ["2025 Topps Series 1 Paul Skenes Rainbow Foil #50", 8], ["2025 Topps Heritage Paul Skenes #50", 4], ["2025 Topps Series 1 Paul Skenes Gold /2025 #50", 30]],
  },
  {
    name: "Jeter SP foil rookie raw",
    card: { playerName: "Derek Jeter", year: 1993, yearLabel: "1993", setBrand: "SP", cardNumber: "279", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["1993 SP Derek Jeter Foil RC #279", 180], ["1993 Upper Deck SP Derek Jeter Rookie #279 Yankees", 170]],
    no: [["1993 SP Derek Jeter Foil #279 PSA 8", 900], ["1993 Topps Derek Jeter #98", 20]],
  },
  {
    name: "Jeter Bowman foil raw",
    card: { playerName: "Derek Jeter", year: 1995, yearLabel: "1995", setBrand: "Bowman", cardNumber: "229", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["1995 Bowman Derek Jeter Foil #229", 6]],
    no: [["1995 Bowman's Best Derek Jeter Refractor #229", 300]],
  },
  {
    name: "Ohtani Topps Royal Blue raw",
    card: { playerName: "Shohei Ohtani", year: 2024, yearLabel: "2024", setBrand: "Topps", cardNumber: "1", parallel: "Royal Blue", sport: "Baseball", ...raw },
    yes: [["2024 Topps Shohei Ohtani Royal Blue Foil #1", 9], ["2024 Topps Series 1 Shohei Ohtani Royal Blue #1", 8]],
    no: [["2024 Topps Shohei Ohtani Rainbow Foil #1", 10], ["2024 Topps Shohei Ohtani #1", 2]],
  },
  {
    name: "Ohtani Topps base raw",
    card: { playerName: "Shohei Ohtani", year: 2024, yearLabel: "2024", setBrand: "Topps", cardNumber: "1", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2024 Topps Shohei Ohtani #1 Opening Day Starter", 2], ["2024 Topps Shohei Ohtani #1 big league star", 2], ["2024 Topps Series 1 #1 Shohei Ohtani Dodgers", 2.5]],
    no: [["2024 Topps Opening Day Shohei Ohtani #1", 1], ["2024 Topps Big League Shohei Ohtani #1", 1.5], ["2024 Topps Shohei Ohtani Holiday Foil #1", 15]],
  },
  {
    name: "Judge Topps Chrome Gold Refractor raw",
    card: { playerName: "Aaron Judge", year: 2024, yearLabel: "2024", setBrand: "Topps Chrome", cardNumber: "99", parallel: "Gold Refractor", serialRun: 50, sport: "Baseball", ...raw },
    yes: [["2024 Topps Aaron Judge Gold Refractor 12/50 #99", 250], ["2024 Topps Chrome Aaron Judge Gold /50 #99", 260]],
    no: [["2024 Topps Aaron Judge Gold /2024 #99", 20], ["2024 Topps Chrome Aaron Judge Refractor #99", 10]],
  },
  {
    name: "Judge Stadium Club base raw",
    card: { playerName: "Aaron Judge", year: 2024, yearLabel: "2024", setBrand: "Topps Stadium Club", cardNumber: "99", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2024 Topps TSC Aaron Judge #99", 2], ["2024 Topps Stadium Club Aaron Judge #99", 2.5]],
    no: [["2024 Topps Aaron Judge #99", 1], ["2024 Topps Stadium Club Chrome Aaron Judge #99", 6]],
  },
  {
    name: "Judge Allen and Ginter base raw",
    card: { playerName: "Aaron Judge", year: 2024, yearLabel: "2024", setBrand: "Topps Allen & Ginter", cardNumber: "99", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2024 Topps A&G Aaron Judge #99", 2], ["2024 Topps A & G Aaron Judge #99", 2], ["2024 Topps Ginter Aaron Judge #99", 2], ["2024 Topps Allen & Ginter Aaron Judge #99", 2.5]],
    no: [["2024 Topps Aaron Judge #99", 1]],
  },
  {
    name: "Kobe Panini base raw",
    card: { playerName: "Kobe Bryant", year: 2012, yearLabel: "2012-13", setBrand: "Panini", cardNumber: "48", parallel: "Base", sport: "Basketball", ...raw },
    yes: [["2012-13 Panini Kobe Bryant #48 Lakers limited time offer", 5], ["2012-13 Panini Kobe Bryant #48 All-Star status", 5], ["2012-13 Panini #48 Kobe Bryant Elite scorer", 6]],
    no: [["2012-13 Panini Intrigue Kobe Bryant #48", 12], ["2012-13 Panini Limited Kobe Bryant #48", 15], ["2012-13 Prestige Kobe Bryant #48", 4], ["2012-13 Panini Kobe Bryant Prestige #48", 5]],
  },
  {
    name: "Skenes Bowman base raw",
    card: { playerName: "Paul Skenes", year: 2024, yearLabel: "2024", setBrand: "Bowman", cardNumber: "12", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2024 Bowman Paul Skenes #12 LSU University", 3], ["2024 Bowman Paul Skenes RC #12 Pirates", 3.5]],
    no: [["2024 Bowman University Paul Skenes #12", 2], ["2024 Bowman Chrome Paul Skenes #12", 8]],
  },
  {
    name: "Ohtani Heritage Black raw",
    card: { playerName: "Shohei Ohtani", year: 2024, yearLabel: "2024", setBrand: "Topps Heritage", cardNumber: "1", parallel: "Black", sport: "Baseball", ...raw },
    yes: [["2024 Topps Heritage Shohei Ohtani Black Foil #1", 30]],
    no: [["2024 Topps Heritage Shohei Ohtani #1", 3]],
  },
  {
    name: "Flagg saved as Topps Basketball raw",
    card: { playerName: "Cooper Flagg", year: 2025, yearLabel: "2025-26", setBrand: "Topps Basketball", cardNumber: "201", parallel: "Base", sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Basketball Cooper Flagg #201 RC Mavericks", 12], ["2025-26 Topps Cooper Flagg #201 RC Mavericks", 11]],
    no: [["2025-26 Topps Chrome Basketball Cooper Flagg #201", 40]],
  },
  {
    name: "McDavid Young Guns raw",
    card: { playerName: "Connor McDavid", year: 2015, yearLabel: "2015-16", setBrand: "Upper Deck Young Guns", cardNumber: "201", parallel: "Base", sport: "Hockey", ...raw },
    yes: [["2015-16 Upper Deck Connor McDavid YG RC #201", 900], ["2015-16 Upper Deck Young Guns Connor McDavid #201 Oilers", 920]],
    no: [["2015-16 Upper Deck Young Guns Connor McDavid #201 PSA 10", 2600]],
  },
  {
    name: "Stroud Donruss Rated Rookie raw",
    card: { playerName: "CJ Stroud", year: 2023, yearLabel: "2023", setBrand: "Donruss Rated Rookie", cardNumber: "301", parallel: "Base", sport: "Football", ...raw },
    yes: [["2023 Donruss CJ Stroud RC #301", 4], ["2023 Donruss CJ Stroud Rated Rookie #301 Texans", 4.5]],
    no: [["2023 Donruss Optic CJ Stroud Rated Rookie #301", 12]],
  },
  {
    name: "Judge Topps Chrome Superfractor raw",
    card: { playerName: "Aaron Judge", year: 2024, yearLabel: "2024", setBrand: "Topps Chrome", cardNumber: "99", parallel: "Superfractor", serialRun: 1, sport: "Baseball", ...raw },
    yes: [["2024 Topps Aaron Judge Superfractor 1/1 #99", 9000]],
    no: [["2024 Topps Chrome Aaron Judge Refractor #99", 10]],
  },
  {
    name: "De La Cruz Topps Series 2 raw",
    card: { playerName: "Elly De La Cruz", year: 2024, yearLabel: "2024", setBrand: "Topps Series 2", cardNumber: "400", parallel: "Base", sport: "Baseball", ...raw },
    yes: [["2024 Topps Series 2 Elly De La Cruz #400 Reds", 2], ["2024 Topps Series 1 & 2 Elly De La Cruz #400", 2]],
    no: [["2024 Topps Series 1 Elly De La Cruz #400", 1]],
  },
  {
    name: "Flagg saved as Topps Chrome Basketball raw",
    card: { playerName: "Cooper Flagg", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome Basketball", cardNumber: "201", parallel: "Base", sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome Basketball Cooper Flagg #201 RC", 40]],
    no: [["2025-26 Topps Basketball Cooper Flagg #201 RC", 12]],
  },
  // Cards that had no price on Slabhold on Dec 22, saved the way they are saved here: our own list's
  // names ("Concourse Zebra Prizms"), a whole listing title as the player, a set typed as one word.
  {
    name: "Easter Select, listed as Concourse Zebra Prizms",
    card: { playerName: "Jerry Easter II", year: 2025, yearLabel: "2025-26", setBrand: "Panini Select", cardNumber: "264", parallel: "Concourse Zebra Prizms", sport: "Basketball", ...raw },
    yes: [["2025-26 Panini Select Jerry Easter II Zebra Concourse #264", 40], ["2025-26 Select Jerry Easter Zebra Prizm RC #264", 38], ["2025-26 Panini Select Basketball Jerry Easter II Concourse Zebra Prizm #264", 42]],
    no: [["2025-26 Panini Select Jerry Easter II Concourse #264", 2], ["2025-26 Panini Select Jerry Easter II Tiger Concourse #264", 60], ["2025-26 Panini Select Jerry Easter II Zebra Premier Level #264", 70], ["2025-26 Panini Select Jerry Easter II Zebra Concourse #264 PSA 10", 150], ["2025-26 Panini Select Jerry Easter II Silver Concourse #264", 8]],
  },
  {
    name: "Pettiford Select, listed as Concourse Dragon Scale Prizms",
    card: { playerName: "Tahaad Pettiford", year: 2025, yearLabel: "2025-26", setBrand: "Panini Select", cardNumber: "266", parallel: "Concourse Dragon Scale Prizms", sport: "Basketball", ...raw },
    yes: [["2025-26 Panini Select Tahaad Pettiford Dragon Scale Concourse #266", 12], ["2025-26 Select Tahaad Pettiford Dragon Scale Prizm #266 Auburn", 11]],
    no: [["2025-26 Panini Select Tahaad Pettiford Concourse #266", 1], ["2025-26 Panini Select Tahaad Pettiford Red Wave Concourse #266", 5]],
  },
  {
    name: "LeBron Select, listed as Courtside Purple Cracked Ice Prizms",
    card: { playerName: "LeBron James", year: 2024, yearLabel: "2024-25", setBrand: "Panini Select", cardNumber: "241", parallel: "Courtside Purple Cracked Ice Prizms", serialRun: 99, sport: "Basketball", ...raw },
    yes: [["2024-25 Panini Select LeBron James Courtside Purple Cracked Ice /99 #241", 220], ["2024 Select LeBron James Purple Cracked Ice Prizm Courtside 45/99 #241 Lakers", 210]],
    no: [["2024-25 Panini Select LeBron James Courtside Purple /99 #241", 90], ["2024-25 Panini Select LeBron James Courtside Blue Cracked Ice /99 #241", 150], ["2024-25 Panini Select LeBron James Courtside Purple Cracked Ice /49 #241", 300]],
  },
  {
    name: "Johnson Select, listed as Concourse Tie-Dye Prizms",
    card: { playerName: "Tre Johnson III", year: 2025, yearLabel: "2025-26", setBrand: "Panini Select", cardNumber: "20", parallel: "Concourse Tie-Dye Prizms", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Panini Select Tre Johnson III Tie-Dye /25 #20 Concourse", 130], ["2025-26 Select Tre Johnson Tie Dye Prizm 3/25 #20", 125]],
    no: [["2025-26 Panini Select Tre Johnson III Concourse Gold /10 #20", 200], ["2025-26 Panini Select Tre Johnson III Concourse #20", 3]],
  },
  {
    name: "Nabers Bowman BCV Aqua Mojo raw",
    card: { playerName: "Malik Nabers", year: 2026, yearLabel: "2026", setBrand: "Bowman", cardNumber: "BCV-76", parallel: "Aqua Mojo Refractor", serialRun: 199, sport: "Football", ...raw },
    yes: [["2026 Bowman Chrome Malik Nabers Aqua Mojo Refractor /199 #BCV-76", 14], ["2026 Bowman Football Malik Nabers Aqua Mojo /199 BCV-76 Giants", 13], ["2026 Bowman Chrome Malik Nabers Aqua Mojo 12/199 #BCV76", 15]],
    no: [["2026 Bowman Chrome Malik Nabers Aqua Refractor /199 #BCV-76", 9], ["2026 Bowman Chrome Malik Nabers Refractor #BCV-76", 2], ["2026 Bowman Chrome Malik Nabers Aqua Mojo Refractor /199 #BCV-67", 12]],
  },
  {
    name: "Gilgeous-Alexander Bowman BCV Yellow X-Fractor raw",
    card: { playerName: "Shai Gilgeous-Alexander", year: 2025, yearLabel: "2025-26", setBrand: "Bowman", cardNumber: "BCV-106", parallel: "Yellow X-Fractor", serialRun: 75, sport: "Basketball", ...raw },
    yes: [["2025-26 Bowman Shai Gilgeous-Alexander Yellow X-Fractor /75 #BCV-106 Thunder", 60], ["2025 Bowman Basketball Shai Gilgeous-Alexander Chrome Yellow Xfractor 12/75 BCV-106", 58], ["2025-26 Bowman Chrome Veterans Shai Gilgeous-Alexander Yellow X-Fractor /75 #BCV-106", 62]],
    no: [["2025-26 Bowman Chrome Shai Gilgeous-Alexander Yellow Refractor /75 #BCV-106", 40], ["2025-26 Bowman Chrome Shai Gilgeous-Alexander Gold X-Fractor /50 #BCV-106", 90], ["2025-26 Topps Chrome Shai Gilgeous-Alexander Yellow X-Fractor /75 #106", 70]],
  },
  {
    name: "McBride Bowman BCV Green raw",
    card: { playerName: "Trey McBride", year: 2026, yearLabel: "2026", setBrand: "Bowman", cardNumber: "BCV-1", parallel: "Green", serialRun: 99, sport: "Football", ...raw },
    yes: [["2026 Bowman Chrome Trey McBride Green Refractor /99 #BCV-1", 11], ["2026 Bowman Trey McBride Chrome Green /99 BCV-1 Cardinals", 10]],
    no: [["2026 Bowman Trey McBride Green /99 #1", 6], ["2026 Bowman Chrome Trey McBride Green Lava /99 #BCV-1", 20], ["2026 Bowman Chrome Trey McBride Refractor /499 #BCV-1", 3]],
  },
  {
    name: "Bowman paper card stays paper raw",
    card: { playerName: "Brayden Burries", year: 2025, yearLabel: "2025-26", setBrand: "Bowman", cardNumber: "41", parallel: "Green", serialRun: 99, sport: "Basketball", ...raw },
    yes: [["2025-26 Bowman Brayden Burries Green /99 #41", 15]],
    no: [["2025-26 Bowman Chrome Brayden Burries Green Refractor /99 #41", 45], ["2025-26 Bowman Chrome Brayden Burries Green /99 #41", 44]],
  },
  {
    name: "Love Optic, saved as Silver Holo PSA 8",
    card: { playerName: "Jordan Love", year: 2020, yearLabel: "2020", setBrand: "Donruss Optic", cardNumber: "154", parallel: "Silver Holo", sport: "Football", ...slab("PSA 8") },
    yes: [["2020 Donruss Optic Jordan Love Holo Rated Rookie #154 PSA 8", 60], ["2020 Donruss Optic Jordan Love Silver Holo RC #154 PSA 8", 62], ["2020 Donruss Optic Jordan Love Holo Prizm #154 PSA 8", 58]],
    no: [["2020 Donruss Optic Jordan Love Rated Rookie #154 PSA 8", 25], ["2020 Donruss Optic Jordan Love Blue Holo #154 PSA 8", 90], ["2020 Donruss Optic Jordan Love Purple Shock #154 PSA 8", 70], ["2020 Donruss Optic Jordan Love Holo #154 PSA 9", 80]],
  },
  {
    name: "Embiid Prizm, set typed Paniniprizm PSA 10",
    card: { playerName: "Joel Embiid", year: 2014, yearLabel: "2014-15", setBrand: "Paniniprizm", cardNumber: "33", parallel: "Silver", sport: "Basketball", ...slab("PSA 10") },
    yes: [["2014-15 Panini Prizm Joel Embiid Silver Prizm #33 PSA 10", 300], ["2014 Prizm Joel Embiid Silver RC #33 PSA 10 76ers", 310]],
    no: [["2014-15 Panini Select Joel Embiid Silver #33 PSA 10", 150], ["2014-15 Panini Prizm Joel Embiid #33 PSA 10", 90]],
  },
  {
    name: "Harden, set typed U.D. Draft Edition PSA 9",
    card: { playerName: "James Harden", year: 2009, yearLabel: "2009-10", setBrand: "U.D. Draft Edition", cardNumber: "40", parallel: "Blue", isAuto: true, sport: "Basketball", ...slab("PSA 9") },
    yes: [["2009-10 Upper Deck Draft Edition James Harden Blue Auto #40 PSA 9", 400], ["2009-10 UD Draft Edition James Harden Autograph Blue #40 PSA 9", 390]],
    no: [["2009-10 Upper Deck Draft Edition James Harden Blue #40 PSA 9", 60], ["2009-10 Upper Deck James Harden Auto #40 PSA 9", 250]],
  },
  {
    name: "Edgecombe, a whole title as the name: Clutch City raw",
    card: { playerName: "2025-26 Topps Chrome Clutch City #YQ-3 VJ Edgecombe Orange Geometric /25", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "YQ-3", parallel: "Geometric Orange Refractor", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome VJ Edgecombe Clutch City Orange Geometric Refractor /25 #YQ-3", 180], ["VJ Edgecombe 2025-26 Topps Chrome Clutch City Geometric Orange 7/25 YQ-3 RC", 175]],
    no: [["2025-26 Topps Chrome Cooper Flagg Clutch City Orange Geometric /25 #YQ-3", 600], ["2025-26 Topps Chrome VJ Edgecombe Clutch City #YQ-3", 6], ["2025-26 Topps Chrome VJ Edgecombe Clutch City Orange Refractor /25 #YQ-3", 120]],
  },
  {
    name: "Edgecombe, a whole title as the name: Finest Arrivals raw",
    card: { playerName: "2025-26 Topps finest basketball Arrivals #A-3 VJ Edgecombe /25", year: 2025, yearLabel: "2025-26", setBrand: "Topps Finest", cardNumber: "A-3", parallel: "Orange", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Finest VJ Edgecombe Arrivals Orange Refractor /25 #A-3", 140], ["2025-26 Topps Finest Basketball Arrivals VJ Edgecombe Orange 11/25 #A-3 76ers", 135]],
    no: [["2025-26 Topps Finest Dylan Harper Arrivals Orange /25 #A-3", 160], ["2025-26 Topps Finest VJ Edgecombe Arrivals #A-3", 4]],
  },
  {
    name: "Edgecombe, a whole title as the name: Donruss Stars raw",
    card: { playerName: "2025-26 Panini Donruss Zero Gravity Stars #4 VJ Edgecombe (/135)", year: 2025, yearLabel: "2025-26", setBrand: "Panini Donruss", cardNumber: "4", parallel: "Stars", serialRun: 135, sport: "Basketball", ...raw },
    yes: [["2025-26 Donruss VJ Edgecombe Zero Gravity Stars /135 #4", 18], ["2025-26 Panini Donruss Basketball Zero Gravity VJ Edgecombe Stars 44/135 #4", 17]],
    no: [["2025-26 Donruss Kon Knueppel Zero Gravity Stars /135 #4", 20], ["2025-26 Donruss VJ Edgecombe Zero Gravity #4", 2], ["2025-26 Donruss Optic VJ Edgecombe Stars /135 #4", 30]],
  },
  {
    name: "Miller, a whole title as the name PSA 9",
    card: { playerName: "2024 Topps Chrome Brandon Miller Red Geometric Refractor (#61)", year: 2024, yearLabel: "2024-25", setBrand: "Topps Chrome", cardNumber: "61", parallel: "Red Geometric", serialRun: 5, sport: "Basketball", ...slab("PSA 9") },
    yes: [["2024-25 Topps Chrome Brandon Miller Red Geometric Refractor /5 #61 PSA 9", 350]],
    no: [["2024-25 Topps Chrome Brandon Miller Red Refractor /5 #61 PSA 9", 500], ["2024-25 Topps Chrome LaMelo Ball Red Geometric /5 #61 PSA 9", 800]],
  },
  {
    name: "McGonigle, set typed Panini Impeccable Baseball raw",
    card: { playerName: "Kevin McGonigle", year: 2025, yearLabel: "2025", setBrand: "Panini Impeccable Baseball", cardNumber: "CCS-KM", parallel: "Canvas Creations", serialRun: 35, isAuto: true, sport: "Baseball", ...raw },
    yes: [["2025 Panini Impeccable Kevin McGonigle Canvas Creations Auto /35 #CCS-KM", 150], ["2025 Impeccable Canvas Creations Kevin McGonigle Autograph 12/35 CCS-KM Tigers", 155]],
    no: [["2025 Panini Impeccable Kevin McGonigle Canvas Creations Auto /10 #CCS-KM", 300], ["2025 Panini Impeccable Kevin McGonigle Auto /35 #CCS-KM", 90]],
  },
  // Titles with no card number: they count only when the insert, the parallel and the run all say it is this card.
  {
    name: "Edgecombe YouthQuake Orange /25, sellers leave the number off",
    card: { playerName: "VJ Edgecombe", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "YQ-3", parallel: "Orange Refractor", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25", 150], ["VJ Edgecombe 2025-26 Topps Chrome Youthquake Orange 07/25 RC 76ers", 145], ["2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25 #YQ-3", 155]],
    no: [["2025-26 Topps Chrome VJ Edgecombe Orange Refractor /25", 400], ["2025-26 Topps Chrome VJ Edgecombe Helix Orange Refractor /25", 500], ["2025-26 Topps Chrome Update VJ Edgecombe Clutch City Orange /25", 170], ["2025-26 Topps Chrome VJ Edgecombe YouthQuake Gold Refractor /50", 90], ["2025-26 Topps Chrome VJ Edgecombe YouthQuake", 4], ["2025-26 Topps Chrome Cooper Flagg YouthQuake Orange Refractor /25", 900], ["2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Refractor /25 PSA 10", 600]],
  },
  {
    name: "Edgecombe Clutch City, saved under Topps Chrome",
    card: { playerName: "2025-26 Topps Chrome Clutch City #YQ-3 VJ Edgecombe Orange Geometric /25", year: 2025, yearLabel: "2025-26", setBrand: "Topps Chrome", cardNumber: "YQ-3", parallel: "Geometric Orange Refractor", serialRun: 25, sport: "Basketball", ...raw },
    yes: [["2025-26 Topps Chrome Update VJ Edgecombe Clutch City Orange Geometric /25", 180], ["2025-26 Topps Chrome Clutch City VJ Edgecombe Orange Geometric Refractor /25 76ers", 175]],
    noByList: [["2025-26 Topps Chrome VJ Edgecombe YouthQuake Orange Geometric /25 #YQ-3", 260]],
    no: [["2025-26 Topps Chrome VJ Edgecombe Orange Geometric /25", 420], ["2025-26 Topps Chrome Update VJ Edgecombe Helix Orange Geometric /25", 300]],
  },
  {
    name: "Witt Color Blast, sellers leave the number off",
    card: { playerName: "Bobby Witt Jr.", year: 2026, yearLabel: "2026", setBrand: "Panini Prizm", cardNumber: "7", parallel: "Color Blast", sport: "Baseball", ...raw },
    yes: [["2026 Panini Prizm Bobby Witt Jr. Color Blast Royals SSP Case Hit", 500], ["2026 Panini Prizm Bobby Witt Jr. Color Blast #7", 520]],
    no: [["2026 Panini Prizm Bobby Witt Jr. Silver Royals", 8], ["2026 Panini Prizm Bobby Witt Jr. Color Blast PSA 10", 1500], ["2025 Panini Prizm Bobby Witt Jr. Color Blast", 450]],
  },
  {
    name: "Caleb Williams, last name typed wrong with the card behind it",
    card: { playerName: "Caleb willimas blue glitter rated rookie", year: 2024, yearLabel: "2024", setBrand: "Panini Optic", cardNumber: "201", parallel: "Blue Glitter", sport: "Football", ...raw },
    yes: [["2024 Donruss Optic Caleb Williams Blue Glitter Rated Rookie #201 Bears", 30], ["2024 Panini Donruss Optic Caleb Williams Blue Glitter Prizm RC #201", 32]],
    no: [["2024 Donruss Optic Caleb Williams Blue Hyper Rated Rookie #201", 25], ["2024 Donruss Caleb Williams Rated Rookie #201", 3], ["2024 Donruss Optic Caleb Williams Blue Glitter #201 PSA 10", 140], ["2024 Donruss Optic Jayden Daniels Blue Glitter #202", 40]],
  },
  {
    name: "Edgecombe Bob Ross, a whole title as the name, saved under 2026",
    card: { playerName: "2025-26 Topps x Bob Ross The Joy of Basketball \u2013 VJ Edgecombe RC (#66)", year: 2026, yearLabel: "2026", setBrand: "Topps x Bob Ross The Joy of Basketball", cardNumber: "66", parallel: "", sport: "Basketball", ...raw },
    yes: [["2025-26 Topps x Bob Ross The Joy of Basketball VJ Edgecombe RC #66", 6], ["2025-26 Topps Bob Ross VJ Edgecombe Rookie #66 76ers", 5]],
    no: [["2025-26 Topps VJ Edgecombe RC #66", 2], ["2025-26 Topps x Bob Ross VJ Edgecombe Budding Talent #BT-5", 9], ["2025-26 Topps x Bob Ross VJ Edgecombe Beauty is Everywhere SP #SP-66", 40]],
  },
  {
    name: "Carlson #10 Gold /10: the run is not the card number",
    card: { playerName: "Daniel Carlson", year: 2022, yearLabel: "2022", setBrand: "Panini Prestige", cardNumber: "10", parallel: "Gold", serialRun: 10, sport: "Football", ...raw },
    yes: [["2022 Panini Prestige Daniel Carlson #10 Gold /10", 20]],
    no: [["2022 Panini Prestige Daniel Carlson Gold 3/10", 14]],
  },
];
