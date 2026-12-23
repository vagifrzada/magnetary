//! The wallets waiting to be synced, one at a time.

use std::collections::{HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard};

use futures::future::BoxFuture;
use uuid::Uuid;

/// Syncs one wallet; true when it has history left and needs another turn.
type Work = dyn Fn(Uuid) -> BoxFuture<'static, bool> + Send + Sync;

#[derive(Clone)]
pub struct SyncQueue(Arc<Inner>);

struct Inner {
    work: Box<Work>,
    line: Mutex<Line>,
}

#[derive(Default)]
struct Line {
    waiting: VecDeque<Uuid>,
    /// Waiting or running.
    known: HashSet<Uuid>,
    draining: bool,
}

impl SyncQueue {
    pub fn new(work: impl Fn(Uuid) -> BoxFuture<'static, bool> + Send + Sync + 'static) -> SyncQueue {
        SyncQueue(Arc::new(Inner { work: Box::new(work), line: Mutex::default() }))
    }

    /// Queues a wallet and returns at once. A wallet that is already queued or running is not queued twice; one with
    /// history left queues itself again.
    pub fn enqueue(&self, wallet: Uuid) {
        #[cfg(feature = "test-hooks")]
        if crate::test_hooks::note_enqueued(wallet) {
            return;
        }
        self.add(wallet);
    }

    fn line(&self) -> MutexGuard<'_, Line> {
        self.0.line.lock().expect("no holder panics")
    }

    fn add(&self, wallet: Uuid) {
        let mut line = self.line();
        if !line.known.insert(wallet) {
            return;
        }
        line.waiting.push_back(wallet);
        if !line.draining {
            line.draining = true;
            tokio::spawn(self.clone().drain());
        }
    }

    /// The next wallet, or None and the end of the draining.
    fn next(&self) -> Option<Uuid> {
        let mut line = self.line();
        let next = line.waiting.pop_front();
        line.draining = next.is_some();
        next
    }

    async fn drain(self) {
        while let Some(wallet) = self.next() {
            // On a task of its own, so a panic costs this wallet's run and not the queue.
            let more = tokio::spawn((self.0.work)(wallet)).await.unwrap_or_else(|error| {
                eprintln!("[sync] wallet sync failed: {error}");
                false
            });
            self.line().known.remove(&wallet);
            // Back of the queue, so the wallets that wait take their turn first.
            if more {
                self.add(wallet);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use futures::FutureExt;
    use tokio::sync::Semaphore;
    use tokio::task::yield_now;

    use super::*;

    const A: Uuid = Uuid::from_u128(1);
    const B: Uuid = Uuid::from_u128(2);

    /// A queue whose runs each wait for a permit of the gate, and the runs that started. `ends` says how each run of a
    /// wallet (0 is its first) ends.
    fn queue(ends: fn(Uuid, usize) -> bool) -> (SyncQueue, Arc<Semaphore>, Arc<Mutex<Vec<Uuid>>>) {
        let gate = Arc::new(Semaphore::new(0));
        let started = Arc::new(Mutex::new(vec![]));
        let (inner_gate, inner_started) = (gate.clone(), started.clone());
        let queue = SyncQueue::new(move |wallet| {
            let (gate, started) = (inner_gate.clone(), inner_started.clone());
            async move {
                let turn = {
                    let mut started = started.lock().unwrap();
                    started.push(wallet);
                    started.iter().filter(|other| **other == wallet).count() - 1
                };
                gate.acquire().await.unwrap().forget();
                ends(wallet, turn)
            }
            .boxed()
        });
        (queue, gate, started)
    }

    async fn settle() {
        for _ in 0..50 {
            yield_now().await;
        }
    }

    #[tokio::test]
    async fn runs_one_at_a_time_and_ignores_repeats() {
        let (queue, gate, started) = queue(|_, _| false);
        for wallet in [A, A, B] {
            queue.add(wallet);
        }
        settle().await;
        queue.add(A);
        assert_eq!(*started.lock().unwrap(), [A]);
        gate.add_permits(9);
        settle().await;
        assert_eq!(*started.lock().unwrap(), [A, B]);
        // Its run is over, so it can be queued again.
        queue.add(A);
        settle().await;
        assert_eq!(*started.lock().unwrap(), [A, B, A]);
    }

    #[tokio::test]
    async fn a_wallet_with_history_left_waits_behind_the_others() {
        let (queue, gate, started) = queue(|wallet, turn| wallet == A && turn < 2);
        queue.add(A);
        queue.add(B);
        gate.add_permits(9);
        settle().await;
        assert_eq!(*started.lock().unwrap(), [A, B, A, A]);
    }

    #[tokio::test]
    async fn survives_a_panic() {
        let (queue, gate, started) =
            queue(|wallet, turn| if wallet == A && turn == 0 { panic!("broken") } else { false });
        gate.add_permits(9);
        queue.add(A);
        queue.add(B);
        settle().await;
        queue.add(A);
        settle().await;
        assert_eq!(*started.lock().unwrap(), [A, B, A]);
    }
}
