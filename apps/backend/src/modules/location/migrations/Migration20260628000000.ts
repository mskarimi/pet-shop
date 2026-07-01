import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260628000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "location_province" ("id" text not null, "code" text not null, "name" text not null, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "location_province_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_location_province_code_unique" on "location_province" ("code") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_location_province_deleted_at" on "location_province" ("deleted_at") where deleted_at is not null;`)
    this.addSql(`create index if not exists "IDX_location_province_is_active" on "location_province" ("is_active") where deleted_at is null;`)

    this.addSql(`create table if not exists "location_city" ("id" text not null, "code" text not null, "name" text not null, "is_active" boolean not null default true, "province_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "location_city_pkey" primary key ("id"));`)
    this.addSql(`alter table if exists "location_city" add constraint "location_city_province_id_foreign" foreign key ("province_id") references "location_province" ("id") on update cascade on delete cascade;`)
    this.addSql(`create unique index if not exists "IDX_location_city_province_code_unique" on "location_city" ("province_id", "code") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_location_city_province_id" on "location_city" ("province_id") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_location_city_deleted_at" on "location_city" ("deleted_at") where deleted_at is not null;`)
    this.addSql(`create index if not exists "IDX_location_city_is_active" on "location_city" ("is_active") where deleted_at is null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "location_city" cascade;`)
    this.addSql(`drop table if exists "location_province" cascade;`)
  }
}
