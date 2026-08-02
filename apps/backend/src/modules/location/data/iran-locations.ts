export type IranCitySeed = {
  code: string;
  name: string;
  is_active: boolean;
};

export type IranProvinceSeed = {
  code: string;
  name: string;
  is_active: boolean;
  cities: IranCitySeed[];
};

export const iranLocations: IranProvinceSeed[] = [
  {
    code: "tehran",
    name: "تهران",
    is_active: true,
    cities: [
      { code: "tehran", name: "تهران", is_active: true },
      { code: "rey", name: "ری", is_active: true },
      { code: "tajrish", name: "تجریش", is_active: true },
      { code: "eslamshahr", name: "اسلام‌شهر", is_active: true },
      { code: "shahriar", name: "شهریار", is_active: true },
      { code: "qods", name: "قدس", is_active: true },
      { code: "malard", name: "ملارد", is_active: true },
      { code: "salehiyeh", name: "صالحیه", is_active: true },
      { code: "pakdasht", name: "پاکدشت", is_active: true },
      { code: "qarchak", name: "قرچک", is_active: true },
      { code: "varamin", name: "ورامین", is_active: true },
      { code: "golestan", name: "گلستان", is_active: true },
      { code: "andisheh", name: "اندیشه", is_active: true },
      { code: "robat-karim", name: "رباط‌کریم", is_active: true },
      { code: "parand", name: "پرند", is_active: true },
      { code: "baghestan", name: "باغستان", is_active: true },
      { code: "pardis", name: "پردیس", is_active: true },
      { code: "bumehen", name: "بومهن", is_active: true },
      { code: "baqershahr", name: "باقرشهر", is_active: true },
      { code: "pishva", name: "پیشوا", is_active: true },
      { code: "nasimshahr", name: "نسیم‌شهر", is_active: true },
      { code: "sabashahr", name: "صباشهر", is_active: true },
      { code: "chahardangeh", name: "چهاردانگه", is_active: true },
      { code: "damavand", name: "دماوند", is_active: true },
      { code: "hasanabad", name: "حسن‌آباد", is_active: true },
      { code: "vahidiyeh", name: "وحیدیه", is_active: true },
      { code: "nasirshahr", name: "نصیرشهر", is_active: true },
      { code: "ferdosiyeh", name: "فردوسیه", is_active: true },
      { code: "rudehen", name: "رودهن", is_active: true },
      { code: "shahedshahr", name: "شاهدشهر", is_active: true },
      { code: "safadasht", name: "صفادشت", is_active: true },
      { code: "firuzkuh", name: "فیروزکوه", is_active: true },
      { code: "lavasan", name: "لواسان", is_active: true },
      { code: "absard", name: "آبسرد", is_active: true },
      { code: "sharifabad", name: "شریف‌آباد", is_active: true },
      { code: "kahrizak", name: "کهریزک", is_active: true },
      { code: "fasham", name: "فشم", is_active: true },
      { code: "javadabad", name: "جوادآباد", is_active: true },
      { code: "farunabad", name: "فرون‌آباد", is_active: true },
      { code: "abali", name: "آبعلی", is_active: true },
      { code: "kilan", name: "کیلان", is_active: true },
      { code: "shemshak", name: "شمشک", is_active: true },
      { code: "ahmadabad-mostowfi", name: "احمدآباد مستوفی", is_active: true },
      { code: "arjomand", name: "ارجمند", is_active: true },
      { code: "qaleh-no", name: "قلعه‌نو", is_active: true },
      { code: "qiamdasht", name: "قیام‌دشت", is_active: true },
      { code: "saeedabad", name: "سعیدآباد", is_active: true },
      { code: "khosrowabad", name: "خسروآباد", is_active: true },
      { code: "jalilabad", name: "جلیل‌آباد", is_active: true },
    ],
  },
  {
    code: "alborz",
    name: "البرز",
    is_active: false,
    cities: [
      { code: "karaj", name: "کرج", is_active: false },
      { code: "fardis", name: "فردیس", is_active: false },
      { code: "kamalshahr", name: "کمال‌شهر", is_active: false },
      { code: "nazarabad", name: "نظرآباد", is_active: false },
      { code: "mohammadshahr", name: "محمدشهر", is_active: false },
      { code: "mah-dasht", name: "ماهدشت", is_active: false },
      { code: "eshtehard", name: "اشتهارد", is_active: false },
      { code: "hashtgerd", name: "هشتگرد", is_active: false },
      { code: "charbagh", name: "چهارباغ", is_active: false },
      { code: "talaghan", name: "طالقان", is_active: false },
      { code: "garmdarreh", name: "گرمدره", is_active: false },
      { code: "asara", name: "آسارا", is_active: false },
      { code: "koohsar", name: "کوهسار", is_active: false },
      { code: "tankaman", name: "تنکمان", is_active: false },
    ],
  },
];
