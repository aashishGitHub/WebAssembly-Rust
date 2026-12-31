# 02 — Variables, mutability and shadowing

> Example: [02_variables.rs](code/examples/02_variables.rs) · Run: `cargo run --example 02_variables`

[← Setup](01-setup-and-cargo.md) · [Index](README.md) · [Next: Types →](03-types-numbers-strings.md)

## Why it matters

Rust variables are **immutable by default**. If you want to change one, you have to say so with `mut`. This catches accidental changes and makes code easier to read, because anything not marked `mut` never changes.

## Key terms

- **`let`**: declares a variable.
- **`mut`**: allows the variable to be changed.
- **`const`**: a compile-time constant. Its type must be written out, and the name is in `UPPER_CASE`.
- **Shadowing**: declaring a *new* variable with the same name. The old one is hidden. See the [glossary](glossary.md).
- **Block expression**: `{ ... }` produces the value of its last line, as long as that line has no `;`.

## Rust code

```rust
const MAX_POINTS: u32 = 100_000; // `_` separators make big numbers readable

fn main() {
    let x = 5;
    // x = 6; // ❌ error[E0384]: cannot assign twice to immutable variable `x`
    let mut count = 0;
    count += 1;

    let spaces = "   ";          // &str
    let spaces = spaces.len();   // shadowing: a new variable, now a usize

    let y = {
        let inner = 3;
        inner * 2                // no semicolon → this is the block's value
    };

    let label;                   // declare now…
    if y > 5 { label = "big"; } else { label = "small"; } // …assign exactly once later
    println!("{x} {count} {spaces} {y} {label} {MAX_POINTS}");
}
```

**`mut` vs shadowing:**

- `mut` changes the *same* variable, and its type must stay the same.
- Shadowing creates a *new* variable. It can have a different type, and the result is still immutable.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0384 cannot assign twice to immutable variable` | you changed a variable declared without `mut` | `let mut x` |
| `E0308 mismatched types` after `x = "text"` | you assigned a different type to a `mut` variable | use shadowing: `let x = "text";` |
| `warning: variable does not need to be mutable` | a `mut` variable is never changed | remove `mut` |
| `E0381 used binding isn't initialized` | a variable was read before being assigned on every path | assign it in every branch |

## Compare with Go

```go
const MaxPoints = 100_000

func main() {
    x := 5      // mutable — Go has no immutable local variables
    x = 6
    count := 0
    count++
    if y := 6; y > 5 { /* y only lives here */ }
}
```

- In Go every variable is mutable. Rust makes you write `mut`.
- In Go, `x := ...` in an *inner* scope is shadowing (and a common source of bugs). Rust lets you shadow even in the same scope, and it's an encouraged idiom for converting a value step by step.
- Go's `const` can be untyped. Rust's `const` always needs a type.
- Go complains about unused variables and imports as **errors**. Rust only gives **warnings**. To silence one on purpose, name the variable `_x`.

## Compare with TypeScript

```ts
const MAX_POINTS = 100_000;
const x = 5;
// x = 6;           // ❌ TS: Cannot assign to 'x' because it is a constant
let count = 0;
count += 1;
const spaces = "   ";
// const spaces = spaces.length; // ❌ TS: Cannot redeclare block-scoped variable
const y = (() => { const inner = 3; return inner * 2; })(); // no block expressions
```

- Rust `let` ≈ TS `const`, and Rust `let mut` ≈ TS `let`.
- TS `const` only stops *reassignment*: `const arr = []; arr.push(1)` still works. Rust's immutability goes deeper. Without `mut` you can't call `push` either.
- TS has no shadowing in the same scope and no block expressions. You would use a ternary or an IIFE (a function you call immediately) instead.
- **JS note:** `var` is function-scoped and hoisted. Rust has nothing like it, so every `let` is block-scoped.

## Exercises

1. Start with `let input = "42";`. Using shadowing, turn it into an `i32` and add 1.
2. Write `count_evens(limit: u32) -> u32` using a `mut` counter and a `while` loop. It counts the even numbers in `0..=limit`.

<details><summary>Solutions</summary>

```rust
let input = "42";
let input: i32 = input.parse().unwrap(); // `parse` needs to know the target type
assert_eq!(input + 1, 43);

fn count_evens(limit: u32) -> u32 {
    let mut count = 0;
    let mut n = 0;
    while n <= limit {
        if n % 2 == 0 { count += 1; }
        n += 1;
    }
    count
}
```

Check them: `cargo test --example 02_variables`
</details>

## Learning takeaway

- `let` is immutable and `let mut` is mutable. This is the reverse of most languages' defaults.
- Shadowing (`let x = ...` again) creates a new variable and may change the type.
- A block `{ ... }` is an expression. Its last line without `;` is its value.
