# 05 — Control flow and match

> Example: [05_control_flow.rs](code/examples/05_control_flow.rs) · Run: `cargo run --example 05_control_flow`

[← Functions](04-functions-and-expressions.md) · [Index](README.md) · [Next: Ownership →](06-ownership-and-borrowing.md)

## Why it matters

`if`, loops and `match` are how a program makes decisions. In Rust they are expressions too, so they can produce values. `match` is the feature you'll use most: the compiler checks that you've handled **every** possible case.

## Key terms

- **Range**: `0..3` gives 0, 1, 2 (end excluded). `0..=3` gives 0 through 3 (end included).
- **`loop`**: repeats forever until `break`. `break value` makes the whole loop return that value.
- **Loop label**: `'outer:` lets an inner loop `break 'outer`.
- **`match`**: pattern matching that must cover every case. `_` matches anything.
- **Exhaustive**: covers every possible value. See the [glossary](glossary.md).

## Rust code

```rust
let kind = if n % 2 == 0 { "even" } else { "odd" }; // replaces the ternary operator

for i in 0..3 { /* 0,1,2 */ }
for i in (1..=3).rev() { /* 3,2,1 */ }

let mut tries = 0;
let found = loop {
    tries += 1;
    if tries * tries > 50 { break tries; } // loop returns a value
};

while fuel > 0 { fuel -= 1; }

'outer: for row in 0..3 {
    for col in 0..3 {
        if row * col == 2 { break 'outer; }
    }
}

fn grade(score: u32) -> char {
    match score {
        90..=100 => 'A',
        80..=89 => 'B',
        70..=79 => 'C',
        _ => 'F',
    }
}

let message = match n {
    0 => "zero",
    1 | 2 => "small",          // several values
    3..=9 => "medium",         // range
    _ => "large",              // everything else
};
```

- The `if` condition must be a `bool`. `if 1 { }` is an error because there's no "truthy" in Rust.
- You don't put parentheses around conditions: `if x > 5 {`.
- Arms of a `match` never fall through to the next one, so there's no `break` to forget.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0004 non-exhaustive patterns: … not covered` | a `match` misses some values | add the missing arms or `_ =>` |
| `E0308 mismatched types: expected bool, found integer` | `if count {` | `if count != 0 {` |
| `E0308 if and else have incompatible types` | the branches return different types | make both branches return the same type |
| `E0317 if may be missing an else clause` | you used `if` as a value without an `else` | add `else` |

## Compare with Go

```go
kind := "odd"
if n%2 == 0 { kind = "even" }     // no ternary, no if-expression

for i := 0; i < 3; i++ {}         // Go has only `for`
for { break }                      // infinite loop
for fuel > 0 { fuel-- }            // while-style

outer:
for row := 0; row < 3; row++ {
    for col := 0; col < 3; col++ { if row*col == 2 { break outer } }
}

switch {
case score >= 90: grade = 'A'
case score >= 80: grade = 'B'
default:          grade = 'F'
}
```

- Go has only `for`. Rust has `loop`, `while` and `for`.
- Go's `switch` doesn't check that every case is covered, so missing cases are silently ignored. Rust's `match` won't compile until every case is handled.
- Both have labelled breaks, and neither has fall-through by default (Go has an explicit `fallthrough` keyword).
- Go's `if` can't produce a value. Rust's can.

## Compare with TypeScript

```ts
const kind = n % 2 === 0 ? "even" : "odd";
for (let i = 0; i < 3; i++) {}
for (const i of [3, 2, 1]) {}
outer: for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) { if (r * c === 2) break outer; } }

type Grade = "A" | "B" | "F";
function label(g: Grade): string {
  switch (g) {
    case "A": return "top";
    case "B": return "good";
    case "F": return "fail";
    default: { const never: never = g; return never; } // manual exhaustiveness check
  }
}
```

- Rust's `if … else` expression replaces the ternary `?:`.
- TS `switch` falls through unless you `break`. Rust `match` never falls through.
- You only get exhaustiveness checks in TS with the `never` trick. In Rust they are built in.
- **JS note:** JS lets anything be truthy or falsy (`0`, `""`, `null`). Rust requires a real `bool`, so write `if list.is_empty()` and not `if list`.

## Exercises

1. Write FizzBuzz as `fizzbuzz(n: u32) -> String`, using `match (n % 3, n % 5)`.
2. Write `sum_to(n)`, which adds up `0..=n` using `loop` and `break value`.

<details><summary>Solutions</summary>

```rust
fn fizzbuzz(n: u32) -> String {
    match (n % 3, n % 5) {
        (0, 0) => "FizzBuzz".to_string(),
        (0, _) => "Fizz".to_string(),
        (_, 0) => "Buzz".to_string(),
        _ => n.to_string(),
    }
}

fn sum_to(n: u32) -> u32 {
    let mut i = 0;
    let mut total = 0;
    loop {
        if i > n { break total; }
        total += i;
        i += 1;
    }
}
```

Check them: `cargo test --example 05_control_flow`
</details>

## Learning takeaway

- `if`, `match` and `loop` all produce values, so there's no need for a ternary operator.
- `match` must cover every case, which is the compiler catching missing-case bugs for you.
- `a..b` excludes the end and `a..=b` includes it. Conditions must be real `bool` values.
