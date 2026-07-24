import type { Core } from '@strapi/strapi';

const minioPublicOrigin = new URL(
  process.env.MINIO_STRAPI_FILE_URL || 'http://localhost:9100/pet-shop-strapi',
).origin;

const config: Core.Config.Middlewares = [
  'strapi::logger',
  'strapi::errors',
  {
    name: 'strapi::security',
    config: {
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', minioPublicOrigin],
          'media-src': ["'self'", 'data:', 'blob:', minioPublicOrigin],
          upgradeInsecureRequests: null,
        },
      },
    },
  },
  'strapi::cors',
  'strapi::poweredBy',
  'strapi::query',
  'strapi::body',
  'strapi::session',
  'strapi::favicon',
  'strapi::public',
];

export default config;
