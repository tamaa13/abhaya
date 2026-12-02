//! Order book on the Market account: two sorted arrays, best first.
//! Bids: price desc, then order_id asc. Asks: price asc, then order_id asc.
use crate::{args::*, error::AbhayaError, state::*};
use anchor_lang::prelude::*;

pub fn side_len(m: &Market, side: u8) -> usize {
    if side == ORDER_BID {
        m.bid_count as usize
    } else {
        m.ask_count as usize
    }
}

pub fn orders(m: &Market, side: u8) -> &[Order] {
    if side == ORDER_BID {
        &m.bids[..m.bid_count as usize]
    } else {
        &m.asks[..m.ask_count as usize]
    }
}

/// Insert keeping price-time priority. Returns the index.
pub fn insert(m: &mut Market, side: u8, o: Order) -> Result<usize> {
    let n = side_len(m, side);
    require!(n < BOOK_SIDE, AbhayaError::BookFull);
    let arr = if side == ORDER_BID { &mut m.bids } else { &mut m.asks };
    // first index whose price is strictly worse than the new order's
    let pos = arr[..n]
        .iter()
        .position(|e| if side == ORDER_BID { e.price_ticks < o.price_ticks } else { e.price_ticks > o.price_ticks })
        .unwrap_or(n);
    arr.copy_within(pos..n, pos + 1);
    arr[pos] = o;
    if side == ORDER_BID {
        m.bid_count += 1;
    } else {
        m.ask_count += 1;
    }
    Ok(pos)
}

pub fn remove(m: &mut Market, side: u8, idx: usize) -> Order {
    let n = side_len(m, side);
    let arr = if side == ORDER_BID { &mut m.bids } else { &mut m.asks };
    let o = arr[idx];
    arr.copy_within(idx + 1..n, idx);
    arr[n - 1] = Order::default();
    if side == ORDER_BID {
        m.bid_count -= 1;
    } else {
        m.ask_count -= 1;
    }
    o
}

/// Find a user's order by order_id (or by client_order_id when order_id == 0).
pub fn find(m: &Market, user: &Pubkey, order_id: u64, client_order_id: u64) -> Option<(u8, usize)> {
    for side in [ORDER_BID, ORDER_ASK] {
        if let Some(i) = orders(m, side).iter().position(|o| {
            o.user == *user && if order_id != 0 { o.order_id == order_id } else { o.client_order_id == client_order_id }
        }) {
            return Some((side, i));
        }
    }
    None
}

/// Would an order at `price` on `side` cross the opposite best?
pub fn crosses(m: &Market, side: u8, price: u64) -> bool {
    if side == ORDER_BID {
        m.ask_count > 0 && m.asks[0].price_ticks <= price
    } else {
        m.bid_count > 0 && m.bids[0].price_ticks >= price
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytemuck::Zeroable;

    fn o(id: u64, px: u64) -> Order {
        Order { user: Pubkey::default(), order_id: id, client_order_id: 0, price_ticks: px, qty_lots: 1 }
    }

    #[test]
    fn price_time_priority() {
        let mut m: Box<Market> = Box::new(Market::zeroed());
        for (id, px) in [(1, 100), (2, 102), (3, 100), (4, 101), (5, 102)] {
            insert(&mut m, ORDER_BID, o(id, px)).unwrap();
            insert(&mut m, ORDER_ASK, o(id, px)).unwrap();
        }
        let bids: Vec<_> = orders(&m, ORDER_BID).iter().map(|o| o.order_id).collect();
        let asks: Vec<_> = orders(&m, ORDER_ASK).iter().map(|o| o.order_id).collect();
        assert_eq!(bids, vec![2, 5, 4, 1, 3]);
        assert_eq!(asks, vec![1, 3, 4, 2, 5]);
        let r = remove(&mut m, ORDER_BID, 1);
        assert_eq!(r.order_id, 5);
        assert_eq!(orders(&m, ORDER_BID).iter().map(|o| o.order_id).collect::<Vec<_>>(), vec![2, 4, 1, 3]);
        assert!(crosses(&m, ORDER_BID, 100) && !crosses(&m, ORDER_BID, 99));
        assert!(crosses(&m, ORDER_ASK, 102) && !crosses(&m, ORDER_ASK, 103));
        for i in 0..BOOK_SIDE - 4 {
            insert(&mut m, ORDER_BID, o(100 + i as u64, 50)).unwrap();
        }
        assert!(insert(&mut m, ORDER_BID, o(999, 50)).is_err());
    }
}
