/**
 *  article controller
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreController('api::article.article', ({ strapi }) => ({
  async incrementView(ctx) {
    const { documentId } = ctx.params;
    const secret = process.env.STRAPI_VIEW_INCREMENT_SECRET;
    if (
      !secret ||
      ctx.get('x-strapi-view-increment-secret') !== secret ||
      typeof documentId !== 'string' ||
      !documentId.trim()
    ) {
      return ctx.notFound();
    }

    const incremented = await strapi
      .service('api::article.article')
      .incrementPublishedView(documentId);

    if (!incremented) return ctx.notFound();
    ctx.status = 204;
  },
}));
