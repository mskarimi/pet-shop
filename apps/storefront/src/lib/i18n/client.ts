'use client';

import { useTranslation } from 'react-i18next';

import { i18nConfig } from '@lib/i18n/i18n.config';

type Namespace = (typeof i18nConfig.namespaces)[number];

export function useTranslate(namespace: Namespace | Namespace[] = i18nConfig.defaultNamespace) {
  const { t, i18n } = useTranslation(namespace);

  return {
    i18n,
    language: i18n.language,
    t,
  };
}
