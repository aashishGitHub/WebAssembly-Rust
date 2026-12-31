# 03 — Types, numbers and strings

> Example: [03_types.rs](code/examples/03_types.rs) · Run: `cargo run --example 03_types`

[← Variables](02-variables-mutability-shadowing.md) · [Index](README.md) · [Next: Functions →](04-functions-and-expressions.md)

## Why it matters

Rust is **statically typed**: every value's type is known at compile time. It **infers** most types, so you don't write them everywhere. Number types say exactly how many bits they use, which matters a lot in WebAssembly, where memory is just bytes. Strings come in two kinds, and every beginner trips over that at first.

## Key terms

- **Signed integers**: `i8 i16 i32 i64 i128 isize`. **Unsigned integers**: `u8 … u128 usize`.
- **`usize`**: the type used for lengths and indexes. In Wasm it is 32 bits wide.
- **Floats**: `f32` and `f64`. `bool` is a boolean. `char` is one Unicode character and takes 4 bytes.
- **`String`**: an owned, growable, UTF-8 string that lives on the heap.
- **`&str`**: a "string slice", a borrowed view into string data (a literal or part of a `String`).
- **Tuple** `(i32, f64)` and **array** `[u8; 3]`: both have a fixed size. Arrays hold one type, tuples can mix types.
- **Turbofish**: `"5".parse::<i32>()`. See the [glossary](glossary.md).

## Rust code

```rust
let a: i32 = -7;
let b: u8 = 255;
let c: f64 = 3.5;
let big: i64 = a as i64 * 1_000_000; // explicit conversion with `as`
let letter: char = 'R';              // single quotes = char, double quotes = &str

// Overflow: in debug builds `b + 1` PANICS; release builds wrap. Be explicit:
b.checked_add(1);    // None        (Option<u8>)
b.wrapping_add(1);   // 0
b.saturating_add(1); // 255

// Strings
let literal: &str = "hello";              // baked into the program
let mut owned: String = String::from(literal);
owned.push_str(", world");                // String can grow
let slice: &str = &owned[0..5];           // borrow part of it (byte indexes!)
"héllo".len();             // 6 — bytes, not characters
"héllo".chars().count();   // 5 — characters

// Compound types
let point: (i32, f64) = (1, 2.0);
let (px, py) = point;      // destructuring
let first = point.0;       // tuple field access
let arr: [u8; 3] = [1, 2, 3];
```

**Which string type should a function take?** Take `&str` as a parameter, because it accepts both literals and `&String`. Return `String` when you build new text.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0308 mismatched types: expected i64, found i32` | Rust never converts numbers for you | `x as i64` or `i64::from(x)` |
| `E0308 expected String, found &str` | you passed a literal where an owned `String` is needed | `"text".to_string()` or `String::from("text")` |
| `the type str cannot be indexed by {integer}` | you wrote `s[0]` | use `s.chars().nth(0)` or `&s[0..1]` |
| `attempt to add with overflow` (runtime panic) | integer overflow in a debug build | `checked_add`, `wrapping_add`, or a wider type |
| `byte index 1 is not a char boundary` (panic) | you sliced through the middle of a multi-byte character | slice at `char_indices()` boundaries |
| `E0282 type annotations needed` on `parse()` | the compiler can't infer the target type | `let n: i32 = s.parse()?` or `s.parse::<i32>()` |

## Compare with Go

```go
var a int32 = -7
var b uint8 = 255
b++                               // wraps silently to 0 — no panic, no warning
big := int64(a) * 1_000_000       // conversion syntax: Type(value)
s := "héllo"
len(s)                            // 6 bytes, same as Rust
utf8.RuneCountInString(s)         // 5
point := struct{ X int; Y float64 }{1, 2.0} // no tuples; use a struct or multiple returns
```

- The integer types map almost one-to-one: `i32` ↔ `int32` and `u8` ↔ `uint8`. Rust has no plain `int` type. The closest is `isize`/`usize`.
- Go silently wraps on overflow. Rust panics in debug builds and makes you choose the behaviour explicitly.
- Go has a single `string` type (immutable bytes) plus `[]byte`. In Rust, `String` is roughly like `strings.Builder` combined with `string`, and `&str` is like a read-only `string` you've borrowed.
- Go `rune` ≈ Rust `char`.

## Compare with TypeScript

```ts
const a: number = -7;          // every number is a 64-bit float
const b = 255;
b + 1;                          // 256 — no u8 limit
const big = 2n ** 64n;          // bigint for huge integers
const s = "héllo";
s.length;                       // 5 — UTF-16 code units (not bytes, not always chars!)
const point: [number, number] = [1, 2.0];
const bytes = new Uint8Array([1, 2, 3]); // closest to [u8; 3]
```

- TS has one `number` type. Rust makes you choose the size. A `Uint8Array` behaves like a slice of `u8`, which is exactly how bytes move between JS and Wasm.
- TS `string` behaves like an immutable `&str`. To build text there's no separate `String` type; you just create new strings.
- TS tuples are arrays at runtime. Rust tuples are real fixed-size values.
- **JS note:** `"😀".length === 2` in JS (UTF-16). In Rust `"😀".len() == 4` (UTF-8 bytes) and `.chars().count() == 1`.

## Exercises

1. Write `initials("Ada Lovelace") -> "AL"` for ASCII names. Use `split_whitespace()` and slicing.
2. Write `safe_add(a: u8, b: u8) -> Option<u8>`, which must never panic.
3. Write `average(values: &[f64]) -> f64`, which returns `0.0` for an empty slice.

<details><summary>Solutions</summary>

```rust
fn initials(full_name: &str) -> String {
    let mut out = String::new();
    for word in full_name.split_whitespace() {
        out.push_str(&word[0..1]); // first byte — fine for ASCII
    }
    out
}

fn safe_add(a: u8, b: u8) -> Option<u8> {
    a.checked_add(b)
}

fn average(values: &[f64]) -> f64 {
    if values.is_empty() { return 0.0; }
    let mut total = 0.0;
    for v in values { total += v; }
    total / values.len() as f64 // usize → f64 needs `as`
}
```

Check them: `cargo test --example 03_types`
</details>

## Learning takeaway

- Number types have an exact size, and Rust never converts between them automatically. Use `as` or `from`.
- `String` is owned and can grow, while `&str` is borrowed. Take `&str` as input and return `String`.
- String length and slice indexes count **bytes**, not characters.
