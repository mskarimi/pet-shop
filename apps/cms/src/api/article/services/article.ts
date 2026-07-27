/**
 * article service.
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreService('api::article.article', ({ strapi }) => ({
  /**
   * Updates only published rows in one SQL statement.  Do not replace this with
   * an entity read/update pair: concurrent detail-page requests would lose views.
   */
  async incrementPublishedView(documentId: string): Promise<boolean> {
    const changed = await strapi.db.connection('articles')
      .where('document_id', documentId)
      .whereNotNull('published_at')
      .increment('view_count', 1);

    return Number(changed) > 0;
  },
}));
