import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260813010000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "otp_verification_attempt" (
      "id" text not null,
      "ip_address" text not null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "otp_verification_attempt_pkey" primary key ("id")
    );`)
    this.addSql(`create index if not exists "IDX_otp_verification_attempt_ip_address" on "otp_verification_attempt" ("ip_address");`)
    this.addSql(`create index if not exists "IDX_otp_verification_attempt_ip_address_created_at" on "otp_verification_attempt" ("ip_address", "created_at");`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "otp_verification_attempt";`)
  }
}
