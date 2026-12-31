//! Section 11 — Traits and generics
//! Run:  cargo run --example 11_traits
//! Test: cargo test --example 11_traits

use std::fmt;
use std::ops::Add;

// A trait is a set of methods a type promises to provide.
trait Describe {
    fn name(&self) -> String;

    // Default method: types get it for free and may override it.
    fn describe(&self) -> String {
        format!("This is {}", self.name())
    }
}

struct Dog;
struct Robot {
    id: u32,
}

impl Describe for Dog {
    fn name(&self) -> String {
        "a dog".to_string()
    }
}

impl Describe for Robot {
    fn name(&self) -> String {
        format!("robot #{}", self.id)
    }

    fn describe(&self) -> String {
        format!("BEEP. I am {}", self.name())
    }
}

// Static dispatch: the compiler makes a copy of this function for each T (fast).
fn print_static<T: Describe>(item: &T) {
    println!("{}", item.describe());
}

// Dynamic dispatch: one function, mixed types behind `dyn Trait` (like Go/TS interfaces).
fn print_dynamic(items: &[Box<dyn Describe>]) {
    for item in items {
        println!("{}", item.describe());
    }
}

// Generic function with trait bounds: T must be comparable and copyable.
fn largest<T: PartialOrd + Copy>(values: &[T]) -> T {
    let mut best = values[0];
    for &v in values {
        if v > best {
            best = v;
        }
    }
    best
}

fn show_pair<A: fmt::Display, B: fmt::Display>(a: A, b: B) -> String {
    format!("({a}, {b})")
}

// derive = let the compiler implement common traits for you.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
struct Point {
    x: i32,
    y: i32,
}

// Implementing a standard trait enables the `+` operator.
impl Add for Point {
    type Output = Point;

    fn add(self, other: Point) -> Point {
        Point {
            x: self.x + other.x,
            y: self.y + other.y,
        }
    }
}

// Implementing Display enables `{}` formatting and `.to_string()`.
impl fmt::Display for Point {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "({}, {})", self.x, self.y)
    }
}

fn main() {
    print_static(&Dog);
    print_static(&Robot { id: 7 });

    let items: Vec<Box<dyn Describe>> = vec![Box::new(Dog), Box::new(Robot { id: 1 })];
    print_dynamic(&items);

    println!("largest int = {}", largest(&[3, 9, 2]));
    println!("largest float = {}", largest(&[1.5, 0.2]));
    println!("{}", show_pair(1, "two"));

    let p = Point { x: 1, y: 2 } + Point { x: 10, y: 20 };
    println!("p = {p}, debug = {p:?}, default = {}", Point::default());
}

#[cfg(test)]
mod solutions {
    use std::f64::consts::PI;

    // Exercise 1: an Area trait for two shapes, used through `dyn`.
    trait Area {
        fn area(&self) -> f64;
    }

    struct Square(f64);
    struct Circle(f64);

    impl Area for Square {
        fn area(&self) -> f64 {
            self.0 * self.0
        }
    }

    impl Area for Circle {
        fn area(&self) -> f64 {
            PI * self.0 * self.0
        }
    }

    fn total_area(shapes: &[Box<dyn Area>]) -> f64 {
        shapes.iter().map(|s| s.area()).sum()
    }

    // Exercise 2: a generic Stack<T>.
    struct Stack<T> {
        items: Vec<T>,
    }

    impl<T> Stack<T> {
        fn new() -> Self {
            Stack { items: Vec::new() }
        }

        fn push(&mut self, value: T) {
            self.items.push(value);
        }

        fn pop(&mut self) -> Option<T> {
            self.items.pop()
        }

        fn peek(&self) -> Option<&T> {
            self.items.last()
        }

        fn len(&self) -> usize {
            self.items.len()
        }
    }

    #[test]
    fn sums_areas() {
        let shapes: Vec<Box<dyn Area>> = vec![Box::new(Square(2.0)), Box::new(Circle(1.0))];
        assert!((total_area(&shapes) - (4.0 + PI)).abs() < 1e-9);
    }

    #[test]
    fn stacks() {
        let mut stack = Stack::new();
        stack.push("a");
        stack.push("b");
        assert_eq!(stack.peek(), Some(&"b"));
        assert_eq!(stack.pop(), Some("b"));
        assert_eq!(stack.len(), 1);
    }

    #[test]
    fn adds_points() {
        let p = super::Point { x: 1, y: 1 } + super::Point { x: 2, y: 3 };
        assert_eq!(p.to_string(), "(3, 4)");
    }
}
