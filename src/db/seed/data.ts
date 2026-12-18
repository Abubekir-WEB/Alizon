import type { SizeUnit } from '../../lib/units.ts';

// SAMPLE catalog for the dev and test databases (Milestone 1). Prices are
// placeholders, not real Jimma prices. The Amharic (am) and Afaan Oromoo (om)
// names and descriptions are drafts: the seed stores them with
// needs_review = true until a native speaker approves them.

export type Translated = { en: string; am: string; om: string };

export type SeedCategory = { slug: string; names: Translated };

export type SeedProduct = {
  slug: string;
  category: string;
  names: Translated;
  descriptions?: Translated;
  /** Pack size in grams, millilitres or pieces. */
  size: number;
  unit: SizeUnit;
  priceSantim: number;
  oldPriceSantim?: number;
  /** Packs in stock; leave out when stock is not counted. */
  stock?: number;
  /** Extra search words: Latin spellings of Amharic names, English synonyms. */
  aliases?: string;
};

export const SEED_CATEGORIES: SeedCategory[] = [
  { slug: 'vegetables', names: { en: 'Vegetables', am: 'አትክልት', om: 'Kuduraa' } },
  { slug: 'fruits', names: { en: 'Fruits', am: 'ፍራፍሬ', om: 'Muduraa' } },
  { slug: 'grains-flour', names: { en: 'Grains & flour', am: 'እህልና ዱቄት', om: 'Midhaanii fi daakuu' } },
  { slug: 'spices', names: { en: 'Spices', am: 'ቅመማ ቅመም', om: "Mi'eessituu" } },
  {
    slug: 'oil-sugar-salt',
    names: { en: 'Oil, sugar & salt', am: 'ዘይት፣ ስኳርና ጨው', om: 'Zayita, sukkaara fi soogidda' },
  },
  { slug: 'dairy-eggs', names: { en: 'Dairy & eggs', am: 'የወተት ተዋጽኦና እንቁላል', om: 'Aannanii fi hanqaaquu' } },
  { slug: 'bread-injera', names: { en: 'Bread & injera', am: 'ዳቦና እንጀራ', om: 'Daabboo fi biddeena' } },
  { slug: 'coffee-tea', names: { en: 'Coffee & tea', am: 'ቡናና ሻይ', om: 'Buna fi shaayii' } },
  { slug: 'drinks', names: { en: 'Drinks', am: 'መጠጦች', om: 'Dhugaatii' } },
  {
    slug: 'household',
    names: { en: 'Household & cleaning', am: 'የቤትና የጽዳት ዕቃዎች', om: 'Meeshaalee manaa fi qulqullinaa' },
  },
];

const teff: Translated = {
  en: 'Clean white teff for soft injera.',
  am: 'ለለስላሳ እንጀራ የሚሆን ንጹሕ ነጭ ጤፍ።',
  om: "Xaafii adii qulqulluu, biddeena laafaaf ta'u.",
};

