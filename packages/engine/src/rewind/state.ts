/**
 * Saving a simulation's state, and putting it back into the same objects: how time is moved back. Everything that
 * changes as time passes lives in plain fields (the parts', the circuit's, a car's, a chip's pins), Bench's and
 * the learner's alike, so one walk over the objects reachable from a few roots saves it all, and a restore writes
 * each one's fields back as they were.
 *
 * What's kept as it was, and how:
 * - An object (a part, a sub-part, a ThermalMass, a map of guesses) is put back in place: the same object, its
 *   fields as they were. Anything that holds it still holds it, and sees its old state.
 * - A field is set back to the object it held then, and that object's contents are written back only where they
 *   changed: a shared constant (a driver's LOW, a part's spec) is read, never written, so it's never touched.
 * - Maps and Sets keep their keys and values by identity; arrays their holes; typed arrays their bytes.
 * - Functions and errors are references: a closure is the same closure, an error the same error.
 * - Frozen objects can't change, so they aren't saved.
 *
 * What the walk doesn't follow is said by a Policy: fields left as they are now (a solver's working memory, a clock
 * that measures the machine), and fields put back to the object they held without saving its insides (the last
 * solve's answer, which nothing changes; a program's transport, rebuilt another way).
 */

/** Left as it is now (not saved, not put back), or put back by reference only (its insides not saved). */
export type Keeping = 'as-is' | 'reference' | undefined;

/** How each field of each object is saved: undefined for the usual, everything in it saved and put back. */
export type Policy = (owner: object, key: string) => Keeping;

type Contents =
  | { readonly kind: 'fields'; readonly fields: readonly (readonly [string, unknown])[]; readonly kept: readonly string[] }
  | { readonly kind: 'array'; readonly items: readonly unknown[] }
  | { readonly kind: 'map'; readonly entries: readonly (readonly [unknown, unknown])[] }
  | { readonly kind: 'set'; readonly items: readonly unknown[] }
  | { readonly kind: 'bytes'; readonly copy: ArrayBufferView & ArrayLike<number> };

/**
 * The state of everything reachable from some roots, at one moment: give it to restore() to go back to it. Each
 * object, and what it held; an object that held the same as at the save before shares what that one kept.
 */
export interface Saved {
  readonly objects: readonly object[];
  readonly contents: readonly Contents[];
  /** How many of `contents` were new, not shared with the save before: what this one costs on top of it. */
  readonly fresh: number;
}

const plainPolicy: Policy = () => undefined;

/** Whether `value` is an object whose insides the walk goes into. */
function walkable(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !(value instanceof Error) && !Object.isFrozen(value);
}

/**
 * Saves the state of everything reachable from `roots`, as `policy` says. Given the save before (`previous`), an
 * object that holds what it did then shares what was kept then, so saving often costs only what's changed.
 */
export function capture(roots: readonly object[], policy: Policy = plainPolicy, previous?: Saved): Saved {
  const held = new Map<object, Contents>();
  const before = new Map<object, Contents>();
  if (previous) for (const [i, object] of previous.objects.entries()) before.set(object, previous.contents[i]);
  const waiting: object[] = roots.filter(walkable);
  const visit = (value: unknown) => {
    if (walkable(value) && !held.has(value)) waiting.push(value);
  };
  for (let object = waiting.pop(); object !== undefined; object = waiting.pop()) {
    if (held.has(object)) continue;
    if (ArrayBuffer.isView(object)) {
      if (!(object instanceof DataView)) {
        const typed = object as unknown as ArrayBufferView & ArrayLike<number> & { slice(): ArrayBufferView & ArrayLike<number> };
        held.set(object, { kind: 'bytes', copy: typed.slice() });
      }
    } else if (Array.isArray(object)) {
      const items = object.slice();
      held.set(object, { kind: 'array', items });
      for (const item of items) visit(item);
    } else if (object instanceof Map) {
      const entries = [...(object as Map<unknown, unknown>)];
      held.set(object, { kind: 'map', entries });
      for (const [key, value] of entries) {
        visit(key);
        visit(value);
      }
    } else if (object instanceof Set) {
      const items = [...(object as Set<unknown>)];
      held.set(object, { kind: 'set', items });
      for (const item of items) visit(item);
    } else {
      const fields: [string, unknown][] = [];
      const kept: string[] = [];
      for (const key of Object.keys(object)) {
        const keeping = policy(object, key);
        if (keeping === 'as-is') {
          kept.push(key);
          continue;
        }
        const value = (object as Record<string, unknown>)[key];
        fields.push([key, value]);
        if (keeping !== 'reference') visit(value);
      }
      held.set(object, { kind: 'fields', fields, kept });
    }
  }
  const objects: object[] = [];
  const contents: Contents[] = [];
  let fresh = 0;
  for (const [object, now] of held) {
    const then = before.get(object);
    objects.push(object);
    if (then && sameContents(then, now)) contents.push(then);
    else {
      contents.push(now);
      fresh++;
    }
  }
  return { objects, contents, fresh };
}

