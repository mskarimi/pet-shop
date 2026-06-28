type Primitive = string | number | boolean | null | undefined;

type DotPrefix<TPrefix extends string, TKey extends string> = TPrefix extends ''
  ? TKey
  : `${TPrefix}.${TKey}`;

export type PathType<T, TPrefix extends string = ''> = {
  [K in Extract<keyof T, string>]: T[K] extends Primitive
    ? DotPrefix<TPrefix, K>
    : T[K] extends Array<unknown>
      ? DotPrefix<TPrefix, K>
      : PathType<T[K], DotPrefix<TPrefix, K>>;
}[Extract<keyof T, string>];
