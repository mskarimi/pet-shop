#!/bin/sh
set -eu

mc alias set private-minio http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing "private-minio/$MINIO_MEDUSA_BUCKET"
mc mb --ignore-existing "private-minio/$MINIO_STRAPI_BUCKET"
mc admin user add private-minio "$MINIO_MEDUSA_ACCESS_KEY" "$MINIO_MEDUSA_SECRET_KEY" >/dev/null
mc admin user add private-minio "$MINIO_STRAPI_ACCESS_KEY" "$MINIO_STRAPI_SECRET_KEY" >/dev/null

cat >/tmp/medusa-policy.json <<POLICY
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:AbortMultipartUpload","s3:ListMultipartUploadParts"],"Resource":["arn:aws:s3:::$MINIO_MEDUSA_BUCKET/*"]},{"Effect":"Allow","Action":["s3:ListBucket","s3:GetBucketLocation","s3:ListBucketMultipartUploads"],"Resource":["arn:aws:s3:::$MINIO_MEDUSA_BUCKET"]}]}
POLICY
cat >/tmp/strapi-policy.json <<POLICY
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:AbortMultipartUpload","s3:ListMultipartUploadParts"],"Resource":["arn:aws:s3:::$MINIO_STRAPI_BUCKET/*"]},{"Effect":"Allow","Action":["s3:ListBucket","s3:GetBucketLocation","s3:ListBucketMultipartUploads"],"Resource":["arn:aws:s3:::$MINIO_STRAPI_BUCKET"]}]}
POLICY

mc admin policy create private-minio pet-shop-medusa-app /tmp/medusa-policy.json || mc admin policy update private-minio pet-shop-medusa-app /tmp/medusa-policy.json
mc admin policy create private-minio pet-shop-strapi-app /tmp/strapi-policy.json || mc admin policy update private-minio pet-shop-strapi-app /tmp/strapi-policy.json
mc admin policy attach private-minio pet-shop-medusa-app --user "$MINIO_MEDUSA_ACCESS_KEY"
mc admin policy attach private-minio pet-shop-strapi-app --user "$MINIO_STRAPI_ACCESS_KEY"
mc anonymous set download "private-minio/$MINIO_MEDUSA_BUCKET"
mc anonymous set download "private-minio/$MINIO_STRAPI_BUCKET"
mc ls "private-minio/$MINIO_MEDUSA_BUCKET" >/dev/null
mc ls "private-minio/$MINIO_STRAPI_BUCKET" >/dev/null
mc alias set medusa-app http://minio:9000 "$MINIO_MEDUSA_ACCESS_KEY" "$MINIO_MEDUSA_SECRET_KEY" >/dev/null
mc alias set strapi-app http://minio:9000 "$MINIO_STRAPI_ACCESS_KEY" "$MINIO_STRAPI_SECRET_KEY" >/dev/null
mc ls "medusa-app/$MINIO_MEDUSA_BUCKET" >/dev/null
mc ls "strapi-app/$MINIO_STRAPI_BUCKET" >/dev/null
! mc ls "medusa-app/$MINIO_STRAPI_BUCKET" >/dev/null 2>&1
! mc ls "strapi-app/$MINIO_MEDUSA_BUCKET" >/dev/null 2>&1
