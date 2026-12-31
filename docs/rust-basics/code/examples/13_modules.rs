//! Section 13 — Modules, crates and Cargo
//! Run:  cargo run --example 13_modules
//! Test: cargo test --example 13_modules
//!
//! Modules are written inline here so the lesson fits in one file. In a real project
//! `mod geometry;` would load `src/geometry.rs` (or `src/geometry/mod.rs`).

mod geometry {
    pub mod shapes {
        #[derive(Debug)]
        pub struct Rect {
            pub w: f64,
            pub h: f64,
            id: u32, // private: only code inside `shapes` can read or set it
        }

        impl Rect {
            pub fn new(w: f64, h: f64) -> Self {
                Rect { w, h, id: next_id() }
            }

            pub fn area(&self) -> f64 {
                self.w * self.h
            }

            pub fn id(&self) -> u32 {
                self.id
            }
        }

        // Private helper: not visible outside this module.
        fn next_id() -> u32 {
            1
        }
    }

    pub fn unit_square() -> shapes::Rect {
        shapes::Rect::new(1.0, 1.0)
    }

    // pub(crate): visible anywhere in this crate, but not to other crates.
    pub(crate) const VERSION: &str = "1.0";
}

// `use` brings a path into scope, like an import.
use geometry::shapes::Rect;

fn main() {
    let r = Rect::new(2.0, 3.0);
    println!("area = {}, id = {}", r.area(), r.id());
    // println!("{}", r.id); // error[E0616]: field `id` of struct `Rect` is private

    let unit = geometry::unit_square();
    println!("{unit:?}");
    println!("geometry version {}", geometry::VERSION);
}

#[cfg(test)]
mod solutions {
    // Exercise: a `bank` module whose balance can only change through methods.
    mod bank {
        pub struct Account {
            balance: i64,
        }

        impl Account {
            pub fn new() -> Self {
                Account { balance: 0 }
            }

            pub fn deposit(&mut self, amount: i64) {
                if amount > 0 {
                    self.balance += amount;
                }
            }

            pub fn withdraw(&mut self, amount: i64) -> Result<(), String> {
                if amount > self.balance {
                    return Err(format!(
                        "insufficient funds: have {}, need {amount}",
                        self.balance
                    ));
                }
                self.balance -= amount;
                Ok(())
            }

            pub fn balance(&self) -> i64 {
                self.balance
            }
        }
    }

    use bank::Account;

    #[test]
    fn protects_balance() {
        let mut account = Account::new();
        account.deposit(100);
        account.deposit(-50); // ignored
        assert_eq!(account.balance(), 100);
        assert!(account.withdraw(30).is_ok());
        assert_eq!(account.balance(), 70);
        assert_eq!(
            account.withdraw(500),
            Err("insufficient funds: have 70, need 500".to_string())
        );
    }

    #[test]
    fn rect_from_module() {
        assert_eq!(super::geometry::unit_square().area(), 1.0);
    }
}
