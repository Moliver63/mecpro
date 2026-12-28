import test from "node:test";
import assert from "node:assert/strict";
import { lojaDeDono } from "../ownership";

const real: any = { getProjectById: async () => ({ id: 1, userId: 1 }), tag: "real" };
const falsa: any = { getProjectById: async () => ({ id: 1, userId: 999 }), tag: "falsa" };

test("lojaDeDono: fora de producao a loja injetada vale (gancho de teste)", () => {
  const antes = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "test";
    assert.equal(lojaDeDono({ lojaDeDono: falsa }, real), falsa);
  } finally { process.env.NODE_ENV = antes; }
});

test("lojaDeDono: em producao a loja injetada e ignorada e a real confere o dono", () => {
  const antes = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(lojaDeDono({ lojaDeDono: falsa }, real), real);
    assert.equal(lojaDeDono({}, real), real);
    assert.equal(lojaDeDono(null, real), real);
  } finally { process.env.NODE_ENV = antes; }
});
