import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261217000001 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "order_cancellation" add column if not exists "initiated_by_actor_type" text null;')
    this.addSql('alter table "order_cancellation" add column if not exists "initiated_by_actor_id" text null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "order_cancellation" drop column if exists "initiated_by_actor_id";')
    this.addSql('alter table "order_cancellation" drop column if exists "initiated_by_actor_type";')
  }
}
