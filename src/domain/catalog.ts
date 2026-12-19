/**
 * What counts as being in the catalog.
 *
 * An archived piece is kept rather than deleted, so the bookings and sales
 * figures that reference it keep their history, but it must not appear
 * anywhere a piece can be chosen to rent. Every such list filters through
 * `isListed`, so a new surface cannot forget the rule in its own way.
 */
import type { Item } from '@/types';

export function isListed(item: Pick<Item, 'archived'>): boolean {
  return item.archived !== true;
}
