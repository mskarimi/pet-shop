'use strict';

async function main() {
  const { compileStrapi, createStrapi } = require('@strapi/strapi');
  const appContext = await compileStrapi();
  const app = await createStrapi(appContext).load();

  console.log('Strapi database migrations completed.');
  await app.destroy();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
