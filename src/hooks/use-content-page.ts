/**
 * Reads an admin-editable help page, falling back to the copy built into the
 * app. Never surfaces an error: a help screen that cannot reach Firestore
 * should still show its text rather than an apology.
 */
import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import { DEFAULT_CONTENT, resolveContent } from '@/domain/content';
import type { ContentPageId } from '@/domain/content';
import type { ContentPage, ContentSection } from '@/types';

interface LoadedPage {
  intro: string;
  sections: ContentSection[];
}

export function useContentPage(pageId: ContentPageId): LoadedPage {
  // Keyed by page id so switching pages falls straight back to the built-in
  // copy rather than briefly showing the previous page's text.
  const [saved, setSaved] = useState<Partial<Record<ContentPageId, LoadedPage>>>({});

  useEffect(() => {
    return onSnapshot(
      doc(db, 'content', pageId),
      (snapshot) => {
        const page = resolveContent(pageId, snapshot.data() as Partial<ContentPage> | undefined);
        setSaved((current) => ({ ...current, [pageId]: page }));
      },
      (error) => {
        console.error(`Could not load the "${pageId}" help page:`, error);
      },
    );
  }, [pageId]);

  return saved[pageId] ?? DEFAULT_CONTENT[pageId];
}
