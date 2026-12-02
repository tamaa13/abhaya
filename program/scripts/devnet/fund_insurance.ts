// Fund the insurance fund with devnet mock USDC from the deployer (team-funded; disclosed).
//   node scripts/devnet/fund_insurance.ts <usdc>
import { SystemProgram } from "@solana/web3.js";
import { setup, configPda, mintPda, insurancePda, ata, record, TOKEN_PROGRAM, ATA_PROGRAM, BN } from "./common.ts";
const { admin, connection, program } = setup();
const usdc = Number(process.argv[2] ?? 50_000);
const before = BigInt((await connection.getTokenAccountBalance(insurancePda())).value.amount);
for (let left = usdc; left > 0; left -= 10_000) {
  const amt = Math.min(left, 10_000);
  await program.methods.faucet(new BN(amt * 1_000_000))
    .accountsPartial({ owner: admin.publicKey, payer: admin.publicKey, config: configPda(), usdcMint: mintPda(), ownerUsdc: ata(admin.publicKey), tokenProgram: TOKEN_PROGRAM, associatedTokenProgram: ATA_PROGRAM, systemProgram: SystemProgram.programId }).rpc();
}
const sig = await program.methods.fundInsurance(new BN(usdc * 1_000_000))
  .accountsPartial({ funder: admin.publicKey, config: configPda(), funderUsdc: ata(admin.publicKey), insurance: insurancePda(), tokenProgram: TOKEN_PROGRAM }).rpc();
const after = BigInt((await connection.getTokenAccountBalance(insurancePda())).value.amount);
record("fund_insurance_team_mock_usdc", sig, { usdc, insuranceBeforeE6: before.toString(), insuranceAfterE6: after.toString() });
console.log("insurance", Number(before) / 1e6, "->", Number(after) / 1e6, "USDC");
process.exit(0);
