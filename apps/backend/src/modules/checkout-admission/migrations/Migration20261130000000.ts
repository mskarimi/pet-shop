import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table "checkout_admission"
      add column "gateway_request_started_at" timestamptz null,
      add column "gateway_link" text null,
      add column "next_check_at" timestamptz null,
      add column "follow_up_due_at" timestamptz null,
      add column "follow_up_passed_at" timestamptz null,
      add column "gateway_disputed_at" timestamptz null,
      add column "gateway_terminal_code" text null,
      add column "wallet_credit_transaction_id" text null;`)
    this.addSql(`create table "sep_gateway_fixture" (
      "id" text primary key,
      "attempt_id" text not null,
      "amount" numeric not null,
      "raw_amount" jsonb not null,
      "paid_at" timestamptz null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null
    );`)
    this.addSql('create unique index "IDX_sep_gateway_fixture_attempt" on "sep_gateway_fixture" ("attempt_id") where "deleted_at" is null;')
    this.addSql('create index "IDX_checkout_admission_sep_due" on "checkout_admission" ("next_check_at") where "method" = \'sep\' and "deleted_at" is null;')
  }

  async down(): Promise<void> {
    this.addSql('drop table if exists "sep_gateway_fixture";')
    this.addSql('drop index if exists "IDX_checkout_admission_sep_due";')
    this.addSql(`alter table "checkout_admission"
      drop column "gateway_request_started_at", drop column "gateway_link",
      drop column "next_check_at",
      drop column "follow_up_due_at", drop column "follow_up_passed_at",
      drop column "gateway_disputed_at", drop column "gateway_terminal_code",
      drop column "wallet_credit_transaction_id";`)
  }
}
