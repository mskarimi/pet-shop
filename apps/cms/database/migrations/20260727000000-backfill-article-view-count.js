"use strict";

module.exports = {
  async up(knex) {
    const hasViewCount = await knex.schema.hasColumn("articles", "view_count");

    if (!hasViewCount) {
      await knex.schema.alterTable("articles", (table) => {
        table.integer("view_count").notNullable().defaultTo(0);
      });
      return;
    }

    await knex("articles").whereNull("view_count").update({ view_count: 0 });
  },
};
