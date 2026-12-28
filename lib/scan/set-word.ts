const key = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(" ");

/**
 * A listed version the way its sales say it. Panini writes the set's own word into the name in some
 * sets ("Mosaic Red Seismic", "NBA Debut Mosaic Red Seismic"), and sold titles just say Red Seismic.
 * Everything up to the set's word comes off, but only when the list does this again and again (three
 * names or more start the same: "Bowman Logofractor" is one version's real name), something is left,
 * and what is left isn't another version on the list ("Topps Refractor" beside "Refractor").
 */
export function withoutSetWord(name: string, listed: readonly string[], setBrand: string): string {
  const ofSet = key(setBrand).split(" ");
  const words = name.trim().split(/\s+/);
  const at = words.findLastIndex((word) => ofSet.includes(key(word)));
  const rest = words.slice(at + 1).join(" ");
  if (at < 0 || !rest) return name;
  const front = `${key(words.slice(0, at + 1).join(" "))} `;
  const names = listed.map(key);
  if (names.filter((item) => item.startsWith(front)).length < 3 || names.includes(key(rest))) return name;
  return rest;
}
