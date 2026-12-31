# 09 — Error handling with Result

> Example: [09_errors.rs](code/examples/09_errors.rs) · Run: `cargo run --example 09_errors`

[← Enums](08-enums-option-pattern-matching.md) · [Index](README.md) · [Next: Collections →](10-collections-iterators-closures.md)

## Why it matters

Rust has **no exceptions**. A function that can fail returns `Result<T, E>`, so the possible failure is visible in its signature and the compiler makes the caller deal with it. The `?` operator keeps this short. In WebAssembly, a `Result::Err` becomes a JavaScript exception you can catch, while a `panic!` crashes the module. That makes this distinction important in practice.

## Key terms

- **`Result<T, E>`**: is either `Ok(value)` or `Err(error)`.
- **`?` operator**: if the value is `Err`, return it from the current function right away. Otherwise unwrap the `Ok` value.
- **`map_err`**: converts one error type into another.
- **`panic!`**: crashes the program. It's for **bugs**, not for expected failures such as bad user input.
- **`expect("why")`**: like `unwrap`, but with a message you choose. Use it when failure really is impossible.
- **`Display` / `std::error::Error`**: the traits a proper error type implements. See the [glossary](glossary.md).

## Rust code

```rust
fn parse_age(input: &str) -> Result<u32, ParseIntError> {
    input.trim().parse::<u32>()
}

#[derive(Debug, PartialEq)]
enum SignupError {
    Empty,
    NotANumber(String),
    TooYoung(u32),
}

impl fmt::Display for SignupError {               // the human-readable message
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SignupError::Empty => write!(f, "age is empty"),
            SignupError::NotANumber(raw) => write!(f, "'{raw}' is not a number"),
            SignupError::TooYoung(age) => write!(f, "{age} is under 13"),
        }
    }
}
impl std::error::Error for SignupError {}

fn validate_age(input: &str) -> Result<u32, SignupError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(SignupError::Empty);
    }
    let age: u32 = trimmed
        .parse()
        .map_err(|_| SignupError::NotANumber(trimmed.to_string()))?; // convert, then `?`
    if age < 13 {
        return Err(SignupError::TooYoung(age));
    }
    Ok(age)
}

fn sum_ages(inputs: &[&str]) -> Result<u32, SignupError> {
    let mut total = 0;
    for input in inputs {
        total += validate_age(input)?;            // stops at the first error
    }
    Ok(total)
}

match validate_age("abc") {
    Ok(age) => println!("ok {age}"),
    Err(e) => println!("error: {e}"),             // uses Display
}
```

`main` can return a `Result` too, which lets you use `?` inside it:

```rust
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let age = validate_age("30")?;
    println!("{age}");
    Ok(())
}
```

**When to use which:**

| Situation | Use |
|-----------|-----|
| Bad input, network failures, missing files (expected) | `Result` + `?` |
| A value may simply not exist | `Option` |
| A broken invariant or a bug ("can't happen") | `panic!` / `expect("why")` |
| Tests and quick experiments | `unwrap()` is fine |

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0277 the ? operator can only be used in a function that returns Result or Option` | you used `?` inside a function that returns `()` | change the return type to `Result<…>` |
| `` E0277 `?` couldn't convert the error to `MyError` `` | the error types don't match | `.map_err(…)?` or `impl From<TheirError> for MyError` |
| `unused Result that must be used` (warning) | you ignored a `Result` | handle it, or use `let _ = f();` on purpose |
| ``called `Result::unwrap()` on an `Err` value`` (panic) | `unwrap` ran on `Err` | handle it with `match` or `?` |

## Compare with Go

```go
func validateAge(input string) (uint32, error) {
    trimmed := strings.TrimSpace(input)
    if trimmed == "" {
        return 0, errors.New("age is empty")
    }
    age, err := strconv.ParseUint(trimmed, 10, 32)
    if err != nil {
        return 0, fmt.Errorf("'%s' is not a number: %w", trimmed, err)
    }
    return uint32(age), nil
}

total := uint32(0)
for _, in := range inputs {
    age, err := validateAge(in)
    if err != nil { return 0, err }      // the line Rust's `?` replaces
    total += age
}
```

- This is the closest match in the guide: Go's `(T, error)` ≈ Rust's `Result<T, E>`.
- `if err != nil { return err }` ≈ `?`.
- Go lets you ignore `err` (`age, _ := …`) or read `age` even when `err != nil`. In Rust the value **only exists** inside `Ok`, so that mistake can't happen.
- `fmt.Errorf("%w")` wrapping ≈ `map_err` or a `From` impl. Popular helper crates are `thiserror` (for libraries) and `anyhow` (for apps).
- Go's `panic`/`recover` ≈ Rust's `panic!`. Both are for bugs, not normal control flow.

## Compare with TypeScript

```ts
class SignupError extends Error {}

function validateAge(input: string): number {        // signature hides that it can throw
  const trimmed = input.trim();
  if (trimmed === "") throw new SignupError("age is empty");
  const age = Number(trimmed);
  if (Number.isNaN(age)) throw new SignupError(`'${trimmed}' is not a number`);
  return age;
}

try { validateAge("abc"); } catch (e) { console.log((e as Error).message); }

// "Result-style" TS:
type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
```

- An exception bubbles up on its own, and the signature doesn't mention it. A Rust `Result` is part of the type, and `?` is the visible "bubble up here".
- `catch (e)` gives you `unknown`. In Rust you always know the exact error type.
- Libraries such as `neverthrow` bring the `Result` pattern to TS.
- **JS note:** a rejected Promise works like an async exception. Rust's async functions return `Result` the same way synchronous ones do.

## Exercises

1. Write `parse_point("3, 4") -> Ok((3, 4))`. Return `Err("missing comma")` when there's no comma. Use `split_once`, `ok_or` and `?`.
2. Write tests that cover every `SignupError` variant from `validate_age`.

<details><summary>Solutions</summary>

```rust
fn parse_point(s: &str) -> Result<(i32, i32), String> {
    let (x, y) = s.split_once(',').ok_or("missing comma")?; // &str error → String via From
    let x = x.trim().parse::<i32>().map_err(|e| e.to_string())?;
    let y = y.trim().parse::<i32>().map_err(|e| e.to_string())?;
    Ok((x, y))
}

#[test]
fn validates_ages() {
    assert_eq!(validate_age(" 20 "), Ok(20));
    assert_eq!(validate_age(""), Err(SignupError::Empty));
    assert_eq!(validate_age("x"), Err(SignupError::NotANumber("x".to_string())));
    assert_eq!(validate_age("9"), Err(SignupError::TooYoung(9)));
}
```

Check them: `cargo test --example 09_errors`
</details>

## Learning takeaway

- Expected failures return `Result<T, E>`. Use `?` to pass the error up, just like Go's `if err != nil { return err }`.
- `panic!` and `unwrap()` are for bugs and tests, not for user input.
- Define an error `enum`, implement `Display` on it, and use `map_err` or `From` to convert between error types.

**Wasm link:** [Q02 wasm-bindgen and boundaries](../questions/02-wasm-bindgen-and-boundaries.md) shows how `Result<T, JsValue>` turns into a JS exception.
