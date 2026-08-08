#!/bin/sh
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  --set=medusa_user="$MEDUSA_DB_USER" --set=medusa_password="$MEDUSA_DB_PASSWORD" \
  --set=medusa_database="$MEDUSA_DATABASE_NAME" \
  --set=strapi_user="$STRAPI_DB_USER" --set=strapi_password="$STRAPI_DB_PASSWORD" \
  --set=strapi_database="$STRAPI_DATABASE_NAME" <<'EOSQL'
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'medusa_user', :'medusa_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'medusa_user')\gexec
SELECT format('ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'medusa_user', :'medusa_password')\gexec
SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'strapi_user', :'strapi_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'strapi_user')\gexec
SELECT format('ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'strapi_user', :'strapi_password')\gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'medusa_database', :'medusa_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'medusa_database')\gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'strapi_database', :'strapi_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'strapi_database')\gexec
SELECT format('ALTER DATABASE %I OWNER TO %I', :'medusa_database', :'medusa_user')\gexec
SELECT format('ALTER DATABASE %I OWNER TO %I', :'strapi_database', :'strapi_user')\gexec
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', :'medusa_database')\gexec
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', :'strapi_database')\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'medusa_database', :'medusa_user')\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'strapi_database', :'strapi_user')\gexec
EOSQL
