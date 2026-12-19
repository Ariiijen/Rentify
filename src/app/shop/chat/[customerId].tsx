/** The shop's half of a customer conversation. */
import { Stack, useLocalSearchParams } from 'expo-router';

import { ChatThread } from '@/components/chat-thread';
import { ErrorState } from '@/components/ui/ErrorState';

export default function ShopChatScreen() {
  const { customerId, name } = useLocalSearchParams<{ customerId?: string; name?: string }>();

  if (!customerId) {
    return (
      <ErrorState
        fullScreen
        title="Conversation not found"
        message="Open this chat from the inbox so we know which customer it belongs to."
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: name || 'Customer' }} />
      <ChatThread
        customerId={customerId}
        role="shop"
        senderName="Shop"
        emptyDescription="Start the conversation with a question or an update about their booking."
      />
    </>
  );
}
