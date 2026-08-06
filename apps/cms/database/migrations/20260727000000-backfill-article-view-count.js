"use strict";

const TABLE = "articles";
const COLUMN = "view_count";

module.exports = {
  async up(knex) {
    const tableExists = await knex.schema.hasTable(TABLE);

    if (!tableExists) {
      return;
    }

    const columnExists = await knex.schema.hasColumn(TABLE, COLUMN);

    if (columnExists) {
      return;
    }

    await knex.schema.alterTable(TABLE, (table) => {
      table.integer(COLUMN).notNullable().defaultTo(0);
    });
  },

  async down(knex) {
    const tableExists = await knex.schema.hasTable(TABLE);

    if (!tableExists) {
      return;
    }

    const columnExists = await knex.schema.hasColumn(TABLE, COLUMN);

    if (!columnExists) {
      return;
    }

    await knex.schema.alterTable(TABLE, (table) => {
      table.dropColumn(COLUMN);
    });
  },
};
