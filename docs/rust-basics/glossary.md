# Glossary — Rust terms in plain words

Terms are in alphabetical order. The section in brackets is where the term is taught.

[← Back to Rust Basics](README.md) · [Cheatsheet](cheatsheet.md)

---

| Term | Meaning | Closest idea in Go / TypeScript |
|------|---------|--------------------------------|
| **Arc** | "Atomically reference counted" pointer: shared ownership that is safe across threads. [14] | Go: a pointer shared by goroutines. TS: `SharedArrayBuffer` (roughly) |
| **Associated function** | A function in an `impl` block with no `self`, called as `Type::name()`. Usually `new`. [07] | Go: `NewUser()` constructor function. TS: `static` method |
| **Borrow** | Using a value through a reference (`&` or `&mut`) without taking ownership. [06] | Go: passing a pointer. TS: passing an object reference (but TS does not track it) |
| **Borrow checker** | The part of the compiler that enforces the ownership and borrowing rules. [06] | No equivalent; Go and TS rely on a garbage collector |
| **Box** | `Box<T>`: an owned pointer to a value on the heap. [14] | Go: `new(T)` / `&T{}`. TS: every object is already on the heap |
| **Cargo** | Rust's build tool and package manager. [01] | Go: the `go` command. TS: `npm` + `tsc` + a test runner |
| **Clone** | An explicit deep copy: `.clone()`. [06] | Go: copying a struct (shallow). TS: `structuredClone()` |
| **Closure** | An anonymous function that can capture variables around it: `\|x\| x + 1`. [10] | Go: `func(x int) int { ... }`. TS: `(x) => x + 1` |
| **Copy** | A trait for small types (numbers, `bool`, `char`) that are copied on assignment instead of moved. [06] | Go: all value types. TS: primitives |
| **Crate** | One compilation unit: a library or a binary. Published crates live on crates.io. [13] | Go: module/package. TS: npm package |
| **Derive** | `#[derive(Debug, Clone)]`: the compiler writes common trait impls for you. [07] [11] | No direct equivalent |
| **`dyn Trait`** | A "trait object": any type implementing the trait, chosen at runtime. [11] | Go: an interface value. TS: a variable typed as an interface |
| **Enum** | A type that is exactly one of several variants, and each variant may carry data. [08] | Go: no direct equivalent (const + iota, or interfaces). TS: discriminated union |
| **Expression** | Code that produces a value. In Rust, `if`, `match` and blocks are expressions. [04] | Go: `if` is a statement. TS: `if` is a statement; use `?:` |
| **Generic** | Code written once that works for many types: `fn largest<T>(...)`. [11] | Go: `func Max[T cmp.Ordered]`. TS: `function largest<T>()` |
| **`impl`** | A block that adds methods to a type, or implements a trait for it. [07] | Go: methods with a receiver. TS: class body |
| **Iterator** | A lazy sequence: `.iter().map().filter().collect()`. [10] | Go: `for range` / `iter.Seq`. TS: array methods or generators |
| **Lifetime** | A compile-time label (`'a`) that describes how long a reference is valid. [12] | No equivalent; the garbage collector keeps data alive |
| **Macro** | Code that writes code, called with `!`: `println!`, `vec!`, `format!`. [01] | Go: `go generate` (roughly). TS: none built in |
| **`match`** | Pattern matching that must cover every possible case. [05] [08] | Go: `switch`. TS: `switch` + `never` exhaustiveness check |
| **Module** | A namespace inside a crate: `mod name { ... }` or a file. [13] | Go: package. TS: file/ES module |
| **Move** | Transferring ownership; the old variable can no longer be used. [06] | No equivalent |
| **`move` closure** | `move \|\| …` makes the closure take ownership of what it captures. Threads need this. [14] | Go: goroutine closures capture by reference. TS: closures capture by reference |
| **Mutable / `mut`** | Variables are read-only unless declared `let mut`. [02] | Go: all variables are mutable. TS: `let` vs `const` |
| **Mutex** | A lock that lets only one thread at a time access data. [14] | Go: `sync.Mutex`. TS: none (single-threaded) |
| **Option** | `Some(value)` or `None`; Rust's replacement for null. [08] | Go: `nil` / comma-ok. TS: `T \| undefined` |
| **Ownership** | Every value has exactly one owner, and the value is freed when the owner goes out of scope. [06] | No equivalent; the garbage collector frees memory |
| **Panic** | An unrecoverable crash for bugs: `panic!`, `unwrap()` on `None`. [09] | Go: `panic`. TS: an uncaught `throw` |
| **Rc** | `Rc<T>`: a reference-counted pointer for several owners on one thread. [14] | Go/TS: just share the reference (GC) |
| **RefCell** | Moves the borrow checks to run time, so you can mutate through a shared reference. [14] | No equivalent |
| **Reference** | `&T` (shared, read-only) or `&mut T` (exclusive, can write). [06] | Go: `*T`. TS: object reference |
| **Result** | `Ok(value)` or `Err(error)`; a value that may be an error. [09] | Go: `(value, err)`. TS: `try/catch` or a `{ ok, error }` union |
| **`Send` / `Sync`** | Marker traits for "safe to move to another thread" / "safe to share between threads". The compiler checks them automatically. [14] | No equivalent; Go relies on the `-race` detector at run time |
| **Shadowing** | Declaring a new variable with the same name: `let x = x + 1;`. [02] | Go: `:=` in an inner scope. TS: not allowed in the same scope |
| **Slice** | A borrowed view into contiguous data: `&[T]`, `&str`. [03] [06] | Go: `[]T` (but Go slices can grow). TS: `subarray()` on typed arrays |
| **`'static`** | A lifetime that lasts the whole program, e.g. string literals. [12] | Global constants |
| **`String` vs `&str`** | `String` is owned and growable; `&str` is a borrowed string slice. [03] | Go: `string` / `[]byte`. TS: `string` |
| **Struct** | A named group of fields. [07] | Go: `struct`. TS: `interface`/`type` + object, or `class` |
| **Trait** | A set of methods a type promises to implement. Types opt in explicitly. [11] | Go: interface (but Go's are implicit). TS: interface |
| **Turbofish** | `::<T>`, which names a generic type at the call site: `"5".parse::<i32>()`. [03] | Go: `Max[int](a, b)`. TS: `parse<number>()` |
| **Unit `()`** | The "no value" type that a function returns when it has no return type. [04] | Go: no return. TS: `void` |
| **`unwrap`** | Take the value out of `Some`/`Ok`, or panic. Fine in tests; avoid in library code. [08] [09] | TS: the non-null assertion `!` (but that does not check at run time) |
| **Workspace** | Several crates sharing one `Cargo.lock` and one `target/` folder. [13] | Go: `go.work`. TS: npm/pnpm workspaces |
| **`usize`** | An unsigned integer as wide as a pointer; used for indexes and lengths. [03] | Go: `int` for `len()`. TS: `number` |
