import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000001 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "callback_received_at" timestamptz null;')
    this.addSql('alter table "sep_gateway_fixture" add column "verified_at" timestamptz null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "callback_received_at";')
    this.addSql('alter table "sep_gateway_fixture" drop column "verified_at";')
  }
}
