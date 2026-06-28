import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260628000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table if not exists "province" ("id" text not null, "code" text not null, "name" text not null, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "province_pkey" primary key ("id"));`)
    this.addSql(`create unique index if not exists "IDX_province_code_unique" on "province" ("code") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_province_deleted_at" on "province" ("deleted_at") where deleted_at is not null;`)
    this.addSql(`create index if not exists "IDX_province_is_active" on "province" ("is_active") where deleted_at is null;`)

    this.addSql(`create table if not exists "city" ("id" text not null, "code" text not null, "name" text not null, "is_active" boolean not null default true, "province_id" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "city_pkey" primary key ("id"));`)
    this.addSql(`alter table if exists "city" add constraint "city_province_id_foreign" foreign key ("province_id") references "province" ("id") on update cascade on delete cascade;`)
    this.addSql(`create unique index if not exists "IDX_city_province_code_unique" on "city" ("province_id", "code") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_city_province_id" on "city" ("province_id") where deleted_at is null;`)
    this.addSql(`create index if not exists "IDX_city_deleted_at" on "city" ("deleted_at") where deleted_at is not null;`)
    this.addSql(`create index if not exists "IDX_city_is_active" on "city" ("is_active") where deleted_at is null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table if exists "city" cascade;`)
    this.addSql(`drop table if exists "province" cascade;`)
  }
}
