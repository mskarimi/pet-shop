import type { Core } from "@strapi/strapi";

const PUBLIC_ROLE_UID = "plugin::users-permissions.role";
const PUBLIC_PERMISSION_UID = "plugin::users-permissions.permission";

const REQUIRED_PUBLIC_CONTENT_ACTIONS = [
  "api::article.article.find",
  "api::article.article.findOne",
  "api::category.category.find",
  "api::category.category.findOne",
  "api::home-page.home-page.find",
  "api::shipping-page.shipping-page.find",
  "api::return-page.return-page.find",
  "api::faq.faq.find",
] as const;

export type PublicContentPermissionReconciliation = {
  created: number;
  reused: number;
};

/**
 * Ensures approved anonymous read actions without replacing the Public role's
 * complete permission set. The users-permissions role service's update method
 * removes actions not present in its input, so it is intentionally not used.
 */
export async function reconcilePublicContentPermissions(
  strapi: Core.Strapi,
): Promise<PublicContentPermissionReconciliation> {
  const publicRole = await strapi.db.query(PUBLIC_ROLE_UID).findOne({
    where: { type: "public" },
  });

  if (!publicRole) {
    throw new Error(
      "Public role is required to reconcile anonymous content permissions.",
    );
  }

  const publicPermissions = await strapi
    .plugin("users-permissions")
    .service("permission")
    .findPublicPermissions();
  const existingActions = new Set(
    publicPermissions.map(({ action }) => action),
  );

  let created = 0;
  let reused = 0;

  for (const action of REQUIRED_PUBLIC_CONTENT_ACTIONS) {
    if (existingActions.has(action)) {
      reused += 1;
      continue;
    }

    await strapi.db.query(PUBLIC_PERMISSION_UID).create({
      data: {
        action,
        role: publicRole.id,
      },
    });
    existingActions.add(action);
    created += 1;
  }

  return { created, reused };
}
