# 01 — Setup and Cargo

> Example: [01_setup.rs](code/examples/01_setup.rs) · Run: `cargo run --example 01_setup`

[← Index](README.md) · [Next: Variables →](02-variables-mutability-shadowing.md)

## Why it matters

Before writing Rust you need the toolchain: `rustc` (the compiler) and **Cargo** (build tool, test runner and package manager in one). In practice you always use Cargo; you almost never call `rustc` directly.

## Key terms

- **rustup**: installs and updates Rust toolchains.
- **Cargo**: creates projects, builds, runs, tests and downloads dependencies.
- **Crate**: one library or program. Your project is a crate.
- **Macro**: a call ending in `!` (`println!`, `format!`, `vec!`). It generates code at compile time. See the [glossary](glossary.md).

## Rust code

```powershell
cargo new hello        # creates hello/Cargo.toml and hello/src/main.rs
cd hello
cargo run              # compile (debug mode) + run
cargo build --release  # optimised build into target/release/
cargo test             # run #[test] functions
cargo fmt              # format code
cargo clippy           # extra lint warnings
```

```rust
fn greeting(name: &str) -> String {
    format!("Hello, {name}!")
}

fn main() {
    println!("{}", greeting("Rust"));

    let year = 2026;
    println!("Debug print: {:?}", (year, "a tuple"));

    let next = dbg!(year + 1); // prints file:line and the value to stderr
    println!("next year = {next}");
}

#[cfg(test)]          // compile this module only for `cargo test`
mod tests {
    use super::*;     // bring the parent module's items into scope

    #[test]
    fn greets_by_name() {
        assert_eq!(greeting("Go"), "Hello, Go!");
    }
}
```

- `fn main()` is the program's entry point.
- `{}` uses the **Display** format (meant for users), and `{:?}` uses the **Debug** format (meant for developers).
- `{name}` inside a format string reads the variable `name` directly.
- Statements end with `;`.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `` cannot find macro `printn` `` | typo in the macro name | use `println!` |
| `` `MyType` doesn't implement `std::fmt::Display` `` | you used `{}` on a type with no Display | use `{:?}` and add `#[derive(Debug)]` |
| `'cargo' is not recognized` | the terminal was opened before installing | open a new terminal |

## Compare with Go

```go
package main

import "fmt"

func greeting(name string) string {
    return fmt.Sprintf("Hello, %s!", name)
}

func main() {
    fmt.Println(greeting("Go"))
}
```

- `cargo new` ≈ `go mod init`, `cargo run` ≈ `go run .`, and `cargo test` ≈ `go test ./...`.
- Go keeps tests in `_test.go` files. Rust usually keeps unit tests **in the same file**, inside `#[cfg(test)] mod tests`.
- Go's `fmt.Println` is a normal function. Rust's `println!` is a macro, so the compiler checks the format string at compile time.

## Compare with TypeScript

```ts
function greeting(name: string): string {
  return `Hello, ${name}!`;
}
console.log(greeting("TS"));
```

- `Cargo.toml` ≈ `package.json`, crates.io ≈ npm, and `cargo add` ≈ `npm install`.
- Cargo is also the compiler front end and the test runner, so you don't need separate `tsc`, `vitest` or `eslint` setups.
- **JS note:** JavaScript runs directly in an interpreter. Rust must be compiled first, and `cargo run` does both steps.

## Exercises

1. Write `shout(name)` that returns the greeting in upper case (`"HELLO, TS!"`).
2. Write `greet_times(name, times)` that returns `"Hello, Rust! x3"`.

<details><summary>Solutions</summary>

```rust
fn shout(name: &str) -> String {
    greeting(name).to_uppercase()
}

fn greet_times(name: &str, times: u32) -> String {
    format!("{} x{times}", greeting(name))
}
```

Check them: `cargo test --example 01_setup`
</details>

## Learning takeaway

- Cargo does almost everything: `new`, `run`, `build`, `test`, `fmt`, `clippy`.
- A name ending in `!` is a macro. `println!` checks its format string at compile time.
- Unit tests live next to the code in `#[cfg(test)] mod tests`.
