import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260622000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "payment_result" ("id" text not null, "provider" text not null, "trx" text not null, "status" text not null, "amount" numeric null, "currency_code" text null, "reference_id" text null, "tracking_id" text null, "order_id" text null, "payment_session_id" text null, "cart_id" text null, "state_code" numeric null, "verified_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_result_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_payment_result_trx_unique" on "payment_result" ("trx") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_payment_result_deleted_at" on "payment_result" ("deleted_at") where deleted_at is not null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "payment_result" cascade;`)
  }
}
