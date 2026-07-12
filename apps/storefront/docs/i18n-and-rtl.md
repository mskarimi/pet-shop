# i18n and RTL

i18next has one verified language (`fa`), default language (`fa`), and namespace (`common`) in `src/lib/i18n/i18n.config.ts`. Resources live at `src/lib/i18n/locales/fa/common.json`. The server exports `t`/initialization; client components use `useTranslate("common")`; `TranslationsProvider` hydrates resources. Client suspense and interpolation escaping are disabled.

Add new static labels, metadata, validation, empty/loading/error, status, and toast copy to `common.json`, grouped with the owning feature. Use generic nested keys such as `entity.form.save`; interpolate dynamic values rather than concatenate sentences. Backend content remains backend content. UI fallbacks must still be localized even when a backend Persian message may surface. `Legacy`: hardcoded Persian and English strings exist; do not copy them.

Root HTML fixes `lang="fa" dir="rtl"`; there is no language switcher or locale route. Prefer logical alignment (`text-start/end`) and layout that naturally follows direction. Isolate phone, tracking codes, and similar strings with `dir="ltr"`; mirror directional icons only when meaning is directional. Explicit left/right classes exist, so inspect visual intent rather than mechanically replacing them.

Use `fa-IR` for verified number/date display and existing digit helpers (`persianToEnglishDigits`, `onlyNumberValue`) for numeric input. `Needs verification`: i18next plural forms and a centralized date/timezone policy; neither is demonstrated broadly. Do not add a namespace/language without updating config, resource loading, provider initialization, typings, and routing assumptions together.
