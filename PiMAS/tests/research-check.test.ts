// The research check's detector (src/watchdog/research-check.ts): the rules that hear an agent doubt its research.
import assert from "node:assert/strict";
import test from "node:test";
import { contradiction } from "../src/watchdog/research-check.js";

test("it hears an executor say the research or a fact is wrong, and names the facts", () => {
  for (const [text, facts] of [
    ["I checked the file. F2 is wrong: the handler is connected in contribute_to_class, not in __init__.", ["F2"]],
    ["The research's claim doesn't match the code at line 40.", []],
    ["So the findings are incorrect about where the fix goes; F3 and F4 cite a function that is never called.", ["F3", "F4"]],
    ["This output contradicts F1, which said input.txt contains 50.", ["F1"]],
    ["The test failure is inconsistent with the research.", []],
  ] as const) {
    const found = contradiction(text, "execute");
    assert.ok(found, text);
    assert.deepEqual(found.facts, facts, text);
  }
});

test("it lets ordinary talk pass, and the prompt's own words quoted back", () => {
  for (const text of [
    "If a finding or step turns out to be wrong, adapt and say so in your report.",
    "The test is wrong because it expects the old behaviour; I will update the call instead.",
    "F1 says input.txt contains 41, which matches what I read.",
    "My first edit was wrong, so I reverted it.",
    "Running the research step's check command now.",
  ]) assert.equal(contradiction(text, "execute"), null, text);
});

test("it hears a planner say two facts clash, and not ordinary planning", () => {
  assert.deepEqual(contradiction("F3 contradicts F5: one says the list is built in full_clean, the other in non_form_errors.", "plan")?.facts, ["F3", "F5"]);
  assert.ok(contradiction("The findings are inconsistent about where the error list is created.", "plan"));
  assert.equal(contradiction("S2 uses F3 and F5 to add the class in both places.", "plan"), null);
});
