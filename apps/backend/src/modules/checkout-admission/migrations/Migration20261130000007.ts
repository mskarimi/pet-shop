import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000007 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "follow_up_control" jsonb null, add column "manual_shipment_approved_at" timestamptz null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "follow_up_control", drop column "manual_shipment_approved_at";')
  }
}
