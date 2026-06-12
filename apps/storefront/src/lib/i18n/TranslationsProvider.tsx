'use client';

import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import { type PropsWithChildren } from 'react';

import setupI18n, { type IInitTranslations } from "@lib/i18n/i18n"

function TranslationsProvider(props: PropsWithChildren<Omit<IInitTranslations, 'i18nInstance'>>) {
  const { children, namespaces, resources, locale } = props;
  const i18nInstance = createInstance();

  void setupI18n({ locale, namespaces, i18nInstance, resources });

  return (
    <I18nextProvider i18n={i18nInstance} defaultNS={namespaces[0]}>
      {children}
    </I18nextProvider>
  );
}

export default TranslationsProvider;