export const SEED_PRODUCTS: SeedProduct[] = [
  // Vegetables
  { slug: 'red-onions-1kg', category: 'vegetables', names: { en: 'Red onions', am: 'ቀይ ሽንኩርት', om: 'Qullubbii diimaa' }, size: 1000, unit: 'g', priceSantim: 9500, aliases: 'shinkurt, key shinkurt, onion' },
  { slug: 'tomatoes-1kg', category: 'vegetables', names: { en: 'Tomatoes', am: 'ቲማቲም', om: 'Timaatimii' }, size: 1000, unit: 'g', priceSantim: 8000, aliases: 'timatim, tomato' },
  { slug: 'potatoes-1kg', category: 'vegetables', names: { en: 'Potatoes', am: 'ድንች', om: 'Dinnicha' }, size: 1000, unit: 'g', priceSantim: 6000, aliases: 'dinich, potato' },
  { slug: 'garlic-250g', category: 'vegetables', names: { en: 'Garlic', am: 'ነጭ ሽንኩርት', om: 'Qullubbii adii' }, size: 250, unit: 'g', priceSantim: 7500, aliases: 'nech shinkurt' },
  { slug: 'green-chilies-250g', category: 'vegetables', names: { en: 'Green chilies', am: 'ቃሪያ', om: 'Barbaree magariisa' }, size: 250, unit: 'g', priceSantim: 4000, aliases: 'karia, qaria, chili, pepper' },
  { slug: 'cabbage-1', category: 'vegetables', names: { en: 'Cabbage', am: 'ጥቅል ጎመን', om: 'Raafuu' }, size: 1, unit: 'piece', priceSantim: 4500, aliases: 'tikil gomen, gomen' },
  { slug: 'carrots-1kg', category: 'vegetables', names: { en: 'Carrots', am: 'ካሮት', om: 'Kaarotii' }, size: 1000, unit: 'g', priceSantim: 7000, aliases: 'karot, carrot' },

  // Fruits
  { slug: 'bananas-1kg', category: 'fruits', names: { en: 'Bananas', am: 'ሙዝ', om: 'Muuzii' }, size: 1000, unit: 'g', priceSantim: 7000, aliases: 'muz, banana' },
  { slug: 'avocados-1kg', category: 'fruits', names: { en: 'Avocados', am: 'አቡካዶ', om: 'Avokaadoo' }, size: 1000, unit: 'g', priceSantim: 9000, aliases: 'abukado, avocado, አቮካዶ' },
  { slug: 'mangoes-1kg', category: 'fruits', names: { en: 'Mangoes', am: 'ማንጎ', om: 'Maangoo' }, size: 1000, unit: 'g', priceSantim: 12000, aliases: 'mango' },
  { slug: 'oranges-1kg', category: 'fruits', names: { en: 'Oranges', am: 'ብርቱካን', om: 'Burtukaana' }, size: 1000, unit: 'g', priceSantim: 11000, aliases: 'birtukan, orange' },
  { slug: 'papaya-1', category: 'fruits', names: { en: 'Papaya', am: 'ፓፓያ', om: 'Paappaayaa' }, size: 1, unit: 'piece', priceSantim: 6000, aliases: 'papaya' },

  // Grains & flour (one card per pack size: teff comes in 1 kg and 5 kg)
  { slug: 'white-teff-1kg', category: 'grains-flour', names: { en: 'White teff', am: 'ነጭ ጤፍ', om: 'Xaafii adii' }, descriptions: teff, size: 1000, unit: 'g', priceSantim: 19000, aliases: 'tef, teff, nech tef, taafii' },
  { slug: 'white-teff-5kg', category: 'grains-flour', names: { en: 'White teff', am: 'ነጭ ጤፍ', om: 'Xaafii adii' }, descriptions: teff, size: 5000, unit: 'g', priceSantim: 92000, oldPriceSantim: 95000, aliases: 'tef, teff, nech tef, taafii' },
  { slug: 'red-teff-1kg', category: 'grains-flour', names: { en: 'Red teff', am: 'ቀይ ጤፍ', om: 'Xaafii diimaa' }, size: 1000, unit: 'g', priceSantim: 16000, aliases: 'tef, teff, key tef, taafii' },
  { slug: 'wheat-flour-1kg', category: 'grains-flour', names: { en: 'Wheat flour', am: 'የስንዴ ዱቄት', om: 'Daakuu qamadii' }, size: 1000, unit: 'g', priceSantim: 11000, aliases: 'duket, sinde, flour' },
  { slug: 'red-lentils-1kg', category: 'grains-flour', names: { en: 'Red lentils', am: 'ቀይ ምስር', om: 'Misira diimaa' }, size: 1000, unit: 'g', priceSantim: 18000, aliases: 'misir, lentils' },
  { slug: 'shiro-powder-500g', category: 'grains-flour', names: { en: 'Shiro powder', am: 'ሽሮ', om: 'Shiroo' }, size: 500, unit: 'g', priceSantim: 12000, aliases: 'shiro, chickpea flour' },
  { slug: 'rice-1kg', category: 'grains-flour', names: { en: 'Rice', am: 'ሩዝ', om: 'Ruuzii' }, size: 1000, unit: 'g', priceSantim: 15000, aliases: 'ruz' },
  { slug: 'pasta-500g', category: 'grains-flour', names: { en: 'Pasta', am: 'ፓስታ', om: 'Paastaa' }, size: 500, unit: 'g', priceSantim: 6500, aliases: 'pasta, spaghetti' },

  // Spices
  {
    slug: 'berbere-500g', category: 'spices', names: { en: 'Berbere', am: 'በርበሬ', om: 'Barbaree' },
    descriptions: { en: 'Ground red pepper spice mix for wot.', am: 'ለወጥ የሚሆን የተፈጨ የበርበሬ ቅመም።', om: "Mi'eessituu barbaree daakame, ittoof ta'u." },
    size: 500, unit: 'g', priceSantim: 25000, aliases: 'berbere, chili powder',
  },
  { slug: 'mitmita-250g', category: 'spices', names: { en: 'Mitmita', am: 'ሚጥሚጣ', om: 'Mixmixaa' }, size: 250, unit: 'g', priceSantim: 15000, aliases: 'mitmita' },
  { slug: 'turmeric-250g', category: 'spices', names: { en: 'Turmeric', am: 'እርድ', om: 'Irdii' }, size: 250, unit: 'g', priceSantim: 8000, aliases: 'ird, turmeric' },
  { slug: 'korerima-100g', category: 'spices', names: { en: 'Ethiopian cardamom', am: 'ኮረሪማ', om: 'Korarimaa' }, size: 100, unit: 'g', priceSantim: 9000, aliases: 'korerima, cardamom' },
  { slug: 'ginger-250g', category: 'spices', names: { en: 'Ginger', am: 'ዝንጅብል', om: 'Jinjibilaa' }, size: 250, unit: 'g', priceSantim: 6000, aliases: 'zinjibil, ginger' },

  // Oil, sugar & salt
  { slug: 'sunflower-oil-1l', category: 'oil-sugar-salt', names: { en: 'Sunflower oil', am: 'የሱፍ ዘይት', om: 'Zayita suufii' }, size: 1000, unit: 'ml', priceSantim: 22000, stock: 24, aliases: 'zeyt, oil' },
  { slug: 'sunflower-oil-5l', category: 'oil-sugar-salt', names: { en: 'Sunflower oil', am: 'የሱፍ ዘይት', om: 'Zayita suufii' }, size: 5000, unit: 'ml', priceSantim: 105000, oldPriceSantim: 112000, stock: 8, aliases: 'zeyt, oil' },
  { slug: 'sugar-1kg', category: 'oil-sugar-salt', names: { en: 'Sugar', am: 'ስኳር', om: 'Sukkaara' }, size: 1000, unit: 'g', priceSantim: 14000, aliases: 'sukar' },
  { slug: 'salt-1kg', category: 'oil-sugar-salt', names: { en: 'Salt', am: 'ጨው', om: 'Soogidda' }, size: 1000, unit: 'g', priceSantim: 3000, aliases: 'chew' },

  // Dairy & eggs
  { slug: 'fresh-milk-1l', category: 'dairy-eggs', names: { en: 'Fresh milk', am: 'ወተት', om: 'Aannan' }, size: 1000, unit: 'ml', priceSantim: 9000, aliases: 'wetet, milk' },
  { slug: 'eggs-12', category: 'dairy-eggs', names: { en: 'Eggs', am: 'እንቁላል', om: 'Hanqaaquu' }, size: 12, unit: 'piece', priceSantim: 16000, stock: 40, aliases: 'enkulal, egg' },
  { slug: 'eggs-30', category: 'dairy-eggs', names: { en: 'Eggs', am: 'እንቁላል', om: 'Hanqaaquu' }, size: 30, unit: 'piece', priceSantim: 39000, stock: 15, aliases: 'enkulal, egg' },
  { slug: 'ayib-500g', category: 'dairy-eggs', names: { en: 'Fresh cheese (ayib)', am: 'አይብ', om: 'Baaduu' }, size: 500, unit: 'g', priceSantim: 14000, aliases: 'ayib, cottage cheese' },
  { slug: 'yogurt-500ml', category: 'dairy-eggs', names: { en: 'Yogurt', am: 'እርጎ', om: 'Itittuu' }, size: 500, unit: 'ml', priceSantim: 8000, aliases: 'ergo, yoghurt' },
  { slug: 'spiced-butter-500g', category: 'dairy-eggs', names: { en: 'Spiced butter (kibbeh)', am: 'ንጥር ቅቤ', om: "Dhadhaa mi'eeffame" }, size: 500, unit: 'g', priceSantim: 45000, aliases: 'kibe, kibbeh, niter kibbeh, nitir kibe' },

  // Bread & injera
  {
    slug: 'injera-5', category: 'bread-injera', names: { en: 'Injera', am: 'እንጀራ', om: 'Biddeena' },
    descriptions: { en: 'Fresh teff injera, baked every morning.', am: 'በየጠዋቱ የሚጋገር ትኩስ የጤፍ እንጀራ።', om: 'Biddeena xaafii haaraa, ganama ganama tolfamu.' },
    size: 5, unit: 'piece', priceSantim: 7500, aliases: 'enjera, injera',
  },
  { slug: 'bread-rolls-10', category: 'bread-injera', names: { en: 'Bread rolls', am: 'ዳቦ', om: 'Daabboo' }, size: 10, unit: 'piece', priceSantim: 6000, aliases: 'dabo, bread' },

  // Coffee & tea
  {
    slug: 'jimma-coffee-roasted-500g', category: 'coffee-tea', names: { en: 'Jimma coffee, roasted', am: 'የጅማ ቡና፣ የተቆላ', om: 'Buna Jimmaa, kan waadame' },
    descriptions: { en: 'Arabica coffee from the Jimma area, medium roast.', am: 'ከጅማ አካባቢ የመጣ አረቢካ ቡና፣ መካከለኛ ቁሌት።', om: 'Buna Arabikaa naannoo Jimmaa irraa, giddu-galeessaan waadame.' },
    size: 500, unit: 'g', priceSantim: 35000, aliases: 'buna, bunna, coffee, jimma',
  },
  { slug: 'jimma-coffee-green-1kg', category: 'coffee-tea', names: { en: 'Jimma coffee, green beans', am: 'የጅማ ቡና፣ ጥሬ', om: 'Buna Jimmaa, kan hin waadamin' }, size: 1000, unit: 'g', priceSantim: 55000, stock: 0, aliases: 'buna, bunna, coffee beans, jimma' },
  { slug: 'black-tea-200g', category: 'coffee-tea', names: { en: 'Black tea leaves', am: 'ሻይ ቅጠል', om: 'Baala shaayii' }, size: 200, unit: 'g', priceSantim: 7000, aliases: 'shai, tea' },

  // Drinks
  { slug: 'bottled-water-2l', category: 'drinks', names: { en: 'Bottled water', am: 'የታሸገ ውሃ', om: 'Bishaan dhugaatii' }, size: 2000, unit: 'ml', priceSantim: 3500, aliases: 'wuha, water' },
  { slug: 'mango-juice-1l', category: 'drinks', names: { en: 'Mango juice', am: 'የማንጎ ጭማቂ', om: 'Cuunfaa maangoo' }, size: 1000, unit: 'ml', priceSantim: 9000, aliases: 'chimaki, juice' },

  // Household & cleaning
  { slug: 'laundry-soap-bar', category: 'household', names: { en: 'Laundry soap bar', am: 'የልብስ ሳሙና', om: 'Saamunaa uffataa' }, size: 1, unit: 'piece', priceSantim: 4000, aliases: 'samuna, soap' },
  { slug: 'dish-soap-750ml', category: 'household', names: { en: 'Dish soap', am: 'የዕቃ ማጠቢያ ሳሙና', om: 'Saamunaa meeshaa dhiquu' }, size: 750, unit: 'ml', priceSantim: 9500, aliases: 'samuna, dish soap' },
  { slug: 'toilet-paper-4', category: 'household', names: { en: 'Toilet paper', am: 'የመጸዳጃ ቤት ወረቀት', om: 'Waraqaa mana fincaanii' }, size: 4, unit: 'piece', priceSantim: 8000, aliases: 'soft, tissue' },
];

