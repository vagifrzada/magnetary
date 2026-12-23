use serde::Serialize;

use super::types::Direction;

/// What came in, what stayed in, and how far the value is from it. `roi_pct` is a fraction (0.125 is 12.5 %), None when
/// nothing came in.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoiView {
    pub in_minor: i64,
    pub net_in_minor: i64,
    pub roi_minor: i64,
    pub roi_pct: Option<f64>,
}

/// ROI in USD cents from each transfer's direction and its value at the time. `in` is the value of what arrived,
/// `net_in` is `in` minus the value of what left, and the ROI is what the wallet holds now minus `net_in`. Gas is not
/// an outflow: it already lowers `value`. The caller leaves out transfers with no price and those of a token hidden by
/// hand.
pub fn roi_of(entries: impl IntoIterator<Item = (Direction, i64)>, value: i64) -> RoiView {
    let (mut came_in, mut went_out) = (0, 0);
    for (direction, usd_minor) in entries {
        match direction {
            Direction::In => came_in += usd_minor,
            Direction::Out => went_out += usd_minor,
        }
    }
    let net_in = came_in - went_out;
    let roi = value - net_in;
    let roi_pct = (came_in > 0).then(|| roi as f64 / came_in as f64);
    RoiView { in_minor: came_in, net_in_minor: net_in, roi_minor: roi, roi_pct }
}

#[cfg(test)]
mod tests {
    use super::Direction::{In, Out};
    use super::*;

    #[test]
    fn roi_is_the_value_less_what_stayed_in() {
        let roi = |entries: &[(Direction, i64)], value| {
            let roi = roi_of(entries.iter().copied(), value);
            (roi.in_minor, roi.net_in_minor, roi.roi_minor, roi.roi_pct)
        };
        // $1,000 in, $300 out, $5 of gas paid: gas only shows through the lower value.
        assert_eq!(roi(&[(In, 100_000), (Out, 30_000)], 69_500), (100_000, 70_000, -500, Some(-0.005)));
        // $500 sent to another tracked wallet: neither ROI changes apart from the gas.
        assert_eq!(roi(&[(In, 100_000), (Out, 50_000)], 49_800), (100_000, 50_000, -200, Some(-0.002)));
        assert_eq!(roi(&[(In, 50_000)], 50_000), (50_000, 50_000, 0, Some(0.0)));
        assert_eq!(roi(&[], 0), (0, 0, 0, None));
        assert_eq!(roi(&[(Out, 2000)], 0), (0, -2000, 2000, None));
    }
}
