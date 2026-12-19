/**
 * The text of the help pages.
 *
 * Each page ships with the copy below and an admin can replace it from
 * content management. The built-in version is the fallback, so the screens
 * read correctly before anyone has edited them and keep reading correctly if
 * Firestore is unreachable.
 */
import { RETURN_GRACE_DAYS } from '@/domain/rules';
import type { ContentPage, ContentSection } from '@/types';

export const CONTENT_PAGE_IDS = ['faq', 'how-it-works', 'book-a-fitting'] as const;

export type ContentPageId = (typeof CONTENT_PAGE_IDS)[number];

export const CONTENT_PAGE_TITLES: Record<ContentPageId, string> = {
  faq: 'FAQ',
  'how-it-works': 'How it works',
  'book-a-fitting': 'Book a fitting',
};

interface DefaultPage {
  intro: string;
  sections: ContentSection[];
}

/**
 * The answers describe how Rentify actually behaves, so they have to be kept
 * in step with the rules in `src/domain/rules.ts` if those ever change.
 */
export const DEFAULT_CONTENT: Record<ContentPageId, DefaultPage> = {
  faq: {
    intro:
      'The questions the shop is asked most, answered. If yours is not here, send a message and someone will get back to you.',
    sections: [
      {
        heading: 'How long can I keep a piece?',
        body: 'You choose the pickup and return dates yourself when you book. Rental days are counted inclusively, so picking up and returning on the same day is one day.',
      },
      {
        heading: 'Why can I not book certain dates?',
        body: 'A piece is held for a cleaning period after every rental, so it needs a day or two back on the rack before the next customer. Dates that are already booked, or still in cleaning, are hidden when you filter by date.',
      },
      {
        heading: 'What is the deposit for?',
        body: 'The deposit covers damage or a piece that does not come back. It is held, not spent, and it is returned to you once the shop has checked the piece in. It is never counted as part of what you paid.',
      },
      {
        heading: 'What happens if I return late?',
        body: `You have ${RETURN_GRACE_DAYS} days after your return date to bring the piece back without paying anything extra. After that a late fee is charged for each further day. The rate depends on the clothing type and is shown on the item page and on your booking before you confirm, so there are no surprises.`,
      },
      {
        heading: 'Can I cancel?',
        body: 'Yes, while the booking is still pending or confirmed. Cancelling releases the dates you were holding so another customer can take them. Once a piece has been picked up it can no longer be cancelled.',
      },
      {
        heading: 'How do I know my size will fit?',
        body: 'Save your measurements in your profile and the shop can advise you before you book. You can also book a fitting and try the piece on in store.',
      },
      {
        heading: 'Who do I contact about a booking?',
        body: 'Use the Message shop button on My Bookings, or Messages in your profile. The shop sees which booking you are asking about.',
      },
    ],
  },
  'how-it-works': {
    intro: 'Renting a piece takes seven steps, and the shop handles most of them.',
    sections: [
      {
        heading: 'Browse and filter',
        body: 'Search the catalog or pick a category, then narrow it down by size, colour, price or the dates you need. Filtering by date hides anything already booked, so what you see is genuinely available.',
      },
      {
        heading: 'Check the piece',
        body: 'Each item lists its daily rate, deposit, the pieces that make up the set, and the late-fee rule for its clothing type. Add it to your cart when you are happy.',
      },
      {
        heading: 'Request your dates',
        body: 'Choose your pickup and return dates and send the request. Your dates are held straight away, so nobody else can take them while the shop reviews it.',
      },
      {
        heading: 'The shop confirms',
        body: 'An attendant confirms or declines your request. If it is declined you will see the reason on My Bookings, and the dates are released.',
      },
      {
        heading: 'Pick up',
        body: 'Collect in store, or arrange delivery if that is your saved preference. Staff check off every piece in the set with you and take the deposit.',
      },
      {
        heading: 'Wear it',
        body: 'My Bookings shows how many days you have left and the exact return date.',
      },
      {
        heading: 'Return and get your deposit back',
        body: `Bring everything back by the return date. Staff check the pieces in, release your deposit, and the rental closes. You have ${RETURN_GRACE_DAYS} days of grace after the return date; past that, the daily late fee is added.`,
      },
    ],
  },
  'book-a-fitting': {
    intro: 'Fittings are arranged directly with the shop so an attendant can be there to help you.',
    sections: [
      {
        heading: 'What a fitting is for',
        body: 'Trying a piece on before you commit to the dates. It is the surest way to know a gown or barong sits the way you want, especially for a wedding or a graduation.',
      },
      {
        heading: 'Bring your measurements',
        body: 'Save your height, chest or bust, waist and hips in your profile first. The shop can then pull the right sizes before you arrive instead of while you wait.',
      },
      {
        heading: 'Booking a slot',
        body: 'Send the shop a message with the pieces you would like to try and two or three times that suit you. An attendant will confirm a slot and set the pieces aside.',
      },
      {
        heading: 'A fitting does not hold your dates',
        body: 'Trying something on does not reserve it. If you want the dates held, place the booking as well — you can still cancel it while it is pending or confirmed.',
      },
    ],
  },
};

/**
 * Reads a saved page into a usable shape, falling back field by field.
 *
 * A half-filled document should not blank a screen, so an empty intro or an
 * empty section list each fall back on their own.
 */
export function resolveContent(
  pageId: ContentPageId,
  saved: Partial<ContentPage> | null | undefined,
): DefaultPage {
  const fallback = DEFAULT_CONTENT[pageId];
  const sections = Array.isArray(saved?.sections)
    ? saved.sections.filter(
        (section): section is ContentSection =>
          Boolean(section) && typeof section.heading === 'string' && typeof section.body === 'string',
      )
    : [];
  return {
    intro: saved?.intro?.trim() ? saved.intro : fallback.intro,
    sections: sections.length > 0 ? sections : fallback.sections,
  };
}
