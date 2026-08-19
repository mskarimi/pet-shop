import type { Core } from "@strapi/strapi";
import { reconcilePublicContentPermissions } from "./bootstrap/reconcile-public-content-permissions";

export default {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register(/* { strapi }: { strapi: Core.Strapi } */) {},

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  async bootstrap({ strapi }: { strapi: Core.Strapi }) {
    const { created, reused } = await reconcilePublicContentPermissions(strapi);
    strapi.log.info(
      `[public-content-permissions] reconciliation complete: created=${created}, reused=${reused}`,
    );
  },
};
