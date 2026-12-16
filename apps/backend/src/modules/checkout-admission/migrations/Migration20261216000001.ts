import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261216000001 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column if not exists "reconciliation_state" jsonb null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column if exists "reconciliation_state";')
  }
}
