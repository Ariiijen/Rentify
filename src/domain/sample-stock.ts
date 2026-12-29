/**
 * A starting collection for the shop, written from the Inventory screen.
 *
 * The pieces are real enough to demonstrate browsing, filtering and booking:
 * priced per day in pesos, sized, and broken into the parts staff tick off at
 * the counter. Photos are deliberately left empty, because the shop adds its
 * own from the Add item form and they live in the document as data URLs.
 */
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';

import { db } from '../../firebaseConfig';
import type { Category } from '@/domain/categories';

interface SampleItem {
  name: string;
  type: Category;
  /** Pesos per day. */
  price: number;
  deposit: number;
  /** What the whole set costs to replace if a piece does not come back. */
  replacementPrice: number;
  sizes: string[];
  color: string;
  setPieces: string[];
}

export const SAMPLE_STOCK: SampleItem[] = [
  {
    name: 'Champagne Satin Ball Gown',
    type: 'Gown',
    price: 1800,
    deposit: 2500,
    replacementPrice: 12000,
    sizes: ['S', 'M', 'L'],
    color: 'Champagne',
    setPieces: ['Gown', 'Petticoat'],
  },
  {
    name: 'Emerald Mermaid Evening Gown',
    type: 'Gown',
    price: 2200,
    deposit: 3000,
    replacementPrice: 15000,
    sizes: ['S', 'M'],
    color: 'Emerald green',
    setPieces: ['Gown'],
  },
  {
    name: 'Blush Tulle Debut Gown',
    type: 'Gown',
    price: 2000,
    deposit: 2800,
    replacementPrice: 14000,
    sizes: ['XS', 'S', 'M'],
    color: 'Blush pink',
    setPieces: ['Gown', 'Petticoat', 'Tiara'],
  },
  {
    name: 'Midnight Blue A-Line Gown',
    type: 'Gown',
    price: 1500,
    deposit: 2000,
    replacementPrice: 10000,
    sizes: ['M', 'L', 'XL'],
    color: 'Midnight blue',
    setPieces: ['Gown'],
  },
  {
    name: 'Charcoal Three-Piece Suit',
    type: 'Formal Wear',
    price: 1200,
    deposit: 1800,
    replacementPrice: 9000,
    sizes: ['M', 'L', 'XL'],
    color: 'Charcoal',
    setPieces: ['Jacket', 'Trousers', 'Waistcoat'],
  },
  {
    name: 'Black Tuxedo with Bow Tie',
    type: 'Formal Wear',
    price: 1400,
    deposit: 2000,
    replacementPrice: 11000,
    sizes: ['S', 'M', 'L'],
    color: 'Black',
    setPieces: ['Jacket', 'Trousers', 'Bow tie', 'Cummerbund'],
  },
  {
    name: 'Burgundy Cocktail Dress',
    type: 'Formal Wear',
    price: 900,
    deposit: 1200,
    replacementPrice: 6000,
    sizes: ['XS', 'S', 'M'],
    color: 'Burgundy',
    setPieces: ['Dress', 'Sash'],
  },
  {
    name: 'Ivory Linen Suit',
    type: 'Formal Wear',
    price: 1100,
    deposit: 1500,
    replacementPrice: 8000,
    sizes: ['M', 'L'],
    color: 'Ivory',
    setPieces: ['Jacket', 'Trousers'],
  },
  {
    name: 'Victorian Era Stage Costume',
    type: 'Costume',
    price: 750,
    deposit: 1000,
    replacementPrice: 5500,
    sizes: ['S', 'M', 'L'],
    color: 'Wine',
    setPieces: ['Bodice', 'Skirt', 'Gloves'],
  },
  {
    name: 'Renaissance Princess Costume',
    type: 'Costume',
    price: 700,
    deposit: 900,
    replacementPrice: 4500,
    sizes: ['XS', 'S', 'M'],
    color: 'Lavender',
    setPieces: ['Dress', 'Headpiece'],
  },
  {
    name: 'Superhero Cape Set',
    type: 'Costume',
    price: 450,
    deposit: 600,
    replacementPrice: 2500,
    sizes: ['Free size'],
    color: 'Red',
    setPieces: ['Bodysuit', 'Cape', 'Mask'],
  },
  {
    name: 'Sinulog Festival Dancer Costume',
    type: 'Costume',
    price: 850,
    deposit: 1100,
    replacementPrice: 6000,
    sizes: ['S', 'M', 'L'],
    color: 'Multicolour',
    setPieces: ['Headdress', 'Top', 'Skirt'],
  },
  {
    name: 'Piña Silk Barong Tagalog',
    type: 'Barong',
    price: 1300,
    deposit: 1800,
    replacementPrice: 10000,
    sizes: ['M', 'L', 'XL'],
    color: 'Ecru',
    setPieces: ['Barong', 'Camisa de chino'],
  },
  {
    name: 'Jusi Barong with Hand Embroidery',
    type: 'Barong',
    price: 1000,
    deposit: 1400,
    replacementPrice: 7500,
    sizes: ['S', 'M', 'L'],
    color: 'Cream',
    setPieces: ['Barong', 'Camisa de chino'],
  },
  {
    name: 'Modern Slim-Fit Barong',
    type: 'Barong',
    price: 900,
    deposit: 1200,
    replacementPrice: 6500,
    sizes: ['S', 'M', 'L'],
    color: 'White',
    setPieces: ['Barong'],
  },
  {
    name: 'Filipiniana Terno Dress',
    type: 'Barong',
    price: 1600,
    deposit: 2200,
    replacementPrice: 11000,
    sizes: ['S', 'M'],
    color: 'Dusty rose',
    setPieces: ['Terno', 'Shawl'],
  },
];

/**
 * Writes whichever sample pieces the shop does not already have.
 *
 * Matching on name means this can be run twice without doubling the
 * collection, and that a piece the shop has since renamed or priced itself is
 * left alone.
 */
export async function addSampleStock(shopId: string, existingNames: string[]) {
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  const missing = SAMPLE_STOCK.filter((item) => !taken.has(item.name.toLowerCase()));

  if (missing.length > 0) {
    const batch = writeBatch(db);
    missing.forEach((item) => {
      batch.set(doc(collection(db, 'items')), {
        shopId,
        name: item.name,
        type: item.type,
        price: item.price,
        deposit: item.deposit,
        replacementPrice: item.replacementPrice,
        size: item.sizes[0],
        sizes: item.sizes,
        color: item.color,
        setPieces: item.setPieces,
        // The shop adds its own photos; both fields stay in step either way.
        photoUrl: '',
        photoUrls: [],
        status: 'available',
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }

  return { added: missing.length, skipped: SAMPLE_STOCK.length - missing.length };
}
