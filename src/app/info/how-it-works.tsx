/** How renting with Rentify works, start to finish. Editable by an admin. */
import { router } from 'expo-router';
import type { Href } from 'expo-router';

import { InfoPage } from '@/components/info-page';
import { Button } from '@/components/ui/Button';
import { useContentPage } from '@/hooks/use-content-page';

export default function HowItWorksScreen() {
  const { intro, sections } = useContentPage('how-it-works');

  return (
    <InfoPage
      intro={intro}
      sections={sections}
      footer={
        <Button
          title="Start browsing"
          icon="arrow-forward"
          onPress={() => router.push('/(tabs)/(customer)/browse' as Href)}
        />
      }
    />
  );
}
