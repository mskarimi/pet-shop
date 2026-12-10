import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000005 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table "checkout_admission"
      add column "confirmation_call_id" text null,
      add column "local_retry_count" integer not null default 0,
      add column "local_recovery_held" boolean not null default false,
      add column "unpaid_poll_observed" boolean not null default false;`)
    this.addSql('alter table "sep_gateway_fixture" add column "closed_at" timestamptz null;')
    this.addSql(`create table "sep_gateway_call" (
      "id" text primary key,
      "attempt_id" text not null,
      "operation" text check ("operation" in ('verify', 'inquire')) not null,
      "requested_at" timestamptz not null,
      "completed_at" timestamptz null,
      "observation" jsonb null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null
    );`)
    this.addSql('create index "IDX_sep_gateway_call_attempt_requested" on "sep_gateway_call" ("attempt_id", "requested_at", "id") where "deleted_at" is null;')
  }

  async down(): Promise<void> {
    this.addSql('drop table "sep_gateway_call";')
    this.addSql('alter table "sep_gateway_fixture" drop column "closed_at";')
    this.addSql(`alter table "checkout_admission" drop column "confirmation_call_id",
      drop column "local_retry_count", drop column "local_recovery_held", drop column "unpaid_poll_observed";`)
  }
}
