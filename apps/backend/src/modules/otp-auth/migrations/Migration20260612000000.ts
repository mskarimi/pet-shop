import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260612000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`alter table if exists "otp_challenge" add column if not exists "deleted_at" timestamptz null;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_otp_challenge_deleted_at" ON "otp_challenge" (deleted_at);`)
  }

  async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_otp_challenge_deleted_at";`)
    this.addSql(`alter table if exists "otp_challenge" drop column if exists "deleted_at";`)
  }
}
