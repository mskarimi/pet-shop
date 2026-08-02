#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  --set=medusa_user="$MEDUSA_DB_USER" --set=medusa_password="$MEDUSA_DB_PASSWORD" \
  --set=strapi_user="$STRAPI_DB_USER" --set=strapi_password="$STRAPI_DB_PASSWORD" <<'EOSQL'
CREATE USER :"medusa_user" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'medusa_password';
CREATE DATABASE "pet-shop-medusa" OWNER :"medusa_user";
CREATE USER :"strapi_user" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'strapi_password';
CREATE DATABASE "pet-shop-strapi" OWNER :"strapi_user";
REVOKE CONNECT ON DATABASE "pet-shop-medusa" FROM PUBLIC;
REVOKE CONNECT ON DATABASE "pet-shop-strapi" FROM PUBLIC;
GRANT CONNECT ON DATABASE "pet-shop-medusa" TO :"medusa_user";
GRANT CONNECT ON DATABASE "pet-shop-strapi" TO :"strapi_user";
EOSQL
