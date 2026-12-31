//! Section 08 — Enums, Option and pattern matching
//! Run:  cargo run --example 08_enums
//! Test: cargo test --example 08_enums

use std::f64::consts::PI;

// Each variant can carry different data.
#[derive(Debug)]
enum Shape {
    Circle { radius: f64 },
    Rect { w: f64, h: f64 },
    Unit,
}

impl Shape {
    fn area(&self) -> f64 {
        match self {
            Shape::Circle { radius } => PI * *radius * *radius,
            Shape::Rect { w, h } => *w * *h,
            Shape::Unit => 1.0,
        }
    }
}

// Option<T> replaces null: either Some(value) or None.
fn find_user(id: u32) -> Option<&'static str> {
    match id {
        1 => Some("Ada"),
        2 => Some("Linus"),
        _ => None,
    }
}

fn main() {
    let shapes = [
        Shape::Circle { radius: 1.0 },
        Shape::Rect { w: 2.0, h: 3.0 },
        Shape::Unit,
    ];
    for shape in &shapes {
        println!("{shape:?} has area {:.2}", shape.area());
    }

    match find_user(1) {
        Some(name) => println!("found {name}"),
        None => println!("no user"),
    }

    // `if let` when you only care about one pattern
    if let Some(name) = find_user(2) {
        println!("if let found {name}");
    }

    // Helpers on Option
    let name = find_user(9).unwrap_or("guest");
    let length = find_user(1).map(|n| n.len());
    println!("name = {name}, length = {length:?}");

    // Match guards and bindings
    let reading = Some(42);
    match reading {
        Some(v) if v > 100 => println!("too high: {v}"),
        Some(v) => println!("ok: {v}"),
        None => println!("no reading"),
    }
}

#[cfg(test)]
mod solutions {
    // Exercise 1: a traffic light that cycles Red -> Green -> Yellow -> Red.
    #[derive(Debug, PartialEq, Clone, Copy)]
    enum Light {
        Red,
        Green,
        Yellow,
    }

    impl Light {
        fn next(self) -> Light {
            match self {
                Light::Red => Light::Green,
                Light::Green => Light::Yellow,
                Light::Yellow => Light::Red,
            }
        }

        fn seconds(self) -> u32 {
            match self {
                Light::Red => 30,
                Light::Green => 25,
                Light::Yellow => 5,
            }
        }
    }

    // Exercise 2: division that cannot crash.
    fn safe_divide(a: f64, b: f64) -> Option<f64> {
        if b == 0.0 {
            None
        } else {
            Some(a / b)
        }
    }

    #[test]
    fn cycles_lights() {
        assert_eq!(Light::Red.next(), Light::Green);
        assert_eq!(Light::Yellow.next(), Light::Red);
        assert_eq!(Light::Green.seconds(), 25);
    }

    #[test]
    fn divides_safely() {
        assert_eq!(safe_divide(10.0, 4.0), Some(2.5));
        assert_eq!(safe_divide(1.0, 0.0), None);
        assert_eq!(safe_divide(1.0, 0.0).unwrap_or(0.0), 0.0);
    }

    #[test]
    fn rect_area() {
        assert_eq!(super::Shape::Rect { w: 2.0, h: 5.0 }.area(), 10.0);
    }
}
