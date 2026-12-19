/**
 * Book A Fitting.
 *
 * Fittings are arranged by talking to the shop rather than through a separate
 * booking system, so this screen explains what to expect and hands over to
 * Messages with the request already started. The text is editable by an admin.
 */
import { router } from 'expo-router';

import { InfoPage } from '@/components/info-page';
import { Button } from '@/components/ui/Button';
import { useContentPage } from '@/hooks/use-content-page';

export default function BookAFittingScreen() {
  const { intro, sections } = useContentPage('book-a-fitting');

  return (
    <InfoPage
      intro={intro}
      sections={sections}
      footer={
        <Button
          title="Message the shop"
          icon="chatbubble-ellipses-outline"
          onPress={() => router.push({ pathname: '/messages', params: { about: 'a fitting' } })}
        />
      }
    />
  );
}
