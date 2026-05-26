type Primitive = string | number | boolean | bigint | symbol | null | undefined;
export type DeepReadonly<T> =
  T extends Primitive ? T
  : T extends Array<infer U> ? ReadonlyArray<DeepReadonly<U>>
  : { readonly [K in keyof T]: DeepReadonly<T[K]> };

function deepFreezeInternal<T>(value: T, seen: WeakSet<object>): T {
  if (value == null || typeof value !== "object") return value;
  if (seen.has(value as object)) return value;
  seen.add(value as object);

  if (Array.isArray(value)) {
    value.forEach((item) => deepFreezeInternal(item, seen));
  } else {
    for (const key of Object.keys(value)) {
      deepFreezeInternal((value as Record<string, unknown>)[key], seen);
    }
  }

  return Object.freeze(value);
}

export function deepFreeze<T>(value: T): DeepReadonly<T> {
  return deepFreezeInternal(value, new WeakSet()) as DeepReadonly<T>;
}

export type ImmutableAdaptiveState<T> = DeepReadonly<T> & {
  readonly __adaptiveImmutable: true;
};

export function freezeAdaptiveValue<T>(value: T): T {
  return deepFreeze(value) as T;
}
