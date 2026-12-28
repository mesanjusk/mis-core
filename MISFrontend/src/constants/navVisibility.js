import { isRoleAllowed } from './roles';

/**
 * Whether one menu entry is shown, for every navigation surface.
 *
 * The desktop dropdowns, the left rail and the mobile menu each used to decide
 * this for themselves, which is how a link ended up visible on one surface and
 * missing on another — and how the menus drifted away from what the routes
 * actually allowed. One function now answers it for all of them, and it asks
 * the same `isRoleAllowed` the route guards ask.
 *
 * Two things can hide an entry:
 *   1. the user's role does not cover it;
 *   2. an admin restricted them to certain sidebar groups.
 */
export function isNavItemVisible(item, { roleKey, allowedGroups = [] }) {
  if (!isRoleAllowed(item.roles, roleKey)) return false;

  // An empty allowlist means "no restriction", not "nothing allowed".
  if (allowedGroups.length && item.groupLabel && !allowedGroups.includes(item.groupLabel)) {
    return false;
  }

  return true;
}

/** Filter a section's items, preserving their order. */
export function visibleSectionItems(items, context) {
  return items.filter((item) => isNavItemVisible(item, context));
}
