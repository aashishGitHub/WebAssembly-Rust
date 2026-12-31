# 06 — Ownership and borrowing

> Example: [06_ownership.rs](code/examples/06_ownership.rs) · Run: `cargo run --example 06_ownership`

[← Control flow](05-control-flow-and-match.md) · [Index](README.md) · [Next: Structs →](07-structs-and-methods.md)

## Why it matters

This is **the** idea that makes Rust different. Go and TypeScript use a garbage collector (GC) that frees memory once nothing uses it any more. Rust has no GC. Instead, the compiler follows simple ownership rules and adds the "free" call for you at exactly the right place. You get memory safety, no GC pauses, and small binaries, which is a big reason Rust is popular for WebAssembly.

## Key terms

- **Owner**: the variable responsible for a value. When the owner goes out of scope, the value is **dropped** (freed).
- **Move**: assigning or passing an owned value transfers ownership, and the old name can no longer be used.
- **Clone**: an explicit deep copy, `.clone()`.
- **Copy**: small, stack-only types (integers, floats, `bool`, `char`) are copied instead of moved.
- **Borrow / reference**: `&T` lets you read without owning, and `&mut T` lets you change without owning.
- **Borrow checker**: the compiler pass that enforces these rules. See the [glossary](glossary.md).

### The three rules

1. Each value has **one owner**.
2. When the owner goes out of scope, the value is dropped.
3. At any moment you may have **either** any number of `&T` readers **or** exactly one `&mut T` writer, never both.

## Rust code

```rust
fn take(s: String) -> usize { s.len() }            // takes ownership
fn borrow(s: &str) -> usize { s.len() }            // borrows (read)
fn append_exclaim(s: &mut String) { s.push('!'); } // borrows (write)

let a = String::from("hi");
let b = a;                 // MOVE: `a` is now invalid
// println!("{a}");        // ❌ E0382 borrow of moved value: `a`

let c = b.clone();         // deep copy: both valid

let n = 5;
let m = n;                 // COPY: integers are Copy, both valid

let len = borrow(&c);      // lend `c`; we still own it

let mut msg = String::from("hello");
append_exclaim(&mut msg);  // lend mutably

let r1 = &msg;
let r2 = &msg;
println!("{r1} {r2}");     // last use of r1, r2 ...
let r3 = &mut msg;         // ... so a writer is now allowed
r3.push('?');

let consumed = take(msg);  // `msg` moved into the function and freed there
```

**What happens in memory:** a `String` is a small struct on the stack (pointer, length, capacity) that points at bytes on the heap. A move copies only that small struct and marks the old variable as unusable, so the heap bytes are never freed twice. A `clone` copies the heap bytes as well.

**How to choose a parameter type:**

| You need to… | Use | Caller writes |
|--------------|-----|---------------|
| only read | `&T` / `&str` / `&[T]` | `f(&value)` |
| change the caller's value | `&mut T` | `f(&mut value)` |
| keep or store it | `T` (take ownership) | `f(value)` or `f(value.clone())` |

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0382 borrow of moved value` | you used a variable after moving it | borrow (`&x`) instead, or `.clone()` |
| `E0499 cannot borrow as mutable more than once` | there are two `&mut` borrows alive at once | finish using the first before taking the second |
| `E0502 cannot borrow as mutable because it is also borrowed as immutable` | a reader is still in use while you try to write | finish reading first, or copy the value out |
| `E0596 cannot borrow as mutable, as it is not declared as mutable` | `&mut x` where `x` isn't `mut` | `let mut x` |
| `E0106 missing lifetime specifier` | you returned a reference to something created inside the function | return an owned value (`String`, `Vec`) — see [section 12](12-lifetimes-intro.md) |

**Beginner tip:** if you're stuck, using `.clone()` is fine. Get the code working first, then remove clones later.

## Compare with Go

```go
a := "hi"
b := a            // strings: both valid (GC + immutable bytes)

s1 := []int{1, 2}
s2 := s1          // both point to the SAME array
s2[0] = 99        // s1[0] is now 99 too — shared, mutable, unchecked

func appendExclaim(s *string) { *s += "!" } // pointer = "mutable borrow", but no rules
```

- Go copies the slice header, not the data, so two variables can quietly share and change the same array. In Rust, `let b = a;` *moves*, and sharing has to be explicit with `&`.
- A Go pointer `*T` can be used for both reading and writing, and many can exist at once. Rust splits this into `&T` (many readers) and `&mut T` (one writer).
- Go's GC frees memory "sometime later". Rust frees it at the closing `}` of the owner's scope.
- A data race between goroutines is a runtime bug in Go (you can detect it with `go test -race`). In Rust the same code doesn't compile.

## Compare with TypeScript

```ts
const a = { name: "hi" };
const b = a;           // both refer to the same object
b.name = "changed";    // a.name is "changed" too
const c = structuredClone(a); // explicit deep copy ≈ .clone()

function take(user: { name: string }) { /* caller still has it — nothing moves */ }
```

- In TS, assigning an object shares a reference, and nothing stops two places from changing it. In Rust, assigning **moves** the value and the old name stops working.
- `structuredClone(x)` / `{ ...x }` ≈ `.clone()`.
- `readonly` / `Readonly<T>` in TS only exist at compile time and can be cast away. Rust's `&T` really is read-only.
- **JS note:** primitives (`number`, `boolean`) are copied in JS too. That matches Rust's `Copy` types.

## Exercises

1. Write `first_word(s: &str) -> &str`, which returns the first word as a slice with no allocation.
2. Write `double_all(values: &mut [i32])`, which doubles every number in place.
3. Write `join_with_dash(a: &str, b: &str) -> String`, and show that the caller can still use `a` afterwards.

<details><summary>Solutions</summary>

```rust
fn first_word(s: &str) -> &str {
    for (i, byte) in s.bytes().enumerate() {
        if byte == b' ' { return &s[..i]; }
    }
    s
}

fn double_all(values: &mut [i32]) {
    for v in values {
        *v *= 2; // `*` = "the value behind this reference"
    }
}

fn join_with_dash(a: &str, b: &str) -> String {
    format!("{a}-{b}")
}
```

Check them: `cargo test --example 06_ownership`
</details>

## Learning takeaway

- There's one owner per value, and the value is freed when the owner's scope ends. Assigning a non-`Copy` value **moves** it.
- Borrow with `&` to read and `&mut` to write. You can have many readers **or** one writer.
- Take `&T` when you only read, and take `T` when you need to keep the value. Using `.clone()` while you're learning is fine.

**Wasm link:** these rules decide when data is copied across the JS ↔ Wasm boundary. Read [Q01](../questions/01-rust-essentials-for-wasm.md) and [Q03 memory](../questions/03-memory-and-data-layout.md) next.
