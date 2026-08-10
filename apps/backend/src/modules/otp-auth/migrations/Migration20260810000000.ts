import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260810000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`with duplicate_challenges as (
      select id, row_number() over (partition by phone order by created_at desc, id desc) as row_number
      from otp_challenge
      where consumed_at is null and deleted_at is null
    )
    update otp_challenge
    set consumed_at = now(), updated_at = now()
    where id in (select id from duplicate_challenges where row_number > 1);`)
    this.addSql(`create unique index if not exists "IDX_otp_challenge_phone_unconsumed_unique" on "otp_challenge" (phone) where consumed_at is null and deleted_at is null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_otp_challenge_phone_unconsumed_unique";`)
  }
}
