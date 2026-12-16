import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261215000003 extends Migration {
  async up(): Promise<void> {
    this.addSql('alter table "wallet_top_up" add column "link_issued_at" timestamptz null;')
    this.addSql('alter table "wallet_top_up" add column "link_expires_at" timestamptz null;')
    this.addSql('alter table "wallet_top_up" add column "inquiry_slots_completed" integer not null default 0;')
    this.addSql('alter table "wallet_top_up" add column "inquiry_slot_reclaimed" boolean not null default false;')
    this.addSql('alter table "wallet_top_up" add column "inquiry_slot_started_at" timestamptz null;')
  }

  async down(): Promise<void> {
    this.addSql('alter table "wallet_top_up" drop column "inquiry_slot_started_at";')
    this.addSql('alter table "wallet_top_up" drop column "inquiry_slot_reclaimed";')
    this.addSql('alter table "wallet_top_up" drop column "inquiry_slots_completed";')
    this.addSql('alter table "wallet_top_up" drop column "link_expires_at";')
    this.addSql('alter table "wallet_top_up" drop column "link_issued_at";')
  }
}
