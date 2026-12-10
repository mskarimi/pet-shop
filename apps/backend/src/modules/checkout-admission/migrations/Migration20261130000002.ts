import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000002 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table "checkout_admission"
      add column "gateway_expected_terminal" text null,
      add column "gateway_evidence" jsonb null,
      add column "gateway_retry_count" integer not null default 0;`)
  }

  async down(): Promise<void> {
    this.addSql(`alter table "checkout_admission"
      drop column "gateway_expected_terminal",
      drop column "gateway_evidence",
      drop column "gateway_retry_count";`)
  }
}