// SAMPLE delivery areas and weekly delivery times (Milestone 3), for the dev
// and test databases. The client supplies the real areas, fees and minimums
// for production. Amounts in santim: 3000 = ETB 30.00.

export type SeedZone = {
  slug: string;
  names: Translated;
  /** The neighborhoods (kebeles) it covers, as shoppers read them. */
  neighborhoods: Translated;
  feeSantim: number;
  minimumOrderSantim: number;
  /** Other spellings shoppers may type. */
  aliases: string;
};

export const SEED_ZONES: SeedZone[] = [
  {
    slug: 'jimma-centre',
    names: { en: 'Jimma centre', am: 'የጅማ መሀል ከተማ', om: 'Giddugala Jimmaa' },
    neighborhoods: {
      en: 'Merkato, Hermata, Mentina',
      am: 'መርካቶ፣ ሄርማታ፣ መንቲና',
      om: 'Markaatoo, Hermaataa, Mantiinaa',
    },
    feeSantim: 3000,
    minimumOrderSantim: 20000,
    aliases: 'mercato markato hirmata mantina center centre',
  },
  {
    slug: 'inner-jimma',
    names: { en: 'Inner Jimma', am: 'የውስጥ ጅማ', om: 'Jimmaa keessaa' },
    neighborhoods: {
      en: 'Bosa Kito, Mendera Kochi, Ginjo, Awetu',
      am: 'ቦሳ ኪቶ፣ መንደራ ቆጪ፣ ጊንጆ፣ አዌቱ',
      om: 'Boosaa Kiitoo, Mandaraa Qocii, Ginjoo, Awwaatuu',
    },
    feeSantim: 5000,
    minimumOrderSantim: 30000,
    aliases: 'bossa kitto boso kito mendera kocho ginjo guduru awetu',
  },
  {
    slug: 'outer-jimma',
    names: { en: 'Outer Jimma', am: 'የጅማ ዳርቻ', om: 'Jimmaa alaa' },
    neighborhoods: {
      en: 'Jiren, Becho Bore, Seto Semero',
      am: 'ጅሬን፣ በጮ ቦሬ፣ ሰቶ ሰመሮ',
      om: 'Jiren, Beccoo Boorree, Seetoo Semeroo',
    },
    feeSantim: 8000,
    minimumOrderSantim: 50000,
    aliases: 'jireen becho bore seto semero',
  },
];

