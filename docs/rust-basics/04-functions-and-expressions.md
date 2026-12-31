# 04 — Functions and expressions

> Example: [04_functions.rs](code/examples/04_functions.rs) · Run: `cargo run --example 04_functions`

[← Types](03-types-numbers-strings.md) · [Index](README.md) · [Next: Control flow →](05-control-flow-and-match.md)

## Why it matters

Functions are how you organise code. In Rust almost everything is an **expression**, which means it produces a value. That's why a function can return its last line without writing `return`. Once that clicks, a lot of Rust code becomes much easier to read.

## Key terms

- **Signature**: `fn name(param: Type) -> ReturnType`. You must write out the parameter types and the return type.
- **Expression**: something that produces a value (`a + b`, `if …`, `{ … }`).
- **Statement**: something that does an action and produces no value (`let x = 1;`).
- **Implicit return**: a function returns the value of its last expression (the one without `;`).
- **Unit `()`**: the "nothing" value a function returns when it has no `-> Type`. See the [glossary](glossary.md).

## Rust code

```rust
fn add(a: i32, b: i32) -> i32 {
    a + b              // ✅ returned (no semicolon)
}

fn describe(n: i32) -> &'static str {
    if n < 0 {
        return "negative"; // `return` for early exit
    }
    if n == 0 { "zero" } else { "positive" } // whole `if` is the return value
}

fn min_max(values: &[i32]) -> (i32, i32) { // several results → tuple
    let mut min = values[0];
    let mut max = values[0];
    for &v in values {
        if v < min { min = v; }
        if v > max { max = v; }
    }
    (min, max)
}

fn log(message: &str) {         // no `->` means it returns ()
    println!("[log] {message}");
}

let (lo, hi) = min_max(&[4, -1, 9, 3]);
let square = |x: i32| x * x;    // closure (section 10)
```

- Function names use `snake_case`, and type names use `PascalCase`.
- Rust has **no default parameters and no function overloading**. Use different names, `Option` parameters, or a builder.
- The order of functions in a file doesn't matter, so you can call a function that is defined further down.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0308 mismatched types: expected i32, found ()` | you put a `;` after the final expression | remove the semicolon: `a + b` |
| `E0061 this function takes 2 arguments but 1 was supplied` | no default parameters | pass every argument |
| `expected type, found …` in parameters | you left out a parameter type | write `name: Type` |

The first error is the classic beginner mistake. `a + b;` is a statement, so it produces `()` instead of the number.

## Compare with Go

```go
func add(a, b int) int { return a + b }

func minMax(values []int) (int, int) { // multiple return values
    min, max := values[0], values[0]
    for _, v := range values { /* … */ }
    return min, max
}

lo, hi := minMax([]int{4, -1, 9, 3})
square := func(x int) int { return x * x }
```

- Go always needs `return`. Rust returns the last expression.
- Go has real multiple return values. Rust returns **one tuple** and lets you destructure it, which looks almost the same in use.
- Go's named return values have no Rust equivalent.
- Neither language has default parameters or overloading.

## Compare with TypeScript

```ts
function add(a: number, b: number): number { return a + b; }
const add2 = (a: number, b: number) => a + b;   // arrow body is an expression
function describe(n: number, label = "n"): string { // default parameter
  return n < 0 ? "negative" : n === 0 ? "zero" : "positive";
}
function log(message: string): void { console.log(message); }
```

- A TS arrow function with an expression body (`=> a + b`) is the closest thing to Rust's implicit return.
- TS `void` ≈ Rust `()`.
- TS has default and optional parameters and overloads. Rust has none of these.
- TS often infers the return type for you. Rust requires it in the signature, though types *inside* the body are still inferred.
- **JS note:** calling a JS function with missing arguments silently gives you `undefined`. In Rust that's a compile error.

## Exercises

1. `is_even(n: i32) -> bool`
2. `celsius_to_fahrenheit(c: f64) -> f64`
3. `div_rem(a: i32, b: i32) -> (i32, i32)` returns the quotient and the remainder.

<details><summary>Solutions</summary>

```rust
fn is_even(n: i32) -> bool { n % 2 == 0 }

fn celsius_to_fahrenheit(c: f64) -> f64 { c * 9.0 / 5.0 + 32.0 } // 9.0, not 9 — no int→float coercion

fn div_rem(a: i32, b: i32) -> (i32, i32) { (a / b, a % b) }
```

Check them: `cargo test --example 04_functions`
</details>

## Learning takeaway

- The last expression without `;` is the return value. Adding a `;` turns it into `()`.
- Signatures must have every type written out, and there are no default parameters or overloads.
- To return several values, return a tuple and destructure it with `let (a, b) = f();`.
