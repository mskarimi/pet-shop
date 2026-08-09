import type { Core } from '@strapi/strapi';

const PUBLIC_ROLE_UID = 'plugin::users-permissions.role';
const PUBLIC_PERMISSION_UID = 'plugin::users-permissions.permission';

const REQUIRED_PUBLIC_BLOG_ACTIONS = [
  'api::article.article.find',
  'api::article.article.findOne',
  'api::category.category.find',
  'api::category.category.findOne',
] as const;

export type PublicBlogPermissionReconciliation = {
  created: number;
  reused: number;
};

/**
 * Ensures the anonymous blog read contract without replacing the Public role's
 * complete permission set. The users-permissions role service's update method
 * removes actions not present in its input, so it is intentionally not used.
 */
export async function reconcilePublicBlogPermissions(
  strapi: Core.Strapi
): Promise<PublicBlogPermissionReconciliation> {
  const publicRole = await strapi.db.query(PUBLIC_ROLE_UID).findOne({
    where: { type: 'public' },
  });

  if (!publicRole) {
    throw new Error('Public role is required to reconcile anonymous blog permissions.');
  }

  const publicPermissions = await strapi
    .plugin('users-permissions')
    .service('permission')
    .findPublicPermissions();
  const existingActions = new Set(publicPermissions.map(({ action }) => action));

  let created = 0;
  let reused = 0;

  for (const action of REQUIRED_PUBLIC_BLOG_ACTIONS) {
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
