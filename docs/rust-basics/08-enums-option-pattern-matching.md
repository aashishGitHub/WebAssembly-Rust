# 08 — Enums, Option and pattern matching

> Example: [08_enums.rs](code/examples/08_enums.rs) · Run: `cargo run --example 08_enums`

[← Structs](07-structs-and-methods.md) · [Index](README.md) · [Next: Errors →](09-error-handling-result.md)

## Why it matters

A Rust enum says "this value is **exactly one** of these variants", and each variant can carry its own data. Combined with `match`, it lets you model states that can't be invalid. `Option<T>` is a standard enum that **replaces null**, so the compiler forces you to handle the "missing" case.

## Key terms

- **Enum / variant**: `enum Shape { Circle { radius: f64 }, Unit }`. `Shape::Unit` is one variant.
- **`Option<T>`**: is either `Some(value)` or `None`.
- **Pattern**: a shape to match against, such as `Some(x)`, `Shape::Rect { w, h }`, `1 | 2`, or `_`.
- **`if let`**: a short form of `match` for when you care about one pattern only.
- **Match guard**: an extra condition on an arm, e.g. `Some(v) if v > 100 =>`.
- **`unwrap` / `unwrap_or`**: take the value out of an `Option`. `unwrap` panics on `None`. See the [glossary](glossary.md).

## Rust code

```rust
enum Shape {
    Circle { radius: f64 },
    Rect { w: f64, h: f64 },
    Unit,
}

impl Shape {
    fn area(&self) -> f64 {
        match self {
            Shape::Circle { radius } => PI * *radius * *radius,
            Shape::Rect { w, h } => *w * *h,
            Shape::Unit => 1.0,
        }
    }
}

fn find_user(id: u32) -> Option<&'static str> {
    match id {
        1 => Some("Ada"),
        2 => Some("Linus"),
        _ => None,
    }
}

match find_user(1) {
    Some(name) => println!("found {name}"),
    None => println!("no user"),
}

if let Some(name) = find_user(2) { println!("{name}"); }

let name = find_user(9).unwrap_or("guest");       // default value
let length = find_user(1).map(|n| n.len());       // Some(3) — transform inside

match Some(42) {
    Some(v) if v > 100 => println!("too high"),   // guard
    Some(v) => println!("ok: {v}"),
    None => println!("none"),
}
```

**Useful `Option` methods:** `is_some()`, `is_none()`, `unwrap_or(default)`, `unwrap_or_default()`, `map(f)`, `and_then(f)`, `ok_or(err)` (turns it into a `Result`), and `expect("message")`.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0004 non-exhaustive patterns: None not covered` | you forgot the `None` case | add `None =>` |
| `E0308 expected i32, found Option<i32>` | you used an `Option` as if it were the plain value | `match`, `if let`, `unwrap_or`, or `?` |
| ``called `Option::unwrap()` on a `None` value`` (panic) | `unwrap` ran on `None` | handle `None` properly |
| `E0599 no variant named …` | a typo, or a missing `Shape::` prefix | write the full name `Shape::Circle` |

## Compare with Go

```go
// No sum types: use constants for simple cases…
type Light int
const (
    Red Light = iota
    Green
    Yellow
)

// …or an interface + types for variants with data
type Shape interface{ Area() float64 }
type Circle struct{ Radius float64 }
func (c Circle) Area() float64 { return math.Pi * c.Radius * c.Radius }

// "Option": nil pointer or the comma-ok idiom
name, ok := users[id]
if !ok { name = "guest" }
```

- Go has no enums that carry data. `iota` constants are just integers, so `Light(42)` compiles. A Rust enum can only be one of its variants.
- The Go `switch` on these constants isn't checked for missing cases. Rust's `match` is.
- Go uses `nil` and `value, ok` for missing values. Forgetting the `nil` check gives a runtime panic. In Rust, `Option` won't let you forget.

## Compare with TypeScript

```ts
type Shape =
  | { kind: "circle"; radius: number }
  | { kind: "rect"; w: number; h: number }
  | { kind: "unit" };

function area(s: Shape): number {
  switch (s.kind) {
    case "circle": return Math.PI * s.radius ** 2;
    case "rect": return s.w * s.h;
    case "unit": return 1;
  }
}

function findUser(id: number): string | undefined { /* … */ }
const name = findUser(9) ?? "guest";        // ≈ unwrap_or
const len = findUser(1)?.length;            // ≈ map
```

- A TS **discriminated union** is the closest match to a Rust enum. Rust doesn't need the `kind` tag field, because the variant name is the tag.
- `T | undefined` with `strictNullChecks` ≈ `Option<T>`. `??` ≈ `unwrap_or`, and `?.` ≈ `map`/`and_then`.
- TS `enum` is closer to Go's `iota` (named numbers) than to a Rust enum.
- **JS note:** plain JS has no checks, so reading `.length` on `undefined` throws at run time. A Rust program with that bug doesn't compile.

## Exercises

1. Write an enum `Light { Red, Green, Yellow }` with `next(self)` (Red → Green → Yellow → Red) and `seconds(self)` (30, 25, 5).
2. Write `safe_divide(a: f64, b: f64) -> Option<f64>`, which returns `None` when `b == 0.0`.

<details><summary>Solutions</summary>

```rust
#[derive(Debug, PartialEq, Clone, Copy)]
enum Light { Red, Green, Yellow }

impl Light {
    fn next(self) -> Light {
        match self {
            Light::Red => Light::Green,
            Light::Green => Light::Yellow,
            Light::Yellow => Light::Red,
        }
    }
    fn seconds(self) -> u32 {
        match self { Light::Red => 30, Light::Green => 25, Light::Yellow => 5 }
    }
}

fn safe_divide(a: f64, b: f64) -> Option<f64> {
    if b == 0.0 { None } else { Some(a / b) }
}
```

Check them: `cargo test --example 08_enums`
</details>

## Learning takeaway

- Enums represent "one of these", and each variant can carry different data. Use `match` to handle each one.
- `Option<T>` replaces null, and the compiler makes you handle `None`.
- Use `if let` for a single pattern. Prefer `unwrap_or`, `map` or `?` over `unwrap()`.
