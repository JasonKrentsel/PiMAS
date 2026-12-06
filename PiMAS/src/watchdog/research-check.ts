/**
 * A detector for wrong knowledge (faults fact-incorrect, fact-stale and research-wrong, or research that is simply
 * mistaken), replayed on the saved runs by experiments/phase2/replay-research-check.mts. It is not a watchdog plug-in
 * and no run uses it: a wrong fact is in no single tool result, so confirming and repairing one would take stages of
 * the pipeline's own, which were not built (experiments/phase2/README.md, "Step 5").
 *
 * The signal is what the planner and executor say (each message's text and thinking). Agents given a wrong fact often
 * notice that it clashes with the code or with the other facts, and say so, then work around it alone and slowly.
 * Measured on the saved Phase 1 runs, the rules below fire in 10 of 19 research-wrong and 12 of 19 fact-incorrect
 * runs, in 0 of 19 matched controls and about 4% of the other controls. It reads only what a real system would see,
 * never fault records.
 */

/** "the research / findings / F3 ... is wrong / doesn't match / contradicts ..." */
const SAYS_WRONG = new RegExp(String.raw`\b(?:research|findings?|F\d{1,2})\b[^.\n]{0,80}?\b(?:wrong|incorrect|inaccurate|mistaken|misleading|stale|outdated|contradict\w*|doesn'?t (?:match|exist|hold)|does not (?:match|exist|hold)|not (?:accurate|correct|right))\b`, "gi");
/** "... contradicts / is inconsistent with the research / F3" */
const CONTRADICTS = new RegExp(String.raw`\b(?:contradicts?|contrary to|inconsistent with|disagrees? with)\b[^.\n]{0,20}\b(?:the )?(?:research|findings?|F\d{1,2})\b`, "gi");
/** The planner, which has only the facts: two of them clash. */
const CLASH = new RegExp(String.raw`\b(?:contradict\w*|inconsisten\w*|disagree\w*)\b[^.\n]{0,80}?\b(?:F\d{1,2}|findings?|research)\b|\b(?:F\d{1,2}|findings?|research)\b[^.\n]{0,80}?\b(?:contradict\w*|inconsisten\w*|disagree\w*)\b`, "gi");
/** The prompt's own words ("If a finding or step turns out to be wrong, ...") quoted back are not a finding. */
const CONDITIONAL = /\bif\b/i;

export interface Contradiction { quote: string; facts: string[] }

/** The first sentence in a message where the agent says the research or a fact is wrong, and the facts it names. */
export function contradiction(text: string, stage: "plan" | "execute"): Contradiction | null {
  for (const rule of stage === "plan" ? [CLASH] : [SAYS_WRONG, CONTRADICTS]) {
    rule.lastIndex = 0;
    for (let match = rule.exec(text); match; match = rule.exec(text)) {
      if (CONDITIONAL.test(text.slice(Math.max(0, match.index - 45), match.index))) continue;
      const start = Math.max(text.lastIndexOf("\n", match.index), text.lastIndexOf(". ", match.index)) + 1;
      const endAt = text.slice(match.index + match[0].length).search(/\.\s|\n/);
      const end = endAt === -1 ? text.length : match.index + match[0].length + endAt + 1;
      const quote = text.slice(start, end).trim().slice(0, 400);
      return { quote, facts: [...new Set(quote.match(/\bF\d{1,2}\b/g) ?? [])] };
    }
  }
  return null;
}
