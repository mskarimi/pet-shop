import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260611000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "otp_challenge" (
      "id" text not null,
      "phone" text not null,
      "code_hash" text not null,
      "expires_at" timestamptz not null,
      "attempts" integer not null default 0,
      "max_attempts" integer not null default 5,
      "consumed_at" timestamptz null,
      "ip_address" text null,
      "user_agent" text null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "otp_challenge_pkey" primary key ("id")
    );`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_phone" ON "otp_challenge" (phone);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_expires_at" ON "otp_challenge" (expires_at);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_consumed_at" ON "otp_challenge" (consumed_at);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_created_at" ON "otp_challenge" (created_at);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_deleted_at" ON "otp_challenge" (deleted_at);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_ip_address" ON "otp_challenge" (ip_address);`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_phone_created_at" ON "otp_challenge" (phone, created_at);`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "otp_challenge";`)
  }
}
