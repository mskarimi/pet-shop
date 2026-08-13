import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260813000000 extends Migration {
  async up(): Promise<void> {
    // Delivery is an external side effect. Retaining an older delivered code
    // until a replacement is provider-confirmed prevents a transient outage
    // from locking a customer out; request serialization preserves ordering.
    this.addSql(`drop index if exists "IDX_otp_challenge_phone_unconsumed_unique";`)
  }

  async down(): Promise<void> {
    this.addSql(`create unique index if not exists "IDX_otp_challenge_phone_unconsumed_unique" on "otp_challenge" (phone) where consumed_at is null and deleted_at is null;`)
  }
}
