import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261215000005 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "wallet_top_up" add column "original_resolution" jsonb null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "wallet_top_up" drop column "original_resolution";')
  }
}
