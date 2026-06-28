export type IranCitySeed = {
  code: string
  name: string
  is_active?: boolean
}

export type IranProvinceSeed = {
  code: string
  name: string
  is_active?: boolean
  cities: IranCitySeed[]
}

export const IRAN_PROVINCES: IranProvinceSeed[] = [
  { code: "alborz", name: "البرز", cities: [{ code: "karaj", name: "کرج" }] },
  { code: "ardabil", name: "اردبیل", cities: [{ code: "ardabil", name: "اردبیل" }] },
  { code: "east-azerbaijan", name: "آذربایجان شرقی", cities: [{ code: "tabriz", name: "تبریز" }] },
  { code: "west-azerbaijan", name: "آذربایجان غربی", cities: [{ code: "urmia", name: "ارومیه" }] },
  { code: "bushehr", name: "بوشهر", cities: [{ code: "bushehr", name: "بوشهر" }] },
  { code: "chaharmahal-and-bakhtiari", name: "چهارمحال و بختیاری", cities: [{ code: "shahrekord", name: "شهرکرد" }] },
  { code: "fars", name: "فارس", cities: [{ code: "shiraz", name: "شیراز" }] },
  { code: "gilan", name: "گیلان", cities: [{ code: "rasht", name: "رشت" }] },
  { code: "golestan", name: "گلستان", cities: [{ code: "gorgan", name: "گرگان" }] },
  { code: "hamedan", name: "همدان", cities: [{ code: "hamedan", name: "همدان" }] },
  { code: "hormozgan", name: "هرمزگان", cities: [{ code: "bandar-abbas", name: "بندرعباس" }] },
  { code: "ilam", name: "ایلام", cities: [{ code: "ilam", name: "ایلام" }] },
  { code: "isfahan", name: "اصفهان", cities: [{ code: "isfahan", name: "اصفهان" }] },
  { code: "kerman", name: "کرمان", cities: [{ code: "kerman", name: "کرمان" }] },
  { code: "kermanshah", name: "کرمانشاه", cities: [{ code: "kermanshah", name: "کرمانشاه" }] },
  { code: "khuzestan", name: "خوزستان", cities: [{ code: "ahvaz", name: "اهواز" }] },
  { code: "kohgiluyeh-and-boyer-ahmad", name: "کهگیلویه و بویراحمد", cities: [{ code: "yasuj", name: "یاسوج" }] },
  { code: "kurdistan", name: "کردستان", cities: [{ code: "sanandaj", name: "سنندج" }] },
  { code: "lorestan", name: "لرستان", cities: [{ code: "khorramabad", name: "خرم‌آباد" }] },
  { code: "markazi", name: "مرکزی", cities: [{ code: "arak", name: "اراک" }] },
  { code: "mazandaran", name: "مازندران", cities: [{ code: "sari", name: "ساری" }] },
  { code: "north-khorasan", name: "خراسان شمالی", cities: [{ code: "bojnurd", name: "بجنورد" }] },
  { code: "razavi-khorasan", name: "خراسان رضوی", cities: [{ code: "mashhad", name: "مشهد" }] },
  { code: "south-khorasan", name: "خراسان جنوبی", cities: [{ code: "birjand", name: "بیرجند" }] },
  { code: "qazvin", name: "قزوین", cities: [{ code: "qazvin", name: "قزوین" }] },
  { code: "qom", name: "قم", cities: [{ code: "qom", name: "قم" }] },
  { code: "semnan", name: "سمنان", cities: [{ code: "semnan", name: "سمنان" }] },
  { code: "sistan-and-baluchestan", name: "سیستان و بلوچستان", cities: [{ code: "zahedan", name: "زاهدان" }] },
  { code: "tehran", name: "تهران", cities: [{ code: "tehran", name: "تهران" }] },
  { code: "yazd", name: "یزد", cities: [{ code: "yazd", name: "یزد" }] },
  { code: "zanjan", name: "زنجان", cities: [{ code: "zanjan", name: "زنجان" }] },
]
