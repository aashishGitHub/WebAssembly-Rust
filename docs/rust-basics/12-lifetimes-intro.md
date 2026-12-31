# 12 — Lifetimes (intro)

> Example: [12_lifetimes.rs](code/examples/12_lifetimes.rs) · Run: `cargo run --example 12_lifetimes`

[← Traits](11-traits-and-generics.md) · [Index](README.md) · [Next: Modules →](13-modules-crates-cargo.md)

## Why it matters

A reference must never outlive the data it points to, because that would be a "dangling pointer". A garbage collector avoids this by keeping data alive while anything still refers to it. Rust has no GC, so the compiler checks it instead using **lifetimes**. Most of the time the compiler works lifetimes out for you. You only need to write them when a function or struct *returns or stores* references and the compiler can't tell which input they come from.

> Lifetimes don't change how long anything lives. They only *describe* relationships, so the compiler can check them.

## Key terms

- **Lifetime**: the region of code where a reference is valid.
- **Lifetime annotation**: `'a` (read as "tick a"). It's a name for a lifetime, written like a generic: `fn f<'a>(x: &'a str)`.
- **Lifetime elision**: rules that let you leave annotations out in common cases.
- **`'static`**: valid for the whole program, e.g. string literals.
- **Dangling reference**: a reference to freed memory. Rust doesn't allow it. See the [glossary](glossary.md).

## Rust code

```rust
// Two input references; which one is returned? Tell the compiler:
// "the result lives as long as the SHORTER of a and b".
fn longest<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.len() >= b.len() { a } else { b }
}

let a = String::from("long string");
let result;
{
    let b = String::from("xyz");
    result = longest(a.as_str(), b.as_str());
    println!("{result}");          // ✅ b still alive here
}
// println!("{result}");           // ❌ E0597 `b` does not live long enough

// A struct holding a reference needs a lifetime parameter.
struct Excerpt<'a> {
    part: &'a str,                 // an Excerpt cannot outlive the text it points into
}

// Elision: ONE input reference → output borrows from it. No annotation needed.
fn first_line(text: &str) -> &str {
    text.lines().next().unwrap_or("")
}

let forever: &'static str = "I live forever";
```

**The three elision rules, simplified:**

1. Each reference parameter gets its own lifetime.
2. If there's exactly **one** input lifetime, the output gets it too.
3. If one of the inputs is `&self` or `&mut self`, the output gets `self`'s lifetime.

If these rules can't decide (like `longest` with two inputs), you have to write `'a` yourself.

**Beginner escape hatch:** if lifetimes are getting complicated, return an **owned** value (`String`, `Vec<T>`) instead of a reference. It costs one copy, and the problem goes away.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0106 missing lifetime specifier` | a function returns a reference and has 2+ reference inputs | add `<'a>` and tie the output to the right input |
| `E0597 x does not live long enough` | a reference is used after its data is dropped | move the data to an outer scope, or return an owned value |
| `E0515 cannot return reference to local variable` | you returned `&local` from a function | return the owned value (`String`, not `&str`) |
| `E0106` on a struct field `&str` | a struct holds a reference with no lifetime | `struct S<'a> { f: &'a str }`, or store a `String` |

## Compare with Go

```go
func longest(a, b string) string {
    if len(a) >= len(b) { return a }
    return b
}

func newCounter() *int {
    x := 0
    return &x          // fine in Go: escape analysis moves x to the heap, GC keeps it alive
}
```

- Go has nothing like lifetimes. The garbage collector keeps memory alive as long as any pointer refers to it.
- Returning `&x` to a local variable is normal in Go. In Rust it's error `E0515`, and you return `x` itself (by value or in a `Box`) instead.
- The price Go pays is GC work at run time. Rust pays at compile time instead, with these annotations.

## Compare with TypeScript

```ts
function longest(a: string, b: string): string {
  return a.length >= b.length ? a : b;
}

class Excerpt {
  constructor(public part: string) {}   // just holds a reference; GC handles the rest
}
```

- TS and JS have no lifetimes, because the GC keeps any referenced object alive.
- The closest worry in JS is a *memory leak*: something stays alive longer than you meant, for example through an event listener or a closure. Rust's lifetimes deal with the opposite problem, where something would be freed too early.
- **JS note:** in JS, a `Uint8Array` view over WebAssembly memory can become **detached** when the memory grows. That's a real "dangling view" bug, and it's exactly the kind of bug Rust's lifetimes prevent inside Rust.

## Exercises

1. Write `longer_slice<'a>(a: &'a [i32], b: &'a [i32]) -> &'a [i32]`.
2. Write a `Words<'a>` struct with `next_word(&mut self) -> Option<&'a str>`. It should hand out slices of the original text, so that holding one word doesn't stop you calling `next_word` again.

<details><summary>Solutions</summary>

```rust
fn longer_slice<'a>(a: &'a [i32], b: &'a [i32]) -> &'a [i32] {
    if a.len() >= b.len() { a } else { b }
}

struct Words<'a> { rest: &'a str }

impl<'a> Words<'a> {
    fn new(text: &'a str) -> Self { Words { rest: text } }

    // Returns &'a str (tied to the TEXT), not &str tied to &mut self.
    fn next_word(&mut self) -> Option<&'a str> {
        let trimmed = self.rest.trim_start();
        if trimmed.is_empty() { return None; }
        let end = trimmed.find(' ').unwrap_or(trimmed.len());
        let (word, rest) = trimmed.split_at(end);
        self.rest = rest;
        Some(word)
    }
}
```

Check them: `cargo test --example 12_lifetimes`
</details>

## Learning takeaway

- Lifetimes (`'a`) describe how long references are valid. They never make anything live longer.
- You only write them when returning or storing references and the elision rules can't decide.
- When you're stuck, return an owned `String` or `Vec` instead of a reference.
