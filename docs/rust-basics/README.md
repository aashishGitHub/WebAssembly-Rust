# Rust Basics — for Go and TypeScript developers

A beginner-friendly path through Rust syntax and its key terms. You need this before the WebAssembly material in this repo. Each section ends with a **Go comparison** and a **TypeScript comparison** (with notes where plain JavaScript behaves differently), so you can map new ideas onto ones you already know.

[← Back to the repository README](../../README.md) · Next step after this folder: [Q01 Rust essentials for Wasm](../questions/01-rust-essentials-for-wasm.md)

---

## How to use this folder

1. Read the sections in order. Each one builds on the previous ones.
2. Run the matching example while you read. Change it, break it, and read the compiler error.
3. Try the exercises **before** opening the solutions.
4. Check your answers with `cargo test`.
5. Keep [glossary.md](glossary.md) and [cheatsheet.md](cheatsheet.md) open in another tab.

## Setup (one time)

```powershell
# Windows: install rustup (the Rust toolchain manager), then open a NEW terminal
winget install Rustlang.Rustup
# macOS / Linux: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh

rustc --version   # the compiler
cargo --version   # build tool + package manager
```

## Running the examples

All runnable code lives in [code/](code/), and each section has one file in [code/examples/](code/examples/).

```powershell
cd docs/rust-basics/code
cargo run --example 01_setup          # run one lesson
cargo test --example 06_ownership     # check one lesson's exercise solutions
cargo test --examples                 # check every lesson
```

> Note: a plain `cargo test` does **not** run tests inside `examples/`. Use `--examples` or `--example <name>`.

## Sections

| # | Section | Example | You will learn |
|---|---------|---------|----------------|
| 01 | [Setup and Cargo](01-setup-and-cargo.md) | [01_setup.rs](code/examples/01_setup.rs) | `cargo new/run/build/test`, `println!`, macros |
| 02 | [Variables, mutability, shadowing](02-variables-mutability-shadowing.md) | [02_variables.rs](code/examples/02_variables.rs) | `let`, `mut`, `const`, shadowing, blocks as values |
| 03 | [Types, numbers and strings](03-types-numbers-strings.md) | [03_types.rs](code/examples/03_types.rs) | integer sizes, overflow, `String` vs `&str`, tuples, arrays |
| 04 | [Functions and expressions](04-functions-and-expressions.md) | [04_functions.rs](code/examples/04_functions.rs) | signatures, implicit return, `()` unit |
| 05 | [Control flow and match](05-control-flow-and-match.md) | [05_control_flow.rs](code/examples/05_control_flow.rs) | `if` as expression, `loop`/`while`/`for`, ranges, `match` |
| 06 | [Ownership and borrowing](06-ownership-and-borrowing.md) | [06_ownership.rs](code/examples/06_ownership.rs) | move, clone, copy, `&`, `&mut`, borrow rules |
| 07 | [Structs and methods](07-structs-and-methods.md) | [07_structs.rs](code/examples/07_structs.rs) | `struct`, `impl`, `self`, derive |
| 08 | [Enums, Option, pattern matching](08-enums-option-pattern-matching.md) | [08_enums.rs](code/examples/08_enums.rs) | data-carrying enums, `Option`, `if let` |
| 09 | [Error handling with Result](09-error-handling-result.md) | [09_errors.rs](code/examples/09_errors.rs) | `Result`, `?`, custom errors, `panic!` |
| 10 | [Collections, iterators, closures](10-collections-iterators-closures.md) | [10_collections.rs](code/examples/10_collections.rs) | `Vec`, `HashMap`, `map/filter/collect`, closures |
| 11 | [Traits and generics](11-traits-and-generics.md) | [11_traits.rs](code/examples/11_traits.rs) | traits, `impl Trait`, `dyn`, generics, derive |
| 12 | [Lifetimes (intro)](12-lifetimes-intro.md) | [12_lifetimes.rs](code/examples/12_lifetimes.rs) | `'a`, elision, `'static` |
| 13 | [Modules, crates and Cargo](13-modules-crates-cargo.md) | [13_modules.rs](code/examples/13_modules.rs) | `mod`, `pub`, `use`, crates, `Cargo.toml` |
| 14 | [Smart pointers and concurrency basics](14-smart-pointers-and-concurrency-basics.md) | [14_concurrency.rs](code/examples/14_concurrency.rs) | `Box`, `Rc`, `RefCell`, threads, channels, `Arc<Mutex>` |

**Why ownership comes 6th:** it is the idea most unlike Go and TypeScript. Learn the basic syntax first, so that at that point you only have to think about the new concept.

## How each section is laid out

1. **Why it matters**: what the topic is for, in plain words.
2. **Key terms**: short definitions, with longer ones in the [glossary](glossary.md).
3. **Rust code**: the same code as the runnable example.
4. **Common compiler errors**: the real error message and how to fix it.
5. **Compare with Go**
6. **Compare with TypeScript** (plus JS notes)
7. **Exercises**: solutions are in collapsible blocks and tested in the example file.
8. **Learning takeaway**: 1–3 bullets for revision.

## Where to go next

- [Foundations](../01-foundations.md): what WebAssembly is.
- [Rust to Wasm](../02-rust-to-wasm.md): compiling the Rust you just learned for the browser.
- [Q01 Rust essentials for Wasm](../questions/01-rust-essentials-for-wasm.md): interview-style questions on the subset of Rust used for Wasm.
- Official free book: [The Rust Programming Language](https://doc.rust-lang.org/book/) and [Rust by Example](https://doc.rust-lang.org/rust-by-example/).
