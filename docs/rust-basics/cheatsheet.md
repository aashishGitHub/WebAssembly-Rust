# Cheatsheet — Rust vs Go vs TypeScript

The same idea in three languages, side by side, for quick revision.

[← Back to Rust Basics](README.md) · [Glossary](glossary.md)

---

## Basics

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Immutable variable | `let x = 5;` | `const x = 5` (constants only) | `const x = 5;` |
| Mutable variable | `let mut x = 5;` | `x := 5` | `let x = 5;` |
| Constant | `const MAX: u32 = 10;` | `const Max = 10` | `const MAX = 10;` |
| Type annotation | `let x: i32 = 5;` | `var x int32 = 5` | `let x: number = 5;` |
| Print | `println!("{x}");` | `fmt.Println(x)` | `console.log(x);` |
| Debug print | `println!("{x:?}");` | `fmt.Printf("%+v\n", x)` | `console.dir(x);` |
| Format string | `format!("{a}-{b}")` | `fmt.Sprintf("%v-%v", a, b)` | `` `${a}-${b}` `` |
| Comment | `// line` `/* block */` `/// doc` | `// line` `/* block */` | `// line` `/* block */` `/** doc */` |

## Types

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Integers | `i8 i16 i32 i64 i128 isize`, `u8 … usize` | `int8 … int64`, `uint8 … uint64`, `int` | `number` (or `bigint`) |
| Floats | `f32`, `f64` | `float32`, `float64` | `number` |
| Boolean | `bool` | `bool` | `boolean` |
| Character | `char` (4-byte Unicode) | `rune` | `string` of length 1 |
| Owned string | `String` | `string` | `string` |
| Borrowed string | `&str` | `string` | `string` |
| Cast | `x as f64` | `float64(x)` | `Number(x)` |
| Tuple | `(i32, &str)` | multiple return values | `[number, string]` |
| Fixed array | `[u8; 3]` | `[3]uint8` | `[number, number, number]` / `Uint8Array` |
| Growable list | `Vec<T>` | `[]T` | `T[]` |
| Map | `HashMap<K, V>` | `map[K]V` | `Map<K, V>` |
| "No value" | `Option<T>` → `None` | `nil` | `null` / `undefined` |

## Functions and control flow

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Function | `fn add(a: i32, b: i32) -> i32 { a + b }` | `func add(a, b int) int { return a + b }` | `function add(a: number, b: number): number { return a + b; }` |
| Closure | `\|x\| x * 2` | `func(x int) int { return x * 2 }` | `(x) => x * 2` |
| Ternary | `if c { a } else { b }` | (no ternary; use `if`) | `c ? a : b` |
| Range loop | `for i in 0..10 {}` | `for i := 0; i < 10; i++ {}` | `for (let i = 0; i < 10; i++) {}` |
| For-each | `for x in &items {}` | `for _, x := range items {}` | `for (const x of items) {}` |
| Infinite loop | `loop {}` | `for {}` | `while (true) {}` |
| Switch | `match x { 1 => …, _ => … }` | `switch x { case 1: … default: … }` | `switch (x) { case 1: … default: … }` |

## Data modelling

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Record type | `struct User { name: String }` | `type User struct { Name string }` | `interface User { name: string }` |
| Method | `impl User { fn hi(&self) {} }` | `func (u User) Hi() {}` | `class User { hi() {} }` |
| Constructor | `User::new()` (convention) | `NewUser()` (convention) | `new User()` |
| Sum type | `enum Shape { Circle(f64), Square(f64) }` | interface + types, or `iota` consts | `type Shape = { kind: "circle"; r: number } \| …` |
| Interface | `trait Area { fn area(&self) -> f64; }` | `type Area interface { Area() float64 }` | `interface Area { area(): number }` |
| Implement interface | `impl Area for Circle {}` (explicit) | implicit (method set matches) | implicit (structural typing) |
| Generic | `fn first<T>(v: &[T]) -> &T` | `func First[T any](v []T) T` | `function first<T>(v: T[]): T` |
| Visibility | `pub` keyword | Capitalised name | `export` |

## Errors

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Return an error | `fn f() -> Result<T, E>` | `func f() (T, error)` | `throw new Error()` |
| Pass the error up | `let v = f()?;` | `v, err := f(); if err != nil { return err }` | (automatic: exceptions bubble up) |
| Handle the error | `match f() { Ok(v) => …, Err(e) => … }` | `if err != nil { … }` | `try { … } catch (e) { … }` |
| Crash | `panic!("msg")` | `panic("msg")` | `throw` (uncaught) |

## Memory and concurrency

| Concept | Rust | Go | TypeScript |
|---------|------|----|-----------|
| Memory management | ownership + borrowing (no GC) | garbage collector | garbage collector |
| Read-only reference | `&T` | `*T` (can still write) | object reference |
| Writable reference | `&mut T` (only one at a time) | `*T` | object reference |
| Heap allocation | `Box::new(x)` | `&T{}` / escape analysis | all objects |
| Start a thread / task | `thread::spawn(move \|\| …)` | `go f()` | `new Worker(url)` |
| Channel | `mpsc::channel()` | `make(chan T)` | `postMessage` / `MessageChannel` |
| Lock | `Arc<Mutex<T>>` | `sync.Mutex` | `Atomics` on `SharedArrayBuffer` |
| Async | `async fn` + a runtime (e.g. tokio) | goroutines (no async keyword) | `async`/`await` + the event loop |

## Tooling

| Task | Rust | Go | TypeScript |
|------|------|----|-----------|
| New project | `cargo new app` | `go mod init app` | `npm init -y` |
| Run | `cargo run` | `go run .` | `npx tsx main.ts` |
| Build | `cargo build --release` | `go build` | `tsc` |
| Test | `cargo test` | `go test ./...` | `vitest` / `node --test` |
| Format | `cargo fmt` | `gofmt` | `prettier` |
| Lint | `cargo clippy` | `go vet` | `eslint` |
| Add dependency | `cargo add serde` | `go get pkg` | `npm i pkg` |
| Manifest | `Cargo.toml` | `go.mod` | `package.json` |
