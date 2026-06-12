import { HomeArticle, HomeBanner, HomeCategory } from "../types"

export const petCategories: HomeCategory[] = [
  {
    title: "گربه",
    description: "غذا، خاک، اسباب‌بازی",
    href: "/categories",
    icon: "🐈",
    accent: "bg-orange-50",
  },
  {
    title: "سگ",
    description: "غذا، تشویقی، مراقبت",
    href: "/categories",
    icon: "🐕",
    accent: "bg-emerald-50",
  },
  {
    title: "پرنده",
    description: "دان، قفس، سلامت",
    href: "/categories",
    icon: "🦜",
    accent: "bg-sky-50",
  },
  {
    title: "ماهی",
    description: "ملزومات آکواریوم",
    href: "/categories",
    icon: "🐠",
    accent: "bg-cyan-50",
  },
  {
    title: "حیوانات کوچک",
    description: "همستر و خرگوش",
    href: "/categories",
    icon: "🐹",
    accent: "bg-amber-50",
  },
  {
    title: "دامپزشکی",
    description: "رژیم و مکمل",
    href: "/categories",
    icon: "🩺",
    accent: "bg-rose-50",
  },
]

export const promotionalBanners: HomeBanner[] = [
  {
    eyebrow: "روتین سالم",
    title: "تغذیه مورد تأیید دامپزشک برای هر سن",
    description:
      "غذای خشک، غذای تر، تشویقی و مکمل‌های منتخب را با خریدی ساده تهیه کنید.",
    actionLabel: "مشاهده تغذیه",
    tone: "mint",
    icon: "🥣",
  },
  {
    eyebrow: "کمپین آخر هفته",
    title: "باندل اسباب‌بازی، نظافت و ملزومات روزانه",
    description:
      "سبد مراقبت بسازید و برای ملزومات روزانه حیوان خانگی خود انتخاب‌های به‌صرفه پیدا کنید.",
    actionLabel: "ساخت باندل",
    tone: "amber",
    icon: "🎁",
  },
]

export const brands = [
  "Acana",
  "Royal Canin",
  "Hill's",
  "Pro Plan",
  "N&D",
  "Whiskas",
  "Felicia",
  "Brit Care",
]

export const articles: HomeArticle[] = [
  {
    title: "چطور غذای حیوان خانگی را بدون مشکل تغییر دهیم؟",
    excerpt: "یک برنامه هفت‌روزه ساده برای حفظ آرامش معده‌های حساس.",
    category: "تغذیه",
    readTime: "۴ دقیقه مطالعه",
    icon: "🥗",
  },
  {
    title: "چک‌لیست مدرن برای روز نظافت آرام‌تر",
    excerpt: "ابزار، زمان‌بندی و نکات تشویق مثبت برای گربه‌ها و سگ‌ها.",
    category: "مراقبت",
    readTime: "۶ دقیقه مطالعه",
    icon: "🛁",
  },
  {
    title: "ایده‌های هوشمند سرگرمی برای حیوانات خانگی داخل خانه",
    excerpt: "وعده غذایی و زمان بازی را به روتین روزانه اعتمادساز تبدیل کنید.",
    category: "سلامت",
    readTime: "۵ دقیقه مطالعه",
    icon: "🧩",
  },
]

export const trustHighlights = [
  { label: "ارسال سریع", value: "۲۴ساعت" },
  { label: "برند منتخب", value: "+۱۲۰" },
  { label: "رضایت مشتریان", value: "+۵۰هزار" },
]
