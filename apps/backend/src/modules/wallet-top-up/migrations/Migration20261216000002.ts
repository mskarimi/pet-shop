import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261216000002 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "wallet_top_up" add column if not exists "reconciliation_state" jsonb null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "wallet_top_up" drop column if exists "reconciliation_state";')
  }
}
