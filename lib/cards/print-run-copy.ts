/** Words for The Run (lib/cards/print-run.ts). */
export const RUN_COPY = {
  link: "See the run",
  otherCopies: "Copies on Slabhold",
  noNumber: "Number not given",
  yours: "This one",
  add: "Got one? Scan it in",
  oneOnly: "The rest are still out there",
} as const;

/** "1 of 75 found". With no number given yet, it counts the copies: "1 copy here, out of 75". */
export function runHeadline(found: number, run: number, copies: number): string {
  if (found === 0) return `${copies} ${copies === 1 ? "copy" : "copies"} here, out of ${run}`;
  return `${found} of ${run} found`;
}

/** "16/75 is here. Where are the other 74?" Never names a number the owner left out. */
export function runShareText(input: { title: string; run: number; serialNo: number | null; found: number; copies: number }): string {
  if (input.found === 0) return `${input.title} /${input.run}: ${runHeadline(0, input.run, input.copies)}. Where are the rest?`;
  const left = input.run - input.found;
  const lead = input.serialNo != null ? `${input.title} ${input.serialNo}/${input.run} is here.` : `${input.title} /${input.run}: ${runHeadline(input.found, input.run, input.copies)}.`;
  if (left <= 0) return `${lead} The whole run is found.`;
  return `${lead} Where ${left === 1 ? "is the last one" : `are the other ${left}`}?`;
}
