/**
 * Frequently asked questions. The text is editable by an admin in content
 * management; `src/domain/content.ts` holds the version shipped with the app.
 */
import { InfoPage } from '@/components/info-page';
import { useContentPage } from '@/hooks/use-content-page';

export default function FaqScreen() {
  const { intro, sections } = useContentPage('faq');
  return <InfoPage intro={intro} sections={sections} />;
}
