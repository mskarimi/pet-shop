import { type Resource, type TFunction, createInstance, type i18n } from 'i18next';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next/initReactI18next';
import { i18nConfig } from "@lib/i18n/i18n.config"


export interface IInitTranslations {
  locale: string;
  namespaces: readonly string[];
  i18nInstance?: i18n;
  resources?: Resource;
}

interface IReturn {
  i18n: i18n;
  t: TFunction;
  resources: Resource;
}

export default async function setupI18n(props?: IInitTranslations): Promise<IReturn> {
  const {
    locale = i18nConfig.defaultLanguage,
    namespaces = i18nConfig.namespaces,
    i18nInstance,
    resources,
  } = props || {};

  const i18n = i18nInstance || createInstance();

  i18n.use(initReactI18next);

  if (!resources) {
    i18n.use(
      resourcesToBackend(
        (language: string, namespace: string) => import(`./locales/${language}/${namespace}.json`),
      ),
    );
  }

  await i18n.init({
    lng: locale,
    resources,
    fallbackLng: i18nConfig.defaultLanguage,
    supportedLngs: i18nConfig.supportedLanguages,
    defaultNS: namespaces[0],
    fallbackNS: namespaces[0],
    ns: namespaces,
    preload: resources ? [] : i18nConfig.supportedLanguages,
  });

  return {
    i18n,
    resources: i18n.services.resourceStore.data,
    t: i18n.t,
  };
}
