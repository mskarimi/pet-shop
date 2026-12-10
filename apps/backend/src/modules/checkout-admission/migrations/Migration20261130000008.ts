import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000008 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "sep_gateway_fixture" add column "bank_tracking_code" text null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "sep_gateway_fixture" drop column "bank_tracking_code";')
  }
}
