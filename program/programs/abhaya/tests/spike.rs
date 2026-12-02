//! Day-1 spike tests (LiteSVM):
//!  - read_oracle against real devnet Pyth PriceUpdateV2 accounts (fixtures captured from devnet)
//!  - compute-unit benchmark of the margin math (needs the .so built with `--features bench`)

use {
    anchor_lang::{prelude::Pubkey, solana_program::instruction::Instruction, InstructionData, ToAccountMetas},
    base64::Engine,
    litesvm::LiteSVM,
    solana_account::Account,
    solana_clock::Clock,
    solana_compute_budget_interface::ComputeBudgetInstruction,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
    std::str::FromStr,
};

fn svm_with_program() -> (LiteSVM, Keypair) {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/abhaya.so"));
    svm.add_program(abhaya::id(), bytes).unwrap();
    let payer = Keypair::new();
    svm.airdrop(&payer.pubkey(), 10_000_000_000).unwrap();
    (svm, payer)
}

fn send(svm: &mut LiteSVM, payer: &Keypair, ixs: &[Instruction]) -> Result<litesvm::types::TransactionMetadata, litesvm::types::FailedTransactionMetadata> {
    let mut all = vec![ComputeBudgetInstruction::set_compute_unit_limit(1_400_000)];
    all.extend_from_slice(ixs);
    let msg = Message::new_with_blockhash(&all, Some(&payer.pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), &[payer]).unwrap();
    let r = svm.send_transaction(tx);
    svm.expire_blockhash();
    r
}

struct Fixture {
    pubkey: Pubkey,
    account: Account,
    publish_time: i64,
}

fn load_fixture(name: &str) -> Fixture {
    let path = format!("{}/tests/fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let data = base64::engine::general_purpose::STANDARD.decode(v["data_base64"].as_str().unwrap()).unwrap();
    // PriceUpdateV2: disc 8 | write_authority 32 | verification_level (1 or 2) | feed_id 32 | price 8 | conf 8 | expo 4 | publish_time 8
    let off = 8 + 32 + if data[40] == 0 { 2 } else { 1 } + 32 + 8 + 8 + 4;
    let publish_time = i64::from_le_bytes(data[off..off + 8].try_into().unwrap());
    Fixture {
        pubkey: Pubkey::from_str(v["pubkey"].as_str().unwrap()).unwrap(),
        account: Account {
            lamports: v["lamports"].as_u64().unwrap(),
            data,
            owner: Pubkey::from_str(v["owner"].as_str().unwrap()).unwrap(),
            executable: false,
            rent_epoch: 0,
        },
        publish_time,
    }
}

fn set_time(svm: &mut LiteSVM, unix: i64) {
    let mut c: Clock = svm.get_sysvar();
    c.unix_timestamp = unix;
    svm.set_sysvar(&c);
}

fn read_oracle_ix(sol: Pubkey, btc: Pubkey, max_age: u64) -> Instruction {
    Instruction::new_with_bytes(
        abhaya::id(),
        &abhaya::instruction::ReadOracle { max_age_sec: max_age }.data(),
        abhaya::accounts::ReadOracle { sol_price: sol, btc_price: btc }.to_account_metas(None),
    )
}

#[test]
fn read_oracle_devnet_fixtures() {
    let (mut svm, payer) = svm_with_program();
    let sol = load_fixture("pyth_sol_usd_devnet");
    let btc = load_fixture("pyth_btc_usd_devnet");
    svm.set_account(sol.pubkey, sol.account.clone()).unwrap();
    svm.set_account(btc.pubkey, btc.account.clone()).unwrap();
    let now = sol.publish_time.max(btc.publish_time) + 5;
    set_time(&mut svm, now);

    let ok = send(&mut svm, &payer, &[read_oracle_ix(sol.pubkey, btc.pubkey, 120)]).expect("read_oracle failed");
    let lines: Vec<_> = ok.logs.iter().filter(|l| l.contains("pyth feed")).cloned().collect();
    println!("read_oracle CU = {}", ok.compute_units_consumed);
    for l in &lines {
        println!("{l}");
    }
    assert_eq!(lines.len(), 2);

    // stale: older than max_age
    set_time(&mut svm, now + 500);
    assert!(send(&mut svm, &payer, &[read_oracle_ix(sol.pubkey, btc.pubkey, 120)]).is_err(), "stale price accepted");
    // wrong feed in the SOL slot
    set_time(&mut svm, now);
    assert!(send(&mut svm, &payer, &[read_oracle_ix(btc.pubkey, sol.pubkey, 120)]).is_err(), "wrong feed accepted");
    // same bytes but not owned by the Pyth receiver
    let fake = Pubkey::new_unique();
    let mut acct = sol.account.clone();
    acct.owner = Pubkey::new_unique();
    svm.set_account(fake, acct).unwrap();
    assert!(send(&mut svm, &payer, &[read_oracle_ix(fake, btc.pubkey, 120)]).is_err(), "spoofed owner accepted");
}

#[cfg(feature = "bench")]
#[test]
fn cu_bench_margin() {
    let (mut svm, payer) = svm_with_program();
    let mut run = |variant: u8, n_legs: u8, grid_n: u8| -> (u64, String) {
        let ix = Instruction::new_with_bytes(
            abhaya::id(),
            &abhaya::instruction::BenchMargin { variant, n_legs, grid_n }.data(),
            abhaya::accounts::Bench { signer: payer.pubkey() }.to_account_metas(None),
        );
        match send(&mut svm, &payer, &[ix]) {
            Ok(m) => (m.compute_units_consumed, m.logs.iter().find(|l| l.contains("BENCH")).cloned().unwrap_or_default()),
            Err(e) => (u64::MAX, format!("FAILED {:?} {:?}", e.err, e.meta.logs.iter().rev().take(4).collect::<Vec<_>>())),
        }
    };
    println!("variant      legs grid  engine_CU  tx_total_CU | log");
    for &(v, setup, name) in &[(1u8, 3u8, "fixed-point"), (2, 4, "f64-naive")] {
        for &(legs, grid) in &[(0u8, 7u8), (1, 7), (4, 7), (8, 7), (8, 13), (8, 25)] {
            let (cu, log) = run(v, legs, grid);
            let (cu0, _) = run(setup, legs, grid);
            let eng = if cu == u64::MAX { "  >1.4M".to_string() } else { format!("{:>9}", cu - cu0) };
            println!("{name:<12} {legs:>4} {grid:>4} {eng} {cu:>12} | {}", log.trim_start_matches("Program log: ").chars().take(90).collect::<String>());
        }
    }
}
