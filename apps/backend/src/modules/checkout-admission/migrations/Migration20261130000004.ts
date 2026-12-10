import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000004 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "checkout_admission" add column "operator_evidence" jsonb null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "checkout_admission" drop column "operator_evidence";')
  }
}
