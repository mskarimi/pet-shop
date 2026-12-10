import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000003 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "order_cancellation" add column "ledger_reference_id" text null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "order_cancellation" drop column "ledger_reference_id";')
  }
}