/** A weekly delivery time, every day of the week, in Addis Ababa clock time. */
export type SeedSlotTemplate = {
  /** Minutes after midnight: 540 = 09:00 (3:00 on the Ethiopian clock). */
  startMinute: number;
  endMinute: number;
  capacity: number;
  /** Orders close this many minutes before the start. */
  cutoffMinutes: number;
  zones: string[];
};

export const SEED_SLOT_TEMPLATES: SeedSlotTemplate[] = [
  // 09:00-11:00 (morning 3:00-5:00): the nearer areas only.
  { startMinute: 9 * 60, endMinute: 11 * 60, capacity: 10, cutoffMinutes: 120, zones: ['jimma-centre', 'inner-jimma'] },
  // 15:00-17:00 (afternoon 9:00-11:00): every area.
  {
    startMinute: 15 * 60,
    endMinute: 17 * 60,
    capacity: 10,
    cutoffMinutes: 120,
    zones: ['jimma-centre', 'inner-jimma', 'outer-jimma'],
  },
];

/** The text of a sample banner in one language (limits as in src/server/admin/banners.ts). */
export type SeedBannerText = { title: string; subtitle?: string; button?: string };

/**
 * Sample seasonal banners (docs/seasonal-banners-plan.md §7): drafts only, for
 * the dev database. No dates here: they start 30 days after seeding, and staff
 * set the real ones. No picture (the woven edge alone), no religious symbol,
 * no person. The Amharic and Oromo text waits for a native speaker.
 */
