# 11 — Traits and generics

> Example: [11_traits.rs](code/examples/11_traits.rs) · Run: `cargo run --example 11_traits`

[← Collections](10-collections-iterators-closures.md) · [Index](README.md) · [Next: Lifetimes →](12-lifetimes-intro.md)

## Why it matters

**Traits** describe shared behaviour, much like interfaces. **Generics** let you write one function or type that works with many types. Together they replace inheritance. Even operators (`+`, `==`) and printing (`{}`) work through traits.

## Key terms

- **Trait**: a set of method signatures, and it may include default implementations.
- **`impl Trait for Type`**: explicitly makes a type implement a trait.
- **Generic** `<T>`: a placeholder for a type.
- **Trait bound**: a constraint on a generic type, e.g. `T: PartialOrd + Copy` ("T must support comparison and copying").
- **Static dispatch** (`<T: Trait>` / `impl Trait`): the compiler creates a separate copy of the function for each type. It's fast.
- **Dynamic dispatch** (`dyn Trait`, usually `Box<dyn Trait>`): the method is looked up at run time. This lets you mix different types in one list.
- **Derive**: auto-implements standard traits: `Debug`, `Clone`, `Copy`, `PartialEq`, `Eq`, `Hash`, `Default`, `PartialOrd`, `Ord`. See the [glossary](glossary.md).

## Rust code

```rust
trait Describe {
    fn name(&self) -> String;
    fn describe(&self) -> String {               // default method
        format!("This is {}", self.name())
    }
}

struct Dog;
struct Robot { id: u32 }

impl Describe for Dog {
    fn name(&self) -> String { "a dog".to_string() }
}
impl Describe for Robot {
    fn name(&self) -> String { format!("robot #{}", self.id) }
    fn describe(&self) -> String { format!("BEEP. I am {}", self.name()) } // override
}

fn print_static<T: Describe>(item: &T) { println!("{}", item.describe()); }
// same thing, shorter: fn print_static(item: &impl Describe)

fn print_dynamic(items: &[Box<dyn Describe>]) {
    for item in items { println!("{}", item.describe()); }
}
let items: Vec<Box<dyn Describe>> = vec![Box::new(Dog), Box::new(Robot { id: 1 })];

fn largest<T: PartialOrd + Copy>(values: &[T]) -> T {
    let mut best = values[0];
    for &v in values { if v > best { best = v; } }
    best
}
largest(&[3, 9, 2]);    // works for i32
largest(&[1.5, 0.2]);   // and f64

#[derive(Debug, Clone, Copy, PartialEq, Default)]
struct Point { x: i32, y: i32 }

impl std::ops::Add for Point {                 // enables `p1 + p2`
    type Output = Point;
    fn add(self, o: Point) -> Point { Point { x: self.x + o.x, y: self.y + o.y } }
}
impl std::fmt::Display for Point {             // enables `{}` and .to_string()
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "({}, {})", self.x, self.y)
    }
}
```

Bounds can also go in a `where` clause, which reads better when there are several:
`fn show<A, B>(a: A, b: B) -> String where A: Display, B: Display { … }`

## Common compiler errors

| Error | Cause | Fix |
|-------|-------|-----|
| `` E0277 the trait bound `T: PartialOrd` is not satisfied `` | a generic uses `>` without the right bound | add `T: PartialOrd` |
| `` E0277 `Point` doesn't implement `Display` `` | you used `{}` on your own type | implement `Display`, or use `{:?}` with `derive(Debug)` |
| `E0046 not all trait items implemented` | the `impl` is missing a method | implement every required method |
| `E0038 the trait cannot be made into an object` | a trait with generic methods or `-> Self` used as `dyn` | use generics instead, or change the trait |
| `E0117 only traits defined in the current crate can be implemented for types defined outside` | the **orphan rule**: either the trait or the type must be yours | wrap the type in a newtype: `struct MyVec(Vec<i32>)` |

## Compare with Go

```go
type Describe interface {
    Name() string
}
type Dog struct{}
func (Dog) Name() string { return "a dog" }   // implicitly satisfies Describe

func printAll(items []Describe) { for _, it := range items { fmt.Println(it.Name()) } }

func Largest[T cmp.Ordered](values []T) T {   // generics since Go 1.18
    best := values[0]
    for _, v := range values { if v > best { best = v } }
    return best
}
```

- A Go interface ≈ a Rust trait used as `dyn Trait`.
- Go types satisfy interfaces **implicitly**. In Rust you write `impl Trait for Type` **explicitly**.
- Go interfaces can't provide default methods. Rust traits can.
- Go generic constraints (`cmp.Ordered`, `any`) ≈ Rust trait bounds (`PartialOrd`, no bound).
- Go has no operator overloading. Rust has it through traits like `Add`.
- `fmt.Stringer` ≈ `Display`.

## Compare with TypeScript

```ts
interface Describe { name(): string; describe?(): string; }
class Dog implements Describe { name() { return "a dog"; } }

function printAll(items: Describe[]) { for (const it of items) console.log(it.name()); }

function largest<T>(values: T[]): T {         // `>` on T is allowed but unchecked
  return values.reduce((best, v) => (v > best ? v : best));
}
function show<T extends { toString(): string }>(x: T) { return x.toString(); } // bound ≈ extends
```

- A TS `interface` ≈ a trait, `implements` ≈ `impl … for`, and `<T extends X>` ≈ `<T: X>`.
- TS types are **structural**: any object with the right shape fits, even without `implements`. Rust traits are **nominal**, so you have to opt in.
- TS generics are erased at run time. Rust generics are compiled into specialised copies for each type, which makes them fast with no runtime cost.
- TS has no operator overloading, and `toString()` ≈ `Display`.
- **JS note:** JS uses duck typing at run time: if it has a `.name()` method, you can call it. Rust checks all of this at compile time.

## Exercises

1. Write a trait `Area` for `Square(f64)` and `Circle(f64)`, and `total_area(&[Box<dyn Area>]) -> f64`.
2. Write a generic `Stack<T>` with `new`, `push`, `pop -> Option<T>`, `peek -> Option<&T>` and `len`.

<details><summary>Solutions</summary>

```rust
trait Area { fn area(&self) -> f64; }
struct Square(f64);
struct Circle(f64);
impl Area for Square { fn area(&self) -> f64 { self.0 * self.0 } }
impl Area for Circle { fn area(&self) -> f64 { PI * self.0 * self.0 } }

fn total_area(shapes: &[Box<dyn Area>]) -> f64 {
    shapes.iter().map(|s| s.area()).sum()
}

struct Stack<T> { items: Vec<T> }

impl<T> Stack<T> {
    fn new() -> Self { Stack { items: Vec::new() } }
    fn push(&mut self, value: T) { self.items.push(value); }
    fn pop(&mut self) -> Option<T> { self.items.pop() }
    fn peek(&self) -> Option<&T> { self.items.last() }
    fn len(&self) -> usize { self.items.len() }
}
```

Check them: `cargo test --example 11_traits`
</details>

## Learning takeaway

- A trait is an interface you implement explicitly with `impl Trait for Type`, and it can have default methods.
- Generics with bounds (`T: Trait`) are fast because they're resolved at compile time. Use `dyn Trait` when you need a list of mixed types.
- `#[derive(...)]` and standard traits (`Display`, `Add`, `PartialEq`) give your types printing, operators and comparison.
