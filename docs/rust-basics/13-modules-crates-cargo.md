# 13 — Modules, crates and Cargo

> Example: [13_modules.rs](code/examples/13_modules.rs) · Run: `cargo run --example 13_modules`

[← Lifetimes](12-lifetimes-intro.md) · [Index](README.md) · [Next: Smart pointers & concurrency →](14-smart-pointers-and-concurrency-basics.md)

## Why it matters

As code grows you split it into files and decide what's public. Rust's module system controls **visibility**: everything is private by default. Cargo handles **dependencies**. Every Wasm demo in this repo is a crate with a `Cargo.toml`, so you need to be able to read one.

## Key terms

- **Crate**: one compilation unit. A *binary crate* has `src/main.rs`, and a *library crate* has `src/lib.rs`.
- **Package**: a folder with a `Cargo.toml`. It can contain one library and several binaries or examples.
- **Module (`mod`)**: a namespace inside a crate, written inline or as a separate file.
- **`pub` / `pub(crate)`**: visible to everyone / visible only inside this crate. Without either, the item is private to its module and that module's children.
- **`use`**: brings a path into scope (an import).
- **Paths**: `crate::a::b` (from the crate root), `super::x` (the parent module), `self::x` (this module).
- **Workspace**: several crates sharing one `Cargo.lock` and one `target/` folder. See the [glossary](glossary.md).

## Rust code

```rust
mod geometry {
    pub mod shapes {
        #[derive(Debug)]
        pub struct Rect {
            pub w: f64,
            pub h: f64,
            id: u32,                 // private field
        }

        impl Rect {
            pub fn new(w: f64, h: f64) -> Self { Rect { w, h, id: next_id() } }
            pub fn area(&self) -> f64 { self.w * self.h }
            pub fn id(&self) -> u32 { self.id }   // read-only access to a private field
        }

        fn next_id() -> u32 { 1 }    // private helper
    }

    pub fn unit_square() -> shapes::Rect { shapes::Rect::new(1.0, 1.0) }
    pub(crate) const VERSION: &str = "1.0";
}

use geometry::shapes::Rect;

let r = Rect::new(2.0, 3.0);
// r.id;                          // ❌ E0616 field `id` is private
```

**The same modules split into files:**

```text
src/
├── main.rs          // mod geometry;   ← loads geometry.rs
├── geometry.rs      // pub mod shapes; pub fn unit_square() …
└── geometry/
    └── shapes.rs    // pub struct Rect { … }
```

**A typical `Cargo.toml`** (compare with the demos in [demos/](../../demos/)):

```toml
[package]
name = "my-app"
version = "0.1.0"
edition = "2021"

[dependencies]
serde = { version = "1", features = ["derive"] }   # cargo add serde --features derive

[dev-dependencies]          # only for tests/examples (like devDependencies)

[lib]
crate-type = ["cdylib"]     # what Wasm crates use to produce a .wasm file
```

`Cargo.lock` pins exact versions, just like `package-lock.json` or `go.sum`. Commit it for applications.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0603 function x is private` | you called a function that isn't `pub` from another module | add `pub` (or `pub(crate)`) |
| `E0616 field x of struct is private` | you accessed a field that isn't `pub` | make it `pub`, or add a getter method |
| `E0433 failed to resolve: use of undeclared crate or module` | a missing `mod x;`, or the dependency isn't in `Cargo.toml` | declare the module, or `cargo add x` |
| `E0583 file not found for module` | `mod x;` with no `x.rs` or `x/mod.rs` file | create the file in the right folder |
| `E0432 unresolved import` | a wrong path in `use` | check `crate::` / `super::` / the spelling |

## Compare with Go

```go
// go.mod
module example.com/myapp
go 1.22
require github.com/google/uuid v1.6.0

// geometry/shapes.go
package geometry
type Rect struct {
    W, H float64   // Capitalised = exported
    id   uint32    // lower-case = package-private
}
func NewRect(w, h float64) Rect { return Rect{w, h, 1} }
```

- A Go **module** ≈ a Rust **package/crate**, and `go.mod`/`go.sum` ≈ `Cargo.toml`/`Cargo.lock`.
- A Go **package** (a folder) ≈ a Rust **module** (a file or `mod` block).
- Go exports by **capital letter**. Rust exports with the **`pub` keyword**.
- In Go, privacy covers the whole package. In Rust it's the module and its children.
- `internal/` packages ≈ `pub(crate)`.

## Compare with TypeScript

```ts
// geometry/shapes.ts
export class Rect {
  #id = 1;                                   // private field
  constructor(public w: number, public h: number) {}
  get id() { return this.#id; }
}
function nextId() { return 1; }              // not exported = module-private

// main.ts
import { Rect } from "./geometry/shapes";
```

- `export` ≈ `pub`, and `import { X } from "./x"` ≈ `use crate::x::X;`.
- In TS **every file is automatically a module**. In Rust you must **declare** each module with `mod name;`, otherwise the file is ignored.
- `package.json` ≈ `Cargo.toml`, `npm install` ≈ `cargo add` / `cargo build`, and a monorepo workspace ≈ a Cargo workspace.
- **JS note:** JS resolves imports at load or run time. Rust resolves every path at compile time, so a wrong import never reaches users.

## Exercises

1. Write a `bank` module containing `pub struct Account` with a **private** `balance`. Add `pub` methods `new`, `deposit` (ignores amounts ≤ 0), `withdraw -> Result<(), String>` (fails when funds are too low) and `balance`. Show that code outside the module can't set `balance` directly.

<details><summary>Solution</summary>

```rust
mod bank {
    pub struct Account { balance: i64 }

    impl Account {
        pub fn new() -> Self { Account { balance: 0 } }
        pub fn deposit(&mut self, amount: i64) {
            if amount > 0 { self.balance += amount; }
        }
        pub fn withdraw(&mut self, amount: i64) -> Result<(), String> {
            if amount > self.balance {
                return Err(format!("insufficient funds: have {}, need {amount}", self.balance));
            }
            self.balance -= amount;
            Ok(())
        }
        pub fn balance(&self) -> i64 { self.balance }
    }
}

use bank::Account;
// Account { balance: 1_000_000 } // ❌ E0451 field `balance` is private
```

Check it: `cargo test --example 13_modules`
</details>

## Learning takeaway

- Everything is private until you mark it `pub`. Use private fields plus methods to protect invariants.
- Files only become modules when you declare them with `mod name;`, and `use` imports paths.
- `Cargo.toml` is like `package.json` or `go.mod`. Use `cargo add` to add dependencies.