/** Whether two saves of an object hold the same. */
function sameContents(a: Contents, b: Contents): boolean {
  switch (a.kind) {
    case 'fields':
      return b.kind === 'fields' && a.kept.length === b.kept.length && a.fields.length === b.fields.length && a.fields.every(([key, value], i) => b.fields[i]?.[0] === key && Object.is(b.fields[i]?.[1], value));
    case 'array':
    case 'set':
      return b.kind === a.kind && sameItems(a.items, b.items);
    case 'map':
      return b.kind === 'map' && a.entries.length === b.entries.length && a.entries.every(([key, value], i) => Object.is(b.entries[i]?.[0], key) && Object.is(b.entries[i]?.[1], value));
    case 'bytes':
      return b.kind === 'bytes' && sameItems(Array.from(a.copy), Array.from(b.copy));
  }
}

/** Puts everything `saved` holds back as it was then, in the same objects. */
export function restore(saved: Saved): void {
  for (const [i, object] of saved.objects.entries()) {
    const contents = saved.contents[i];
    switch (contents.kind) {
      case 'fields': {
        const record = object as Record<string, unknown>;
        const wanted = new Map(contents.fields);
        // A field that's appeared since (made lazily, say) goes again; one left as it is stays.
        for (const key of Object.keys(record)) {
          if (!wanted.has(key) && !contents.kept.includes(key)) Reflect.deleteProperty(record, key);
        }
        for (const [key, value] of contents.fields) if (!Object.is(record[key], value)) record[key] = value;
        break;
      }
      case 'array': {
        const array = object as unknown[];
        if (sameItems(array, contents.items)) break;
        array.length = 0;
        for (let i = 0; i < contents.items.length; i++) if (i in contents.items) array[i] = contents.items[i];
        array.length = contents.items.length;
        break;
      }
      case 'map': {
        const map = object as Map<unknown, unknown>;
        if (map.size === contents.entries.length && contents.entries.every(([key, value]) => map.has(key) && Object.is(map.get(key), value))) {
          // Same entries; but a map's order is part of it (a list of parts in it), so check that too.
          let i = 0;
          let inOrder = true;
          for (const key of map.keys()) if (!Object.is(key, contents.entries[i++]?.[0])) inOrder = false;
          if (inOrder) break;
        }
        map.clear();
        for (const [key, value] of contents.entries) map.set(key, value);
        break;
      }
      case 'set': {
        const set = object as Set<unknown>;
        if (sameItems([...set], contents.items)) break;
        set.clear();
        for (const item of contents.items) set.add(item);
        break;
      }
      case 'bytes': {
        const typed = object as ArrayBufferView & ArrayLike<number> & { set(from: ArrayLike<number>): void };
        if (sameItems(Array.from(typed), Array.from(contents.copy))) break;
        typed.set(contents.copy);
        break;
      }
    }
  }
}

/** Whether two lists hold the same things in the same places, holes included. */
function sameItems(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (i in a !== i in b || !Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * About how many bytes `saved` takes: 8 for each object, number or reference it holds, and its typed arrays' bytes;
 * with `previous`, only what it doesn't share with that one.
 */
export function sizeOf(saved: Saved, previous?: Saved): number {
  const shared = new Set(previous?.contents);
  let bytes = saved.objects.length * 16;
  for (const contents of saved.contents) {
    if (shared.has(contents)) continue;
    bytes += 32;
    if (contents.kind === 'fields') bytes += contents.fields.length * 16;
    else if (contents.kind === 'array' || contents.kind === 'set') bytes += contents.items.length * 8;
    else if (contents.kind === 'map') bytes += contents.entries.length * 16;
    else bytes += contents.copy.byteLength;
  }
  return bytes;
}
