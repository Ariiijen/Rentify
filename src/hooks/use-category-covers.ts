import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { isCategory } from '@/domain/categories';
import type { Category } from '@/domain/categories';

export type CategoryCovers = Partial<Record<Category, string>>;

/**
 * The shop's own artwork for the category cards, where it has replaced the
 * bundled photos.
 *
 * Missing entries are the normal case rather than an error: a shop that
 * never uploads anything keeps the pictures that ship with the app, so this
 * hook has no error state and simply reports what it has.
 */
export function useCategoryCovers(): CategoryCovers {
  const [covers, setCovers] = useState<CategoryCovers>({});

  useEffect(() => {
    return onSnapshot(
      collection(db, 'categoryCovers'),
      (snapshot) => {
        const next: CategoryCovers = {};
        snapshot.docs.forEach((entry) => {
          const photoUrl = entry.data().photoUrl;
          if (isCategory(entry.id) && typeof photoUrl === 'string' && photoUrl) {
            next[entry.id] = photoUrl;
          }
        });
        setCovers(next);
      },
      (error) => {
        // The bundled artwork is already on screen, so there is nothing to
        // tell the customer about.
        console.error('Could not load category cover photos:', error);
      },
    );
  }, []);

  return covers;
}
