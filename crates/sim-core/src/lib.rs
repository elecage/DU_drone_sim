//! 무인멀티콥터 1종 시뮬레이터 코어.
//!
//! - 좌표계: ENU (x = 동/오른쪽, y = 북/전방 E지점 방향, z = 위). 원점은 A지점 지면.
//! - 고정 시간 간격 1ms(1kHz)로 적분한다. 같은 입력이면 같은 결과가 나와야 한다(결정적).
//!   삼각함수는 glam의 `libm` 기능으로 계산해 네이티브와 WASM의 결과를 맞춘다.
//! - 기체 제원은 코드에 넣지 않고 [`airframe::AirframeConfig`](JSON)로 받는다.
//!   (요구사항 D8: 학교 주력 기체 제원을 받으면 설정 파일만 교체)

pub use glam;
pub mod airframe;
pub mod build;
pub mod buildfaults;
pub mod compare;
pub mod controller;
pub mod course;
pub mod damage;
pub mod droplet;
pub mod electrical;
pub mod footprint;
pub mod fpv;
pub mod gps;
pub mod input;
pub mod inspect;
pub mod orbit;
pub mod physics;
pub mod pilot;
pub mod recon;
pub mod record;
pub mod rth;
pub mod rules;
pub mod scoring;
pub mod search;
pub mod sim;
pub mod spray;
pub mod structwind;
pub mod terrain;
pub mod tuning;
pub mod wind;

pub use airframe::AirframeConfig;
pub use input::{FlightMode, Sticks};
pub use sim::{Sim, DT};
