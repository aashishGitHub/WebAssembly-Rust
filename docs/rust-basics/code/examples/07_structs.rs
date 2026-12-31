//! Section 07 — Structs and methods
//! Run:  cargo run --example 07_structs
//! Test: cargo test --example 07_structs

#[derive(Debug, Clone, PartialEq)]
struct User {
    name: String,
    age: u32,
    active: bool,
}

impl User {
    // Associated function (no `self`): called as `User::new(...)`, like a constructor.
    fn new(name: &str, age: u32) -> Self {
        Self {
            name: name.to_string(),
            age, // field init shorthand: same as `age: age`
            active: true,
        }
    }

    // `&self` = read-only method
    fn greeting(&self) -> String {
        format!("Hi, I'm {} ({})", self.name, self.age)
    }

    // `&mut self` = method that changes the struct
    fn deactivate(&mut self) {
        self.active = false;
    }
}

// Tuple struct: a named wrapper ("newtype") around another type.
struct Meters(f64);

#[derive(Debug, Clone, Copy, PartialEq)]
struct Point {
    x: f64,
    y: f64,
}

impl Point {
    fn distance_to(&self, other: &Point) -> f64 {
        ((self.x - other.x).powi(2) + (self.y - other.y).powi(2)).sqrt()
    }
}

fn main() {
    let mut user = User::new("Ada", 36);
    println!("{}", user.greeting());
    user.deactivate();
    println!("active = {}, full value = {user:?}", user.active);

    // Struct update syntax: copy the remaining fields from another value.
    let older = User {
        age: 37,
        ..user.clone()
    };
    println!("{older:#?}"); // pretty debug print

    let run = Meters(3.5);
    println!("ran {} m", run.0);

    let a = Point { x: 0.0, y: 0.0 };
    let b = Point { x: 3.0, y: 4.0 };
    println!("distance = {}", a.distance_to(&b));
}

#[cfg(test)]
mod solutions {
    // Exercise 1: Rectangle with area() and can_hold().
    struct Rectangle {
        width: u32,
        height: u32,
    }

    impl Rectangle {
        fn square(size: u32) -> Self {
            Self {
                width: size,
                height: size,
            }
        }

        fn area(&self) -> u32 {
            self.width * self.height
        }

        fn can_hold(&self, other: &Rectangle) -> bool {
            self.width > other.width && self.height > other.height
        }
    }

    // Exercise 2: a Counter with a private field and methods.
    struct Counter {
        value: u32,
    }

    impl Counter {
        fn new() -> Self {
            Self { value: 0 }
        }

        fn increment(&mut self) -> u32 {
            self.value += 1;
            self.value
        }
    }

    #[test]
    fn rectangles() {
        let big = Rectangle {
            width: 10,
            height: 8,
        };
        let small = Rectangle::square(3);
        assert_eq!(big.area(), 80);
        assert!(big.can_hold(&small));
        assert!(!small.can_hold(&big));
    }

    #[test]
    fn counts() {
        let mut counter = Counter::new();
        counter.increment();
        assert_eq!(counter.increment(), 2);
    }

    #[test]
    fn user_update_syntax() {
        let ada = super::User::new("Ada", 36);
        let older = super::User { age: 37, ..ada.clone() };
        assert_eq!(older.name, ada.name);
        assert_ne!(older, ada);
    }
}
