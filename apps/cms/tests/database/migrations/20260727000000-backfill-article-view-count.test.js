"use strict";

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const migration = require("../../../database/migrations/20260727000000-backfill-article-view-count");

const makeKnex = ({ tableExists = true, columnExists = true } = {}) => {
  const calls = [];
  const knex = {
    schema: {
      async hasTable(table) {
        calls.push(["hasTable", table]);
        return tableExists;
      },
      async hasColumn(table, column) {
        calls.push(["hasColumn", table, column]);
        return columnExists;
      },
      async alterTable(table, callback) {
        calls.push(["alterTable", table]);
        callback({
          integer(column) {
            calls.push(["integer", column]);
            return {
              notNullable() {
                calls.push(["notNullable"]);
                return {
                  defaultTo(value) {
                    calls.push(["defaultTo", value]);
                  },
                };
              },
            };
          },
          dropColumn(column) {
            calls.push(["dropColumn", column]);
          },
        });
      },
    },
  };

  return { calls, knex };
};

describe("article view-count migration", () => {
  it("does not alter a missing table on up", async () => {
    const { calls, knex } = makeKnex({ tableExists: false });

    await migration.up(knex);

    assert.deepEqual(calls, [["hasTable", "articles"]]);
  });

  it("adds a missing column once", async () => {
    const { calls, knex } = makeKnex({ columnExists: false });

    await migration.up(knex);

    assert.deepEqual(calls, [
      ["hasTable", "articles"],
      ["hasColumn", "articles", "view_count"],
      ["alterTable", "articles"],
      ["integer", "view_count"],
      ["notNullable"],
      ["defaultTo", 0],
    ]);
  });

  it("does not alter an existing column on up", async () => {
    const { calls, knex } = makeKnex();

    await migration.up(knex);

    assert.deepEqual(calls, [
      ["hasTable", "articles"],
      ["hasColumn", "articles", "view_count"],
    ]);
  });

  it("does not alter a missing table on down", async () => {
    const { calls, knex } = makeKnex({ tableExists: false });

    await migration.down(knex);

    assert.deepEqual(calls, [["hasTable", "articles"]]);
  });

  it("does not alter a missing column on down", async () => {
    const { calls, knex } = makeKnex({ columnExists: false });

    await migration.down(knex);

    assert.deepEqual(calls, [
      ["hasTable", "articles"],
      ["hasColumn", "articles", "view_count"],
    ]);
  });

  it("removes an existing column on down", async () => {
    const { calls, knex } = makeKnex();

    await migration.down(knex);

    assert.deepEqual(calls, [
      ["hasTable", "articles"],
      ["hasColumn", "articles", "view_count"],
      ["alterTable", "articles"],
      ["dropColumn", "view_count"],
    ]);
  });

  it("preserves unexpected database errors", async () => {
    const error = new Error("database unavailable");
    const knex = {
      schema: {
        async hasTable() {
          throw error;
        },
      },
    };

    await assert.rejects(migration.up(knex), (thrown) => thrown === error);
  });
});
