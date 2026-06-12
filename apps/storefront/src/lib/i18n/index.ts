import i18next from "i18next"

import fa from "./locales/fa/common.json"

export const resources = {
  fa: {
    translation: fa,
  },
} as const

if (!i18next.isInitialized) {
  i18next.init({
    lng: "fa",
    fallbackLng: "fa",
    supportedLngs: ["fa"],
    resources,
    interpolation: {
      escapeValue: false,
    },
  })
}

export const t = i18next.t.bind(i18next)
export default i18next
