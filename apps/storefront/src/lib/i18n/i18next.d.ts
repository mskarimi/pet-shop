import 'i18next';

import common from '@/i18n/locales/fa/common.json';

export const resources = {
  fa: { common },
} as const;

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: (typeof resources)['fa'];
  }
}
