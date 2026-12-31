# 07 — Structs and methods

> Example: [07_structs.rs](code/examples/07_structs.rs) · Run: `cargo run --example 07_structs`

[← Ownership](06-ownership-and-borrowing.md) · [Index](README.md) · [Next: Enums →](08-enums-option-pattern-matching.md)

## Why it matters

Structs group related data into one named type. Methods attach behaviour to that type. Rust has **no classes and no inheritance**. You build behaviour from structs, methods and traits ([section 11](11-traits-and-generics.md)).

## Key terms

- **`struct`**: a named group of fields.
- **`impl` block**: where you define methods for a type.
- **`self` / `&self` / `&mut self`**: a method that consumes the value, reads it, or changes it.
- **Associated function**: a function in an `impl` block with no `self`, called as `Type::new()`.
- **`Self`**: shorthand for "the type this `impl` block is for".
- **Tuple struct**: a struct with unnamed fields, e.g. `struct Meters(f64);`.
- **`#[derive(...)]`**: asks the compiler to generate standard behaviour such as `Debug`, `Clone` and `PartialEq`. See the [glossary](glossary.md).

## Rust code

```rust
#[derive(Debug, Clone, PartialEq)]
struct User {
    name: String,
    age: u32,
    active: bool,
}

impl User {
    fn new(name: &str, age: u32) -> Self {      // associated function ("constructor")
        Self { name: name.to_string(), age, active: true } // `age` = `age: age`
    }

    fn greeting(&self) -> String {               // read-only
        format!("Hi, I'm {} ({})", self.name, self.age)
    }

    fn deactivate(&mut self) {                   // changes the struct
        self.active = false;
    }
}

struct Meters(f64);                              // tuple struct / newtype

let mut user = User::new("Ada", 36);             // `mut` needed to call deactivate
user.deactivate();
println!("{user:?}");                            // needs #[derive(Debug)]
let older = User { age: 37, ..user.clone() };    // struct update syntax
let run = Meters(3.5);
println!("{}", run.0);
```

- Fields are private to the module unless marked `pub` ([section 13](13-modules-crates-cargo.md)).
- Mutability belongs to the **variable**, not to individual fields. Either the whole struct is `mut` or none of it is.
- Method calls borrow automatically: `user.greeting()` is the same as `User::greeting(&user)`.

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `E0596 cannot borrow user as mutable` | you called a `&mut self` method on a variable that isn't `mut` | `let mut user` |
| `E0063 missing field age in initializer` | every field must be set | set all fields, or use `..other` / `Default` |
| `` E0277 `User` doesn't implement `Debug` `` | `{:?}` on a type without Debug | `#[derive(Debug)]` |
| `E0599 no method named … found` | a typo, or a method defined for a different type | check the `impl` block |
| `E0382 use of moved value` after `..user` | update syntax moved a `String` field out of `user` | use `..user.clone()` |

## Compare with Go

```go
type User struct {
    Name   string
    Age    uint32
    Active bool
}

func NewUser(name string, age uint32) *User { return &User{name, age, true} }

func (u User) Greeting() string { return fmt.Sprintf("Hi, I'm %s (%d)", u.Name, u.Age) }
func (u *User) Deactivate()     { u.Active = false }

type Meters float64
```

- Go's value receiver `(u User)` ≈ Rust `self`/`&self`, and Go's pointer receiver `(u *User)` ≈ `&mut self`.
- Go marks a field as public with a capital letter. Rust uses `pub`.
- In Go, methods sit outside the struct as separate `func`s. In Rust they go in `impl` blocks, and a type can have several of them.
- Go gives every struct a **zero value** automatically. Rust has none, so you either set every field or `#[derive(Default)]` and use `User::default()`.
- Go embedding ≈ Rust composition (a field) plus traits. Neither language has inheritance.

## Compare with TypeScript

```ts
interface UserData { name: string; age: number; active: boolean; }

class User {
  constructor(public name: string, public age: number, public active = true) {}
  static create(name: string, age: number) { return new User(name, age); } // ≈ User::new
  greeting(): string { return `Hi, I'm ${this.name} (${this.age})`; }
  deactivate(): void { this.active = false; }
}

const older = { ...userData, age: 37 }; // ≈ struct update syntax
```

- A TS `class` mixes data and methods. Rust keeps the data (`struct`) apart from the behaviour (`impl`).
- `this` ≈ `self`, but Rust makes you choose `self`, `&self` or `&mut self`.
- Rust has no `new` keyword. `User::new` is only a naming convention.
- TS checks types *structurally*, so any object with the right fields matches. Rust checks them *nominally*: two structs with identical fields are still different types.
- **JS note:** JS lets you add fields to an object at run time. Rust structs have a fixed shape, which is part of what lets the compiler lay them out tightly in memory.

## Exercises

1. Write a `Rectangle { width, height }` struct with `square(size)`, `area()` and `can_hold(&other)`.
2. Write a `Counter` with `new()` and an `increment(&mut self) -> u32` that returns the new value.

<details><summary>Solutions</summary>

```rust
struct Rectangle { width: u32, height: u32 }

impl Rectangle {
    fn square(size: u32) -> Self { Self { width: size, height: size } }
    fn area(&self) -> u32 { self.width * self.height }
    fn can_hold(&self, other: &Rectangle) -> bool {
        self.width > other.width && self.height > other.height
    }
}

struct Counter { value: u32 }

impl Counter {
    fn new() -> Self { Self { value: 0 } }
    fn increment(&mut self) -> u32 {
        self.value += 1;
        self.value
    }
}
```

Check them: `cargo test --example 07_structs`
</details>

## Learning takeaway

- `struct` holds the data and `impl` holds the behaviour. There are no classes and no inheritance.
- Choose the receiver carefully: `&self` reads, `&mut self` writes, and `self` consumes.
- `#[derive(Debug, Clone, PartialEq)]` gives you printing, copying and `==` for free.
