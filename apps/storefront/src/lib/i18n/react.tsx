"use client"

import i18next from "i18next"
import { initReactI18next } from "react-i18next"

import { resources } from "."

if (!i18next.isInitialized) {
  i18next.use(initReactI18next).init({
    lng: "fa",
    fallbackLng: "fa",
    supportedLngs: ["fa"],
    resources,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  })
}

export default i18next
