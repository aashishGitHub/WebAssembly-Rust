# 10 — Collections, iterators and closures

> Example: [10_collections.rs](code/examples/10_collections.rs) · Run: `cargo run --example 10_collections`

[← Errors](09-error-handling-result.md) · [Index](README.md) · [Next: Traits →](11-traits-and-generics.md)

## Why it matters

Most real code processes lists and maps. Rust's iterator chains (`map`, `filter`, `sum`) feel like JavaScript array methods, but they compile down to plain loops with no extra arrays in between. That's why number-crunching Rust code is both readable and fast.

## Key terms

- **`Vec<T>`**: a growable list. **`HashMap<K, V>`**: a key → value map. Both live in the standard library.
- **Iterator**: a *lazy* sequence. Nothing runs until something *consumes* it (`collect`, `sum`, `count`, `for`).
- **`iter()` / `iter_mut()` / `into_iter()`**: produce items as `&T` (borrowed), as `&mut T` (changeable), or as `T` (owned, which consumes the collection).
- **Closure**: an anonymous function that can capture variables from around it, e.g. `|x| x * 2`.
- **`collect()`**: turns an iterator into a collection. It usually needs a type hint. See the [glossary](glossary.md).

## Rust code

```rust
use std::collections::HashMap;

let mut nums: Vec<i32> = Vec::new();
nums.push(3);
let more = vec![10, 20, 30];       // vec! macro
more[1];                           // 20 — panics if out of range
more.get(10);                      // None — safe access
nums.sort();

let doubled: Vec<i32> = nums.iter().map(|n| n * 2).collect();
let x20: Vec<i32> = more.iter().copied().filter(|n| n % 20 == 0).collect();
let total: i32 = more.iter().sum();
let above = more.iter().filter(|n| **n > threshold).count();

for n in &nums { }                 // borrow each item (&i32)
for n in nums.iter_mut() { *n += 100; } // change each item
for (i, n) in nums.into_iter().enumerate() { } // consume: `nums` is gone afterwards

let mut counts: HashMap<&str, u32> = HashMap::new();
for word in "the cat and the hat".split_whitespace() {
    *counts.entry(word).or_insert(0) += 1;     // insert 0 if missing, then add 1
}
counts.get("the");                 // Some(&2)

let mut calls = 0;
let mut add_and_count = |a: i32, b: i32| { calls += 1; a + b }; // captures `calls` mutably
add_and_count(1, 2);
```

**Why `**n`?** `more.iter()` yields `&i32`, and `filter` passes the closure a reference to each item, so you get `&&i32`. Each `*` removes one layer. When the double references get in the way, use `.copied()` first.

**Commonly used iterator methods:** `map`, `filter`, `filter_map`, `enumerate`, `zip`, `take`, `skip`, `rev`, `chain`, `flat_map`, `sum`, `count`, `min`, `max`, `max_by_key`, `any`, `all`, `find`, `position`, `fold`, `collect`. For slices there are also `chunks(n)` and `windows(n)`.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0282 type annotations needed` on `collect()` | Rust doesn't know which collection type you want | `let v: Vec<_> = …collect();` or `collect::<Vec<_>>()` |
| `E0382 borrow of moved value: nums` | you used a vector after `for n in nums` | loop over `&nums` instead |
| `E0369 binary operation > cannot be applied to &&i32` | double reference inside `filter` | `**n > x`, or call `.copied()` first |
| `index out of bounds` (panic) | `v[i]` with `i >= len` | `v.get(i)`, which returns an `Option` |
| `E0499` / `E0502` while changing a Vec inside a loop over it | you're reading and writing at the same time | collect the changes first, or loop over indexes |
| `warning: unused … that must be used: iterators are lazy` | you built a `map` chain and never consumed it | add `.collect()`, or use a `for` loop |

## Compare with Go

```go
nums := []int{}
nums = append(nums, 3)
sort.Ints(nums)

doubled := make([]int, 0, len(nums))
for _, n := range nums { doubled = append(doubled, n*2) } // explicit loop

// Go 1.23+: slices/maps packages + iter.Seq help, but there is no built-in map/filter chain
counts := map[string]int{}
for _, w := range strings.Fields("the cat and the hat") { counts[w]++ }
v, ok := counts["the"]

calls := 0
add := func(a, b int) int { calls++; return a + b } // closures capture by reference
```

- Go `[]T` ≈ `Vec<T>`, and `map[K]V` ≈ `HashMap<K, V>`.
- A missing key in a Go map silently gives you the zero value. Rust's `get` returns an `Option`, and `entry().or_insert()` is the equivalent of `counts[w]++`.
- Go code usually spells out `for` loops. Rust code usually uses iterator chains, and both compile to equally fast loops.
- Go's map iteration order is randomised, and so is `HashMap`'s. Use `BTreeMap` when you need sorted keys.

## Compare with TypeScript

```ts
const nums: number[] = [];
nums.push(3);
nums.sort((a, b) => a - b);        // default sort is by STRING in JS!

const doubled = nums.map((n) => n * 2);          // creates a new array right away
const total = [10, 20, 30].reduce((a, b) => a + b, 0);

const counts = new Map<string, number>();
for (const w of "the cat and the hat".split(" ")) counts.set(w, (counts.get(w) ?? 0) + 1);

let calls = 0;
const add = (a: number, b: number) => { calls++; return a + b; };
```

- The method names are almost the same: `map`, `filter`, `find`, `some` ≈ `any`, `every` ≈ `all`, and `reduce` ≈ `fold`.
- JS array methods are **eager**: each step builds a new array. Rust iterators are **lazy** and fuse the whole chain into one loop, until `collect()`.
- TS `Map` ≈ `HashMap`, and `Set` ≈ `HashSet`.
- **JS note:** `[10, 9, 1].sort()` returns `[1, 10, 9]`, because JS sorts as strings. Rust's `sort()` on integers sorts them as numbers.

## Exercises

1. Write `squares_of_odds(&[1,2,3,4,5]) -> vec![1, 9, 25]`.
2. Write `longest_word(text) -> Option<&str>`.
3. Write `char_frequency(text) -> HashMap<char, usize>`, which ignores whitespace.

<details><summary>Solutions</summary>

```rust
fn squares_of_odds(values: &[i32]) -> Vec<i32> {
    values.iter().filter(|n| *n % 2 != 0).map(|n| n * n).collect()
}

fn longest_word(text: &str) -> Option<&str> {
    text.split_whitespace().max_by_key(|w| w.len())
}

fn char_frequency(text: &str) -> HashMap<char, usize> {
    let mut freq = HashMap::new();
    for c in text.chars().filter(|c| !c.is_whitespace()) {
        *freq.entry(c).or_insert(0) += 1;
    }
    freq
}
```

Check them: `cargo test --example 10_collections`
</details>

## Learning takeaway

- The main collections are `Vec<T>` and `HashMap<K, V>`. Use `.get()` for safe access, because indexing with `[]` can panic.
- Iterators are lazy and need something like `collect`, `sum` or `for` to run. Choose `iter`, `iter_mut` or `into_iter` depending on whether you borrow, change or consume.
- Closures `|x| …` capture variables around them, like JS arrow functions and Go func literals.
