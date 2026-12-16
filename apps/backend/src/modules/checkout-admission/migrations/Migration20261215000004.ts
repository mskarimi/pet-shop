import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261215000004 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "original_resolution" jsonb null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "original_resolution";')
  }
}
