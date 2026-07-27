/**
 * article router.
 */

import { factories } from '@strapi/strapi';

const coreRouter = factories.createCoreRouter('api::article.article');
const coreRoutes =
  typeof coreRouter.routes === 'function' ? coreRouter.routes() : coreRouter.routes;

export default {
  routes: [
    {
      method: 'POST',
      path: '/articles/:documentId/view',
      handler: 'article.incrementView',
      config: { auth: false },
    },
    ...coreRoutes,
  ],
};
