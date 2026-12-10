import assert from "node:assert";
import { firstWord, nextAlive, stageFor } from "./logic.ts";

const ps = [
  { id: "a", seat: 0, alive: true },
  { id: "b", seat: 1, alive: false },
  { id: "c", seat: 2, alive: true },
];
assert.equal(nextAlive(ps, "a"), "c"); // skips dead
assert.equal(nextAlive(ps, "c"), "a"); // wraps
assert.equal(nextAlive(ps, "b"), "c"); // from dead holder

assert.equal(stageFor(0, 10000), 4);
assert.equal(stageFor(7000, 10000), 1);
assert.equal(stageFor(5000, 10000), 2);
assert.equal(stageFor(1000, 10000), 3);

assert.equal(firstWord("  hi there "), "hi");
assert.equal(firstWord(""), "");
console.log("ok");