export type SeedBanner = {
  occasion: 'enkutatash' | 'meskel' | 'fasting_season';
  placement: 'home_hero' | 'category_top' | 'cart';
  theme: 'teff' | 'coffee' | 'sky';
  /** A /products filter address without "?" (src/lib/product-filters.ts collectionQuery), or none. */
  linkQuery?: string;
  text: { en: SeedBannerText; am: SeedBannerText; om: SeedBannerText };
};

export const SEED_BANNERS: SeedBanner[] = [
  {
    occasion: 'enkutatash',
    placement: 'home_hero',
    theme: 'teff',
    linkQuery: 'sort=best',
    text: {
      en: { title: 'New Year groceries, delivered', subtitle: 'Vegetables, spices and coffee for the holiday table', button: 'See best sellers' },
      am: { title: 'የአዲስ ዓመት ሸቀጦች እቤትዎ ድረስ', subtitle: 'ለበዓል ገበታ አትክልት፣ ቅመማ ቅመምና ቡና', button: 'ተወዳጆቹን ይመልከቱ' },
      om: { title: 'Meeshaalee Waggaa Haaraa, hanga manaatti', subtitle: "Kuduraa, qimamaa fi buna maaddii ayyaanaatiif", button: 'Gurguramtoota ilaali' },
    },
  },
  {
    occasion: 'meskel',
    placement: 'category_top',
    theme: 'coffee',
    text: {
      en: { title: 'Meskel week: order early', subtitle: 'Delivery times fill up before the holiday.' },
      am: { title: 'የመስቀል ሳምንት፦ ቀደም ብለው ይዘዙ', subtitle: 'ከበዓሉ በፊት የማድረሻ ሰዓቶች ይሞላሉ።' },
      om: { title: 'Torban Masqalaa: dafaa ajajaa', subtitle: 'Yeroon geejjibaa ayyaanaan dura guutama.' },
    },
  },
  {
    occasion: 'fasting_season',
    placement: 'cart',
    theme: 'sky',
    linkQuery: 'sort=best',
    text: {
      en: { title: 'Fasting season: lentils, chickpeas and vegetables', button: 'See best sellers' },
      am: { title: 'የጾም ወቅት፦ ምስር፣ ሽምብራና አትክልት', button: 'ተወዳጆቹን ይመልከቱ' },
      om: { title: 'Yeroo soomaa: misira, shumburaa fi kuduraa', button: 'Gurguramtoota ilaali' },
    },
  },
];
